"""Phase 4: writing practice. Corrects a learner's text and builds rewriting exercises."""

import json
import logging
from collections import defaultdict
from datetime import timedelta

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai_providers.registry import ProviderRegistry
from app.analysis.compare import normalize
from app.analysis.prompts import CATEGORY_LABELS
from app.analysis.writing_prompts import CHECK_SCHEMA, CHECK_SYSTEM, WRITING_SYSTEM, writing_schema, writing_user_prompt
from app.core.crypto import SecretBox
from app.core.errors import NotFoundError
from app.core.single_flight import one_at_a_time
from app.core.time import utcnow
from app.models import WritingExerciseAttempt, WritingSubmission
from app.repositories.users import UserRepository
from app.schemas.writing import (
    ExerciseResultOut,
    WritingCategoryOut,
    WritingChangeOut,
    WritingExerciseOut,
    WritingIn,
    WritingListOut,
    WritingOut,
    WritingSummaryOut,
    WritingVocabOut,
)
from app.services.pricing import estimate_text_cost
from app.services.provider_service import ProviderService

log = logging.getLogger("app.writing")

REPEAT_WINDOW = timedelta(minutes=15)

LABELS = {**CATEGORY_LABELS, "spelling": "Spelling", "punctuation": "Punctuation", "tone": "Tone / politeness"}


class WritingService:
    def __init__(self, db: AsyncSession, registry: ProviderRegistry, box: SecretBox):
        self.db = db
        self.registry = registry
        self.providers = ProviderService(db, registry, box)

    async def submit(self, user_id: int, data: WritingIn) -> WritingOut:
        settings = await UserRepository(self.db).get_settings(user_id)
        if settings is None:
            raise NotFoundError("Settings not found.")
        provider_id = settings.preferred_provider
        model = settings.analysis_model
        # The same text sent again (double click, or a retry after the connection dropped) is answered from what is saved.
        async with one_at_a_time("writing", user_id):
            saved = await self._just_checked(user_id, data)
            if saved is not None:
                return await self.get(user_id, saved)
            return await self._check(user_id, data, provider_id, model)

    async def _just_checked(self, user_id: int, data: WritingIn) -> int | None:
        return (
            await self.db.execute(
                select(WritingSubmission.id)
                .where(
                    WritingSubmission.user_id == user_id,
                    WritingSubmission.kind == data.kind,
                    WritingSubmission.original_text == data.text,
                    func.coalesce(WritingSubmission.context, "") == (data.context or "").strip(),
                    WritingSubmission.created_at >= utcnow() - REPEAT_WINDOW,
                )
                .order_by(WritingSubmission.id.desc())
                .limit(1)
            )
        ).scalar_one_or_none()

    async def _check(self, user_id: int, data: WritingIn, provider_id: str, model: str) -> WritingOut:
        api_key = await self.providers.get_api_key(user_id, provider_id)
        result = await self.registry.text(provider_id).generate_json(
            api_key,
            model=model,
            system=WRITING_SYSTEM,
            user=writing_user_prompt(data.kind, data.context, data.text),
            schema_name="writing_feedback",
            schema=writing_schema(),
            max_output_tokens=6000,
            context="checking your writing",
        )
        out = result.data
        natural = str(out.get("natural") or out.get("corrected") or data.text)
        changes = [
            c
            for c in out.get("changes", [])
            if str(c.get("original", "")).strip() and normalize(str(c.get("original"))) != normalize(str(c.get("improved", "")))
        ][:30]
        exercises = [e for e in out.get("exercises", []) if e.get("sentence") and e.get("model_answer")][:3]
        sub = WritingSubmission(
            user_id=user_id,
            provider=provider_id,
            model=result.model or model,
            kind=data.kind,
            context=(data.context or "").strip() or None,
            original_text=data.text,
            corrected_text=str(out.get("corrected") or data.text),
            natural_text=natural,
            professional_text=str(out.get("professional") or natural),
            summary=str(out.get("summary") or ""),
            changes_json=json.dumps(changes),
            vocabulary_json=json.dumps(out.get("vocabulary", [])[:10]),
            exercises_json=json.dumps(exercises),
            mistake_count=sum(1 for c in changes if c.get("is_mistake")),
            input_tokens=result.input_tokens,
            output_tokens=result.output_tokens,
            estimated_cost_usd=estimate_text_cost(
                model, input_tokens=result.input_tokens, cached_input_tokens=result.cached_input_tokens, output_tokens=result.output_tokens,
                cache_write_tokens=result.cache_write_tokens,
            ),
        )
        self.db.add(sub)
        await self.db.commit()
        await self.db.refresh(sub)
        log.info("writing analysed", extra={"submission_id": sub.id, "changes": len(changes)})
        return await self.get(user_id, sub.id)

    async def list(self, user_id: int, *, limit: int, offset: int) -> WritingListOut:
        where = WritingSubmission.user_id == user_id
        total = (await self.db.execute(select(func.count()).select_from(WritingSubmission).where(where))).scalar_one()
        rows = list(
            (
                await self.db.execute(
                    select(WritingSubmission).where(where).order_by(WritingSubmission.created_at.desc(), WritingSubmission.id.desc()).limit(limit).offset(offset)
                )
            ).scalars()
        )
        # Repeated writing mistakes: categories across all submissions.
        counts: dict[str, int] = defaultdict(int)
        subs: dict[str, set[int]] = defaultdict(set)
        for sid, changes_json in (
            await self.db.execute(select(WritingSubmission.id, WritingSubmission.changes_json).where(where))
        ).all():
            for c in json.loads(changes_json or "[]"):
                if c.get("is_mistake"):
                    counts[c.get("category", "other")] += 1
                    subs[c.get("category", "other")].add(sid)
        repeated = sorted(
            (
                WritingCategoryOut(key=k, label=LABELS.get(k, k), count=v, submissions=len(subs[k]))
                for k, v in counts.items()
                if len(subs[k]) >= 2
            ),
            key=lambda r: (-r.count, r.label),
        )
        return WritingListOut(items=[_summary(r) for r in rows], total=int(total), repeated_mistakes=repeated)

    async def get(self, user_id: int, submission_id: int) -> WritingOut:
        sub = await self._get(user_id, submission_id)
        attempts = list(
            (
                await self.db.execute(
                    select(WritingExerciseAttempt).where(WritingExerciseAttempt.submission_id == sub.id)
                )
            ).scalars()
        )
        return _full(sub, attempts)

    async def delete(self, user_id: int, submission_id: int) -> None:
        sub = await self._get(user_id, submission_id)
        await self.db.delete(sub)
        await self.db.commit()

    async def check_exercise(self, user_id: int, submission_id: int, index: int, answer: str) -> ExerciseResultOut:
        sub = await self._get(user_id, submission_id)
        exercises = json.loads(sub.exercises_json or "[]")
        if not 0 <= index < len(exercises):
            raise NotFoundError("Exercise not found.")
        ex = exercises[index]
        answer = answer.strip()
        if normalize(answer) == normalize(ex["model_answer"]):
            is_correct, feedback, suggestion = True, "Exactly right. Well done!", None
        elif normalize(answer) == normalize(ex["sentence"]):
            is_correct, feedback, suggestion = False, "That's the original sentence unchanged. Find the mistake and rewrite it.", None
        elif (before := await self._same_answer(sub.id, index, answer)) is not None:
            is_correct, feedback, suggestion = before.is_correct, before.feedback, before.suggestion
        else:
            api_key = await self.providers.get_api_key(user_id, sub.provider)
            info = self.registry.get(sub.provider).info
            result = await self.registry.text(sub.provider).generate_json(
                api_key,
                model=info.feedback_model,
                system=CHECK_SYSTEM,
                user=json.dumps(
                    {"instruction": ex["instruction"], "original_sentence": ex["sentence"], "model_answer": ex["model_answer"], "learner_answer": answer}
                ),
                schema_name="exercise_check",
                schema=CHECK_SCHEMA,
                max_output_tokens=600,
                context="checking your answer",
                effort="none",
            )
            is_correct = bool(result.data.get("is_correct"))
            feedback = str(result.data.get("feedback") or "").strip()[:600] or ("Correct!" if is_correct else "Not quite. Compare with the model answer.")
            suggestion = None if is_correct else (str(result.data.get("suggestion") or "").strip()[:600] or None)
        self.db.add(
            WritingExerciseAttempt(submission_id=sub.id, exercise_index=index, answer=answer, is_correct=is_correct, feedback=feedback, suggestion=suggestion)
        )
        await self.db.commit()
        out = await self.get(user_id, submission_id)
        return ExerciseResultOut(
            is_correct=is_correct, feedback=feedback, suggestion=suggestion, model_answer=ex["model_answer"], exercise=out.exercises[index]
        )

    async def _same_answer(self, submission_id: int, index: int, answer: str) -> WritingExerciseAttempt | None:
        rows = await self.db.execute(
            select(WritingExerciseAttempt).where(WritingExerciseAttempt.submission_id == submission_id, WritingExerciseAttempt.exercise_index == index)
        )
        return next((a for a in rows.scalars() if normalize(a.answer) == normalize(answer)), None)

    async def _get(self, user_id: int, submission_id: int) -> WritingSubmission:
        sub = (
            await self.db.execute(select(WritingSubmission).where(WritingSubmission.id == submission_id, WritingSubmission.user_id == user_id))
        ).scalar_one_or_none()
        if sub is None:
            raise NotFoundError("Writing not found.")
        return sub


