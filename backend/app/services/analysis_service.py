"""Post-session analysis: builds the coaching report from the saved transcript."""

import json
import logging

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai_providers.base import ProviderError, StructuredResult
from app.ai_providers.registry import ProviderRegistry
from app.analysis.fluency import compute_metrics, fluency_score, words
from app.analysis.prompts import (
    ANALYSIS_PROMPT_VERSION,
    CATEGORIES,
    CATEGORY_LABELS,
    SYSTEM_PROMPT,
    analysis_schema,
    build_user_prompt,
)
from app.core.crypto import SecretBox
from app.core.errors import AppError, ConflictError, NotFoundError
from app.core.time import utcnow
from app.models import ConversationMessage, PracticeSession, SentenceCorrection, SessionReport, VocabularySuggestion
from app.prompts.catalog import TOPICS_BY_KEY
from app.repositories.users import UserRepository
from app.schemas.coaching import CorrectionOut, ReportOut, ScoreOut, VocabularyOut
from app.services.pricing import estimate_text_cost
from app.services.provider_service import ProviderService

log = logging.getLogger("app.analysis")

MIN_LEARNER_WORDS = 25
MIN_LEARNER_TURNS = 2

METHODOLOGY = {
    "grammar": "Share of your sentences with no grammar mistakes, as checked by the AI trainer. Naturalness suggestions don't lower it.",
    "vocabulary": "AI trainer's estimate of the range and precision of the words you used, for spoken workplace English.",
    "fluency": "Measured from this session: average answer length, filler words, repeated words and, when timing is available, your speaking rate.",
    "pronunciation": "Not assessed. This session only has a text transcript; the current provider gives no reliable pronunciation scoring, so no score is shown.",
    "overall": "Average of the scores above that were assessed.",
}


def correction_out(c: SentenceCorrection) -> CorrectionOut:
    return CorrectionOut(
        id=c.id,
        session_id=c.session_id,
        message_id=c.message_id,
        original=c.original,
        corrected=c.corrected,
        natural=c.natural,
        professional=c.professional,
        explanation=c.explanation,
        category=c.category,
        category_label=CATEGORY_LABELS.get(c.category, c.category),
        severity=c.severity,
        is_grammar_error=c.is_grammar_error,
        status=c.status,
        attempts=c.attempts,
        correct_attempts=c.correct_attempts,
        last_practiced_at=c.last_practiced_at,
        learned_at=c.learned_at,
    )


