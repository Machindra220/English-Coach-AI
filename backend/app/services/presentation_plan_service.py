"""AI improvement plan for AI Presentation Coach sessions with a voice conversation.

Runs after the linked communication report is finished. The model sees only the
stored camera numbers, the learner's transcript and the report. Each point must
cite evidence that can be checked here; anything unverifiable is dropped.
"""

import json
import logging

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai_providers.base import ProviderError, StructuredResult
from app.ai_providers.registry import ProviderRegistry
from app.analysis.compare import normalize
from app.analysis.presentation_plan_prompts import SYSTEM_PROMPT, build_user_prompt, plan_schema
from app.core.crypto import SecretBox
from app.core.errors import AppError, ConflictError, NotFoundError
from app.models import ConversationMessage, PracticeSession, PresentationSession, SentenceCorrection, SessionReport
from app.repositories.users import UserRepository
from app.services.pricing import estimate_text_cost
from app.services.provider_service import ProviderService

log = logging.getLogger("app.presentation.plan")

MIN_PLAN_WORDS = 20
REPORT_DONE = ("completed", "failed", "insufficient")


def flatten_metrics(metrics: dict) -> dict[str, float | int | str | None]:
    """{"head": {"looking_down_pct": 12}} -> {"head.looking_down_pct": 12}. Availability flags are left out."""
    out: dict[str, float | int | str | None] = {}
    for area, values in metrics.items():
        if not isinstance(values, dict):
            continue
        for key, value in values.items():
            if key == "available" or isinstance(value, bool):
                continue
            out[f"{area}.{key}"] = value
    return out


def report_facts(report: SessionReport | None) -> dict[str, float | int | str | None] | None:
    if report is None or report.status != "completed":
        return None
    content = json.loads(report.content_json or "{}")
    return {
        "overall_score": report.overall_score,
        "grammar_score": report.grammar_score,
        "vocabulary_score": report.vocabulary_score,
        "fluency_score": report.fluency_score,
        "cefr_estimate": report.cefr_estimate,
        "summary": (content.get("summary") or "")[:600] or None,
    }


def filter_evidence(items: list[dict], *, camera: dict, report: dict | None, has_corrections: bool, transcript_words: list[str]) -> list[dict]:
    """Keep only points whose evidence exists in the data we sent."""
    text = " " + " ".join(transcript_words) + " "
    kept = []
    for item in items:
        etype, evidence = item.get("evidence_type"), str(item.get("evidence") or "").strip()
        ok = False
        if etype == "camera":
            ok = evidence in camera and camera[evidence] is not None
        elif etype == "report":
            ok = (report is not None and evidence in report and report[evidence] is not None) or (evidence == "corrections" and has_corrections)
        elif etype == "transcript":
            quote = normalize(evidence.strip("\"'“”"))
            ok = len(quote) >= 3 and f" {' '.join(quote)} " in text
        if ok and str(item.get("point") or "").strip():
            kept.append(item)
    return kept