def _summary(sub: WritingSubmission) -> WritingSummaryOut:
    preview = " ".join(sub.original_text.split())
    return WritingSummaryOut(
        id=sub.id, kind=sub.kind, preview=preview[:140] + ("…" if len(preview) > 140 else ""), mistake_count=sub.mistake_count, created_at=sub.created_at
    )


def _full(sub: WritingSubmission, attempts: list[WritingExerciseAttempt]) -> WritingOut:
    by_ex: dict[int, list[WritingExerciseAttempt]] = defaultdict(list)
    for a in attempts:
        by_ex[a.exercise_index].append(a)
    return WritingOut(
        **_summary(sub).model_dump(),
        provider=sub.provider,
        model=sub.model,
        context=sub.context,
        original_text=sub.original_text,
        corrected_text=sub.corrected_text,
        natural_text=sub.natural_text,
        professional_text=sub.professional_text,
        summary=sub.summary,
        changes=[
            WritingChangeOut(
                original=c.get("original", ""),
                improved=c.get("improved", ""),
                explanation=c.get("explanation", ""),
                category=c.get("category", "other"),
                category_label=LABELS.get(c.get("category", "other"), "Other"),
                is_mistake=bool(c.get("is_mistake")),
            )
            for c in json.loads(sub.changes_json or "[]")
        ],
        vocabulary=[WritingVocabOut(**v) for v in json.loads(sub.vocabulary_json or "[]")],
        exercises=[
            WritingExerciseOut(
                index=i,
                instruction=e["instruction"],
                sentence=e["sentence"],
                model_answer=e["model_answer"],
                attempts=len(by_ex[i]),
                solved=any(a.is_correct for a in by_ex[i]),
            )
            for i, e in enumerate(json.loads(sub.exercises_json or "[]"))
        ],
        estimated_cost_usd=sub.estimated_cost_usd,
    )