class AnalysisService:
    def __init__(self, db: AsyncSession, registry: ProviderRegistry, box: SecretBox):
        self.db = db
        self.registry = registry
        self.providers = ProviderService(db, registry, box)

    # ---- request -------------------------------------------------------
    async def request(self, user_id: int, session_id: int, *, force: bool = False) -> SessionReport:
        session = await self._session(user_id, session_id)
        if session.status == "active":
            raise ConflictError("Finish the session before analysing it.", code="session_active")
        report = await self._report_for(session_id)
        settings = await UserRepository(self.db).get_settings(user_id)
        # The session's provider analyses it: use the chosen model if that provider is the
        # current one, otherwise that provider's default (e.g. an old OpenAI session after
        # switching to Gemini).
        info = self.registry.get(session.provider).info
        model = settings.analysis_model if settings and settings.preferred_provider == session.provider else info.default_analysis_model
        if report is not None:
            if report.status in ("pending", "running"):
                return report
            if report.status == "completed" and not force:
                return report
            if report.status == "completed" and await self._has_practice_progress(report.id):
                # Re-analysing replaces the corrections, which would wipe the learner's practice history.
                raise ConflictError(
                    "You've already practised sentences from this report, so it can't be re-analysed.",
                    code="practice_started",
                )
            await self._clear_results(report.id)
            report.status = "pending"
            report.error_message = None
            report.model = model
            report.prompt_version = ANALYSIS_PROMPT_VERSION
            report.completed_at = None
            report.started_at = None
        else:
            report = SessionReport(
                session_id=session_id,
                user_id=user_id,
                status="pending",
                model=model,
                prompt_version=ANALYSIS_PROMPT_VERSION,
            )
            self.db.add(report)
        await self.db.commit()
        await self.db.refresh(report)
        return report

    async def auto_request(self, user_id: int, session_id: int) -> SessionReport | None:
        settings = await UserRepository(self.db).get_settings(user_id)
        if not settings or not settings.auto_analyze:
            return None
        return await self.request(user_id, session_id)

    # ---- run -----------------------------------------------------------
    async def run(self, report_id: int) -> None:
        report = await self.db.get(SessionReport, report_id)
        if report is None or report.status not in ("pending", "running"):
            return
        report.status = "running"
        report.started_at = utcnow()
        await self.db.commit()
        try:
            await self._analyse(report)
        except (ProviderError, AppError) as exc:
            await self.db.rollback()
            await self._fail(report_id, exc.message, getattr(exc, "usage", None))
        except Exception:
            log.exception("analysis crashed", extra={"report_id": report_id})
            await self.db.rollback()
            await self._fail(report_id, "Something went wrong while analysing this session. Please try again.")

    async def _fail(self, report_id: int, message: str, usage: StructuredResult | None = None) -> None:
        report = await self.db.get(SessionReport, report_id)
        if report is None:
            return
        report.status = "failed"
        if usage is not None:  # the provider answered, so it probably charged for the call
            self._record_usage(report, report.model, usage)
        report.error_message = message[:500]
        report.completed_at = utcnow()
        await self.db.commit()
        log.warning("analysis failed", extra={"report_id": report_id, "reason": message[:200]})

    @staticmethod
    def _record_usage(report: SessionReport, model: str, result: StructuredResult) -> None:
        report.input_tokens = result.input_tokens
        report.output_tokens = result.output_tokens
        report.estimated_cost_usd = estimate_text_cost(
            model,
            input_tokens=result.input_tokens,
            cached_input_tokens=result.cached_input_tokens,
            output_tokens=result.output_tokens,
            cache_write_tokens=result.cache_write_tokens,
        )

    async def _analyse(self, report: SessionReport) -> None:
        session = await self.db.get(PracticeSession, report.session_id)
        messages = list(
            (
                await self.db.execute(
                    select(ConversationMessage)
                    .where(ConversationMessage.session_id == report.session_id)
                    .order_by(ConversationMessage.sequence, ConversationMessage.id)
                )
            ).scalars()
        )
        learner = [m for m in messages if m.role == "user"]
        metrics = compute_metrics([(m.text, m.speech_ms) for m in learner])
        report.metrics_json = json.dumps(metrics.as_dict())

        if metrics.turns < MIN_LEARNER_TURNS or metrics.total_words < MIN_LEARNER_WORDS:
            report.status = "insufficient"
            report.error_message = (
                f"There isn't enough of your speech to analyse yet ({metrics.total_words} words). "
                "Try a longer conversation: a few minutes of answers gives the trainer enough to work with."
            )
            report.completed_at = utcnow()
            await self.db.commit()
            return

        api_key = await self.providers.get_api_key(report.user_id, session.provider)
        turn_ids: dict[int, int] = {}
        turns: list[tuple[str, str, int | None]] = []
        for m in messages:
            if m.role == "user":
                n = len(turn_ids) + 1
                turn_ids[n] = m.id
                turns.append(("user", m.text, n))
            else:
                turns.append(("assistant", m.text, None))

        result = await self.registry.text(session.provider).generate_json(
            api_key,
            model=report.model,
            system=SYSTEM_PROMPT,
            user=build_user_prompt(session.topic_key, session.level, turns),
            schema_name="session_analysis",
            schema=analysis_schema(),
        )
        data = result.data
        requested_model = report.model
        report.model = result.model or report.model
        self._record_usage(report, requested_model, result)

        corrections = _clean_corrections(data.get("corrections") or [], turn_ids)
        for pos, c in enumerate(corrections):
            self.db.add(
                SentenceCorrection(
                    user_id=report.user_id, session_id=report.session_id, report_id=report.id, position=pos, **c
                )
            )
        for pos, v in enumerate(_clean_vocabulary(data.get("vocabulary") or [], turn_ids)):
            self.db.add(
                VocabularySuggestion(user_id=report.user_id, session_id=report.session_id, report_id=report.id, position=pos, **v)
            )

        # Scores
        counts = data.get("grammar_counts") or {}
        total = max(int(counts.get("sentences_total") or 0), 0)
        grammar_turns = {c["message_id"] for c in corrections if c["is_grammar_error"] and c["message_id"]}
        errors = max(int(counts.get("sentences_with_errors") or 0), len(grammar_turns))
        total = max(total, errors, metrics.turns)
        grammar = round(100 * (1 - min(errors, total) / total)) if total else None
        vocab_level = data.get("vocabulary_level") or {}
        vocabulary = max(0, min(100, int(vocab_level.get("score") or 0))) if vocab_level else None
        fluency, fluency_parts = fluency_score(metrics)
        assessed = [s for s in (grammar, vocabulary, fluency) if s is not None]
        report.grammar_score = grammar
        report.vocabulary_score = vocabulary
        report.fluency_score = fluency
        report.pronunciation_score = None
        report.overall_score = round(sum(assessed) / len(assessed)) if assessed else None
        report.cefr_estimate = vocab_level.get("cefr")

        next_topic = data.get("next_topic") or {}
        topic = TOPICS_BY_KEY.get(next_topic.get("topic_key", ""))
        content = {
            "summary": data.get("summary", ""),
            "strengths": data.get("strengths", [])[:4],
            "improvement_areas": data.get("improvement_areas", [])[:5],
            "repeated_mistakes": [r for r in data.get("repeated_mistakes", []) if int(r.get("count") or 0) >= 2][:5],
            "exercises": data.get("exercises", [])[:3],
            "vocabulary_to_practice": data.get("vocabulary_to_practice", [])[:8],
            "fluency_observations": data.get("fluency_observations", [])[:4],
            "next_topic": {"topic_key": topic.key, "title": topic.title, "reason": next_topic.get("reason", "")} if topic else None,
            "grammar_counts": {"sentences_total": total, "sentences_with_errors": min(errors, total)},
            "vocabulary_rationale": vocab_level.get("rationale", ""),
            "fluency_components": fluency_parts,
        }
        report.content_json = json.dumps(content)
        report.status = "completed"
        report.completed_at = utcnow()
        report.error_message = None
        await self.db.commit()
        log.info(
            "analysis completed",
            extra={"report_id": report.id, "corrections": len(corrections), "tokens_in": result.input_tokens, "tokens_out": result.output_tokens},
        )

    # ---- read ----------------------------------------------------------
    async def get(self, user_id: int, session_id: int) -> ReportOut | None:
        await self._session(user_id, session_id)
        report = await self._report_for(session_id)
        if report is None:
            return None
        return await self.to_out(report)

    async def to_out(self, report: SessionReport) -> ReportOut:
        corrections = list(
            (
                await self.db.execute(
                    select(SentenceCorrection).where(SentenceCorrection.report_id == report.id).order_by(SentenceCorrection.position)
                )
            ).scalars()
        )
        vocab = list(
            (
                await self.db.execute(
                    select(VocabularySuggestion)
                    .where(VocabularySuggestion.report_id == report.id)
                    .order_by(VocabularySuggestion.position)
                )
            ).scalars()
        )
        scores = []
        if report.status == "completed":
            for key, label, value in (
                ("overall", "Overall", report.overall_score),
                ("grammar", "Grammar", report.grammar_score),
                ("vocabulary", "Vocabulary", report.vocabulary_score),
                ("fluency", "Fluency", report.fluency_score),
                ("pronunciation", "Pronunciation", report.pronunciation_score),
            ):
                scores.append(ScoreOut(key=key, label=label, value=value, methodology=METHODOLOGY[key]))
        return ReportOut(
            id=report.id,
            session_id=report.session_id,
            status=report.status,
            model=report.model,
            error_message=report.error_message,
            created_at=report.created_at,
            completed_at=report.completed_at,
            scores=scores,
            cefr_estimate=report.cefr_estimate,
            metrics=json.loads(report.metrics_json) if report.metrics_json else None,
            content=json.loads(report.content_json) if report.content_json else None,
            corrections=[correction_out(c) for c in corrections],
            vocabulary=[VocabularyOut.model_validate(v) for v in vocab],
            estimated_cost_usd=report.estimated_cost_usd,
        )

    async def _has_practice_progress(self, report_id: int) -> bool:
        stmt = select(SentenceCorrection.id).where(
            SentenceCorrection.report_id == report_id,
            (SentenceCorrection.attempts > 0) | (SentenceCorrection.status == "learned"),
        )
        if (await self.db.execute(stmt.limit(1))).first() is not None:
            return True
        vocab = select(VocabularySuggestion.id).where(
            VocabularySuggestion.report_id == report_id, VocabularySuggestion.status == "learned"
        )
        return (await self.db.execute(vocab.limit(1))).first() is not None

    async def pending_report_ids(self) -> list[int]:
        stmt = select(SessionReport.id).where(SessionReport.status.in_(["pending", "running"])).order_by(SessionReport.id)
        return list((await self.db.execute(stmt)).scalars())

    async def _session(self, user_id: int, session_id: int) -> PracticeSession:
        s = (
            await self.db.execute(
                select(PracticeSession).where(PracticeSession.id == session_id, PracticeSession.user_id == user_id)
            )
        ).scalar_one_or_none()
        if s is None:
            raise NotFoundError("Practice session not found.")
        return s

    async def _report_for(self, session_id: int) -> SessionReport | None:
        return (
            await self.db.execute(select(SessionReport).where(SessionReport.session_id == session_id))
        ).scalar_one_or_none()

    async def _clear_results(self, report_id: int) -> None:
        await self.db.execute(delete(SentenceCorrection).where(SentenceCorrection.report_id == report_id))
        await self.db.execute(delete(VocabularySuggestion).where(VocabularySuggestion.report_id == report_id))