class PresentationPlanService:
    def __init__(self, db: AsyncSession, registry: ProviderRegistry, box: SecretBox):
        self.db = db
        self.registry = registry
        self.box = box
        self.providers = ProviderService(db, registry, box)

    # ---- scheduling ----------------------------------------------------
    async def prepare(self, pres: PresentationSession) -> tuple[int | None, bool]:
        """Called when a voice-mode session is saved, and again when its voice conversation ends.
        Makes sure the communication report exists. Returns (report id to queue, whether the plan can run now)."""
        from app.services.analysis_service import AnalysisService

        session = await self.db.get(PracticeSession, pres.practice_session_id) if pres.practice_session_id else None
        if session is None:
            pres.plan_status = "none"
            await self.db.commit()
            return None, False
        report_to_queue = None
        report = await self._report(session.id)
        if session.status == "active":
            # The voice conversation hasn't been closed yet (e.g. the tab closed); its end call resumes this.
            pres.plan_status = "waiting"
            await self.db.commit()
            return None, False
        if report is None:
            has_speech = (
                await self.db.execute(
                    select(ConversationMessage.id).where(ConversationMessage.session_id == session.id, ConversationMessage.role == "user").limit(1)
                )
            ).first()
            if has_speech:
                # Presentation Coach always includes the communication report, even if auto-analysis is off.
                report = await AnalysisService(self.db, self.registry, self.box).request(pres.user_id, session.id)
                if report.status == "pending":
                    report_to_queue = report.id
        ready = report is None or report.status in REPORT_DONE
        pres.plan_status = "pending" if ready else "waiting"
        pres.plan_error = None
        await self.db.commit()
        if not ready:
            # The report may have finished between the check and the commit above.
            await self.db.refresh(report)
            if report.status in REPORT_DONE:
                pres.plan_status = "pending"
                await self.db.commit()
                ready = True
        return report_to_queue, ready

    async def on_voice_end(self, practice_session_id: int) -> tuple[list[int], list[int]]:
        """A voice conversation was closed. Returns (report ids, plan ids) to queue."""
        rows = list(
            (
                await self.db.execute(
                    select(PresentationSession).where(
                        PresentationSession.practice_session_id == practice_session_id, PresentationSession.plan_status == "waiting"
                    )
                )
            ).scalars()
        )
        reports, plans = [], []
        for pres in rows:
            report_id, ready = await self.prepare(pres)
            if report_id is not None:
                reports.append(report_id)
            if ready:
                plans.append(pres.id)
        return reports, plans

    async def _report(self, practice_session_id: int) -> SessionReport | None:
        return (await self.db.execute(select(SessionReport).where(SessionReport.session_id == practice_session_id))).scalar_one_or_none()

    async def after_report(self, practice_session_id: int) -> list[int]:
        """The communication report finished: plans that were waiting for it can run."""
        rows = list(
            (
                await self.db.execute(
                    select(PresentationSession).where(
                        PresentationSession.practice_session_id == practice_session_id, PresentationSession.plan_status == "waiting"
                    )
                )
            ).scalars()
        )
        for r in rows:
            r.plan_status = "pending"
        await self.db.commit()
        return [r.id for r in rows]

    async def pending_ids(self) -> list[int]:
        stmt = select(PresentationSession.id).where(PresentationSession.plan_status.in_(["pending", "running"]))
        return list((await self.db.execute(stmt)).scalars())

    async def retry(self, user_id: int, pres_id: int) -> tuple[PresentationSession, int | None, bool]:
        """Write the plan again (after a failure, or to refresh it). Returns (row, report id to queue, plan ready)."""
        pres = await self.db.get(PresentationSession, pres_id)
        if pres is None or pres.user_id != user_id:
            raise NotFoundError("Presentation session not found.")
        if pres.practice_session_id is None:
            raise ConflictError("This session had no voice conversation, so there is no improvement plan.", code="no_voice")
        if pres.plan_status in ("pending", "running", "waiting"):
            return pres, None, pres.plan_status == "pending"
        report_id, ready = await self.prepare(pres)
        return pres, report_id, ready

    # ---- run -----------------------------------------------------------
    async def run(self, pres_id: int) -> None:
        pres = await self.db.get(PresentationSession, pres_id)
        if pres is None or pres.plan_status not in ("pending", "running"):
            return
        pres.plan_status = "running"
        await self.db.commit()
        try:
            await self._generate(pres)
        except (ProviderError, AppError) as exc:
            await self.db.rollback()
            await self._fail(pres_id, exc.message, usage=getattr(exc, "usage", None))
        except Exception:
            log.exception("plan crashed", extra={"presentation_id": pres_id})
            await self.db.rollback()
            await self._fail(pres_id, "Something went wrong while writing the improvement plan. Please try again.")

    async def _fail(self, pres_id: int, message: str, status: str = "failed", usage: StructuredResult | None = None) -> None:
        pres = await self.db.get(PresentationSession, pres_id)
        if pres is None:
            return
        pres.plan_status = status
        pres.plan_error = message[:500]
        if usage is not None:  # the provider answered, so it probably charged for the call
            session = await self.db.get(PracticeSession, pres.practice_session_id) if pres.practice_session_id else None
            if session is not None:
                self._record_usage(pres, await self._model(pres.user_id, session.provider), usage)
        await self.db.commit()

    async def _model(self, user_id: int, provider_id: str) -> str:
        settings = await UserRepository(self.db).get_settings(user_id)
        if settings and settings.preferred_provider == provider_id:
            return settings.analysis_model
        return self.registry.get(provider_id).info.default_analysis_model

    @staticmethod
    def _record_usage(pres: PresentationSession, model: str, result: StructuredResult) -> None:
        pres.plan_model = result.model or model
        pres.plan_input_tokens = result.input_tokens
        pres.plan_output_tokens = result.output_tokens
        pres.plan_cost_usd = estimate_text_cost(
            model, input_tokens=result.input_tokens, cached_input_tokens=result.cached_input_tokens, output_tokens=result.output_tokens,
            cache_write_tokens=result.cache_write_tokens,
        )

    async def _generate(self, pres: PresentationSession) -> None:
        session = await self.db.get(PracticeSession, pres.practice_session_id) if pres.practice_session_id else None
        if session is None:
            await self._fail(pres.id, "The voice conversation for this session was deleted.", status="skipped")
            return
        learner = list(
            (
                await self.db.execute(
                    select(ConversationMessage.text)
                    .where(ConversationMessage.session_id == session.id, ConversationMessage.role == "user")
                    .order_by(ConversationMessage.sequence, ConversationMessage.id)
                )
            ).scalars()
        )
        transcript_words = normalize(" ".join(learner))
        if len(transcript_words) < MIN_PLAN_WORDS:
            await self._fail(
                pres.id, f"There wasn't enough speech for an improvement plan ({len(transcript_words)} words).", status="skipped"
            )
            return

        report = await self._report(session.id)
        facts = report_facts(report)
        corrections: list[tuple[str, str]] = []
        if facts is not None and report is not None:
            corrections = [
                (c.original, c.corrected)
                for c in (
                    await self.db.execute(select(SentenceCorrection).where(SentenceCorrection.report_id == report.id).order_by(SentenceCorrection.position))
                ).scalars()
            ]
        camera = flatten_metrics(json.loads(pres.metrics_json))

        model = await self._model(pres.user_id, session.provider)
        api_key = await self.providers.get_api_key(pres.user_id, session.provider)
        result = await self.registry.text(session.provider).generate_json(
            api_key,
            model=model,
            system=SYSTEM_PROMPT,
            user=build_user_prompt(
                mode=pres.mode, scenario=pres.scenario, topic=pres.topic, level=session.level,
                camera=camera, report=facts, corrections=corrections, learner_turns=learner,
            ),
            schema_name="presentation_plan",
            schema=plan_schema(),
            max_output_tokens=4000,
            context="writing your improvement plan",
        )
        data = result.data
        check = dict(camera=camera, report=facts, has_corrections=bool(corrections), transcript_words=transcript_words)
        plan = {
            "summary": str(data.get("summary") or "")[:800],
            "clarity": str(data.get("clarity") or "")[:500],
            "professionalism": str(data.get("professionalism") or "")[:500],
            "did_well": filter_evidence(list(data.get("did_well") or []), **check)[:3],
            "improve": filter_evidence(list(data.get("improve") or []), **check)[:3],
            "body_language_exercises": [str(x)[:300] for x in (data.get("body_language_exercises") or [])][:3],
            "speaking_exercises": [str(x)[:300] for x in (data.get("speaking_exercises") or [])][:3],
            "next_session": data.get("next_session"),
            "camera_limited": [k for k, v in camera.items() if v is None],
            "communication_available": facts is not None,
        }
        pres.plan_json = json.dumps(plan)
        pres.plan_status = "completed"
        pres.plan_error = None
        self._record_usage(pres, model, result)
        await self.db.commit()
        dropped = len(data.get("did_well") or []) + len(data.get("improve") or []) - len(plan["did_well"]) - len(plan["improve"])
        log.info("plan completed", extra={"presentation_id": pres.id, "dropped_unverified": dropped})
