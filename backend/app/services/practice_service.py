"""Module 4: practise corrected sentences (listen, speak, compare, mark learned)."""

import hashlib
import json
import logging
import time
from pathlib import Path

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai_providers.base import ProviderError
from app.ai_providers.registry import ProviderRegistry
from app.analysis.compare import compare
from app.core.config import BACKEND_DIR
from app.core.crypto import SecretBox
from app.core.errors import AppError, ConflictError, NotFoundError
from app.core.time import utcnow
from app.models import PracticeAttempt, PracticeSession, SentenceCorrection
from app.prompts.catalog import TOPICS_BY_KEY
from app.repositories.users import UserRepository
from app.analysis.prompts import CATEGORY_LABELS
from app.schemas.coaching import AttemptOut, CategoryCountOut, DiffTokenOut, PracticeItemOut, PracticeListOut
from app.services.analysis_service import correction_out
from app.services.provider_service import ProviderService

log = logging.getLogger("app.practice")

TTS_INSTRUCTIONS = "Speak clearly and naturally, at a slightly slower pace than usual, for an English learner to repeat."
TTS_CACHE_DIR = BACKEND_DIR / "data" / "tts_cache"
SPEECH_CACHE_DAYS = 90

FEEDBACK_SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "required": ["feedback"],
    "properties": {"feedback": {"type": "string"}},
}
FEEDBACK_SYSTEM = (
    "You are a friendly English trainer. A learner is practising saying a corrected sentence aloud. "
    "Their attempt was transcribed by speech recognition (ignore punctuation and capitalisation). "
    "In at most two short sentences, tell them exactly what to change to say the target sentence, referring to the "
    "specific words. If they repeated their original mistake, gently remind them of the rule. Be encouraging. "
    "If the only differences look like speech-recognition errors (similar-sounding words), say so and encourage them."
)