def _norm(text: str) -> str:
    return " ".join(words(text))


def _clip(value, limit: int) -> str:
    return str(value or "").strip()[:limit]


def _clean_corrections(items: list[dict], turn_ids: dict[int, int]) -> list[dict]:
    seen: set[str] = set()
    out = []
    for item in items:
        original = _clip(item.get("original"), 1000)
        corrected = _clip(item.get("corrected"), 1000)
        if not original or not corrected or _norm(original) == _norm(corrected):
            continue  # nothing to correct
        key = _norm(original)
        if key in seen:
            continue
        seen.add(key)
        category = item.get("category") if item.get("category") in CATEGORIES else "other"
        natural = _clip(item.get("natural"), 1000) or None
        professional = _clip(item.get("professional"), 1000) or None
        out.append(
            {
                "message_id": turn_ids.get(int(item.get("turn") or 0)),
                "original": original,
                "corrected": corrected,
                "natural": natural if natural and _norm(natural) != _norm(corrected) else None,
                "professional": professional if professional and _norm(professional) != _norm(corrected) else None,
                "explanation": _clip(item.get("explanation"), 1500),
                "category": category,
                "severity": "important" if item.get("severity") == "important" else "minor",
                "is_grammar_error": bool(item.get("is_grammar_error")),
            }
        )
    # Important mistakes first, keep the model's order otherwise.
    out.sort(key=lambda c: 0 if c["severity"] == "important" else 1)
    return out[:40]


def _clean_vocabulary(items: list[dict], turn_ids: dict[int, int]) -> list[dict]:
    out = []
    for item in items[:8]:
        original = _clip(item.get("original_phrase"), 300)
        suggestion = _clip(item.get("suggestion"), 300)
        if not original or not suggestion or _norm(original) == _norm(suggestion):
            continue
        out.append(
            {
                "message_id": turn_ids.get(int(item.get("turn") or 0)),
                "original_phrase": original,
                "suggestion": suggestion,
                "meaning": _clip(item.get("meaning"), 600),
                "example": _clip(item.get("example"), 600),
                "when_to_use": _clip(item.get("when_to_use"), 300),
            }
        )
    return out