class PracticeService:
    def __init__(self, db: AsyncSession, registry: ProviderRegistry, box: SecretBox):
        self.db = db
        self.registry = registry
        self.providers = ProviderService(db, registry, box)

    async def list(
        self,
        user_id: int,
        *,
        status: str,
        session_id: int | None = None,
        category: str | None = None,
        q: str | None = None,
        limit: int = 100,
        offset: int = 0,
    ) -> PracticeListOut:
        """The mistake notebook: every correction, newest session first, with filters."""
        base = (
            select(SentenceCorrection, PracticeSession)
            .join(PracticeSession, PracticeSession.id == SentenceCorrection.session_id)
            .where(SentenceCorrection.user_id == user_id)
        )
        scope = [SentenceCorrection.user_id == user_id]
        if session_id is not None:
            scope.append(SentenceCorrection.session_id == session_id)
        if q and q.strip():
            like = f"%{q.strip().lower()}%"
            scope.append(
                func.lower(SentenceCorrection.original).like(like)
                | func.lower(SentenceCorrection.corrected).like(like)
                | func.lower(SentenceCorrection.explanation).like(like)
            )
        filtered = list(scope)
        if category:
            filtered.append(SentenceCorrection.category == category)
        listed = list(filtered)
        if status in ("to_practice", "learned"):
            listed.append(SentenceCorrection.status == status)

        stmt = base.where(*listed).order_by(PracticeSession.started_at.desc(), SentenceCorrection.position)
        rows = (await self.db.execute(stmt.limit(limit).offset(offset))).all()
        total = (
            await self.db.execute(select(func.count()).select_from(SentenceCorrection).where(*listed))
        ).scalar_one()
        # Tab counts respect the search/category filters; category counts respect search + status.
        counts = {
            k: int(v)
            for k, v in (
                await self.db.execute(
                    select(SentenceCorrection.status, func.count()).where(*filtered).group_by(SentenceCorrection.status)
                )
            ).all()
        }
        cat_scope = list(scope)
        if status in ("to_practice", "learned"):
            cat_scope.append(SentenceCorrection.status == status)
        categories = [
            CategoryCountOut(key=k, label=CATEGORY_LABELS.get(k, k), count=int(v))
            for k, v in (
                await self.db.execute(
                    select(SentenceCorrection.category, func.count())
                    .where(*cat_scope)
                    .group_by(SentenceCorrection.category)
                    .order_by(func.count().desc())
                )
            ).all()
        ]
        items = []
        for c, s in rows:
            topic = TOPICS_BY_KEY.get(s.topic_key)
            items.append(
                PracticeItemOut(
                    **correction_out(c).model_dump(),
                    provider=s.provider,
                    session_topic=topic.title if topic else s.topic_key,
                    session_started_at=s.started_at,
                )
            )
        return PracticeListOut(
            items=items,
            total=int(total),
            counts={"to_practice": counts.get("to_practice", 0), "learned": counts.get("learned", 0)},
            categories=categories,
        )

    async def set_status(self, user_id: int, correction_id: int, status: str):
        c = await self._get(user_id, correction_id)
        c.status = status
        c.learned_at = utcnow() if status == "learned" else None
        await self.db.commit()
        return correction_out(c)

    async def speech(self, user_id: int, correction_id: int, variant: str) -> tuple[bytes, str]:
        c = await self._get(user_id, correction_id)
        text = _variant_text(c, variant)
        session = await self.db.get(PracticeSession, c.session_id)
        return await self.speak(user_id, session.provider, text)

    async def speak(self, user_id: int, provider_id: str, text: str) -> tuple[bytes, str]:
        """Text-to-speech in the coach's voice, generated once per (voice, text) and cached on disk.
        Returns (audio, media type)."""
        settings = await UserRepository(self.db).get_settings(user_id)
        info = self.registry.get(provider_id).info
        voices = {v.id for v in info.voices}
        voice = settings.voice if settings and settings.voice in voices else info.default_voice
        text_provider = self.registry.text(provider_id)
        media_type = text_provider.speech_media_type
        ext = "wav" if media_type == "audio/wav" else "mp3"
        key = hashlib.sha256(f"{provider_id}|{voice}|{TTS_INSTRUCTIONS}|{text}".encode()).hexdigest()
        path = TTS_CACHE_DIR / f"{key}.{ext}"
        if path.exists():
            path.touch()  # still in use, see prune_speech_cache
            return path.read_bytes(), media_type
        if not info.speech_model:
            raise ConflictError(f"{info.name} has no speech model. The browser reads the sentence instead.", code="no_speech_model")
        api_key = await self.providers.get_api_key(user_id, provider_id)
        audio = await text_provider.synthesize_speech(api_key, text=text, voice=voice, instructions=TTS_INSTRUCTIONS)
        try:
            TTS_CACHE_DIR.mkdir(parents=True, exist_ok=True)
            path.write_bytes(audio)
        except OSError:
            log.warning("could not cache speech audio")
        return audio, media_type

    async def attempt(
        self, user_id: int, correction_id: int, *, audio: bytes, filename: str, content_type: str, variant: str
    ) -> AttemptOut:
        c = await self._get(user_id, correction_id)
        target = _variant_text(c, variant)
        session = await self.db.get(PracticeSession, c.session_id)
        settings = await UserRepository(self.db).get_settings(user_id)
        api_key = await self.providers.get_api_key(user_id, session.provider)
        text_provider = self.registry.text(session.provider)
        heard = await text_provider.transcribe(
            api_key,
            audio=audio,
            filename=filename,
            content_type=content_type,
            model=(
                settings.transcription_model
                if settings and settings.preferred_provider == session.provider
                else self.registry.get(session.provider).info.default_transcription_model
            ),
            # No target sentence in the prompt: that would bias the transcript towards "correct".
            prompt="An English learner reading one sentence aloud. Transcribe exactly what is said, keeping any mistakes.",
        )
        said = heard.text
        if not said:
            raise AppError("We couldn't hear any speech in that recording. Please try again a little louder.", code="empty_recording", status_code=422)

        result = compare(target, said, original=c.original)
        if result.is_correct:
            feedback = "Well done! You said the sentence correctly."
        else:
            feedback = await self._feedback(text_provider, api_key, session.provider, c, target, said, result)

        c.attempts += 1
        c.last_practiced_at = utcnow()
        if result.is_correct:
            c.correct_attempts += 1
        attempt = PracticeAttempt(
            correction_id=c.id,
            target_variant=variant,
            transcript=said,
            similarity=result.similarity,
            is_correct=result.is_correct,
            repeated_original_mistake=result.closer_to_original,
            feedback=feedback,
        )
        self.db.add(attempt)
        await self.db.commit()
        return AttemptOut(
            id=attempt.id,
            transcript=said,
            similarity=result.similarity,
            is_correct=result.is_correct,
            repeated_original_mistake=result.closer_to_original,
            feedback=feedback,
            tokens=[DiffTokenOut(text=t.text, status=t.status) for t in result.tokens],
            item=correction_out(c),
        )

    async def _feedback(self, provider, api_key, c_provider, c, target, said, result) -> str:
        fallback = _fallback_feedback(result)
        info = self.registry.get(c_provider).info
        try:
            out = await provider.generate_json(
                api_key,
                model=info.feedback_model,
                system=FEEDBACK_SYSTEM,
                user=json.dumps(
                    {
                        "original_mistake": c.original,
                        "target_sentence": target,
                        "rule": c.explanation,
                        "learner_said": said,
                        "missing_words": result.missing,
                        "extra_words": result.extra,
                        "repeated_original_mistake": result.closer_to_original,
                    }
                ),
                schema_name="practice_feedback",
                schema=FEEDBACK_SCHEMA,
                max_output_tokens=600,
                context="writing feedback",
                effort="none",
            )
            text = str(out.data.get("feedback") or "").strip()
            return text[:600] or fallback
        except ProviderError as exc:
            log.warning("practice feedback unavailable", extra={"code": exc.code})
            return fallback

    async def _get(self, user_id: int, correction_id: int) -> SentenceCorrection:
        c = (
            await self.db.execute(
                select(SentenceCorrection).where(SentenceCorrection.id == correction_id, SentenceCorrection.user_id == user_id)
            )
        ).scalar_one_or_none()
        if c is None:
            raise NotFoundError("Practice sentence not found.")
        return c


def _variant_text(c: SentenceCorrection, variant: str) -> str:
    text = {"corrected": c.corrected, "natural": c.natural, "professional": c.professional}.get(variant)
    if not text:
        raise AppError("That version isn't available for this sentence.", code="invalid_variant", status_code=422)
    return text


def _fallback_feedback(result) -> str:
    parts = []
    if result.closer_to_original:
        parts.append("That sounds close to your original sentence. Look at the correction again.")
    if result.missing:
        parts.append("Missing or changed: " + ", ".join(f'"{w}"' for w in result.missing[:6]) + ".")
    if result.extra:
        parts.append("You also said: " + ", ".join(f'"{w}"' for w in result.extra[:6]) + ".")
    return " ".join(parts) or "Almost! Listen to the sentence once more and try again."


def prune_speech_cache(days: int = SPEECH_CACHE_DAYS) -> int:
    """Deletes spoken sentences nobody has played for a while, also those of removed sessions."""
    oldest = time.time() - days * 86_400
    removed = 0
    for path in TTS_CACHE_DIR.glob("*.*"):
        try:
            if path.suffix in (".mp3", ".wav") and path.stat().st_mtime < oldest:
                path.unlink()
                removed += 1
        except OSError:
            log.warning("could not remove cached speech audio")
    return removed


def tts_cache_dir() -> Path:
    return TTS_CACHE_DIR
