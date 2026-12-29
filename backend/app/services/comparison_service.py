"""Phase 4: side-by-side comparison of the AI providers, with the learner's own usage numbers."""

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai_providers.registry import ProviderRegistry
from app.core.crypto import SecretBox
from app.models import PracticeSession, SessionReport, UsageRecord, WritingSubmission
from app.repositories.users import UserRepository
from app.schemas.providers import ComparisonOut, ProviderComparisonOut, ProviderUsageOut
from app.services.pricing import REALTIME_PRICES, price_table_for_display
from app.services.provider_service import ProviderService

TRANSPORT = {"openai": "WebRTC (browser to OpenAI)", "gemini": "WebSocket (browser to Google)"}
NOTES = {
    "openai": [
        "Separate transcription model for your speech (you can choose it in Settings).",
        "Noise reduction by OpenAI, matched to your microphone.",
    ],
    "gemini": [
        "Lower audio price per token than OpenAI's models.",
        "Your speech is transcribed by the Live model itself.",
        "Noise reduction by your browser. Needs more bandwidth than OpenAI while you speak.",
        "Free tier available in Google AI Studio (Google may use free-tier data to improve its products).",
    ],
}


class ComparisonService:
    def __init__(self, db: AsyncSession, registry: ProviderRegistry, box: SecretBox):
        self.db = db
        self.registry = registry
        self.providers = ProviderService(db, registry, box)

    async def compare(self, user_id: int) -> ComparisonOut:
        settings = await UserRepository(self.db).get_settings(user_id)
        statuses = {s.provider: s for s in await self.providers.statuses(user_id)}
        out = []
        for info in self.registry.all_info():
            price = REALTIME_PRICES.get(info.default_realtime_model)
            status = statuses.get(info.id)
            out.append(
                ProviderComparisonOut(
                    id=info.id,
                    name=info.name,
                    key_status=status.status if status else "not_configured",
                    is_preferred=bool(settings and settings.preferred_provider == info.id),
                    realtime_transport=TRANSPORT.get(info.id, "Realtime"),
                    default_realtime_model=info.default_realtime_model,
                    default_analysis_model=info.default_analysis_model,
                    voices=len(info.voices),
                    built_in_transcription=all(m.id.endswith("builtin") for m in info.transcription_models),
                    pronunciation_assessment=info.capabilities.pronunciation_assessment,
                    audio_in_per_million=price.audio_in if price else None,
                    audio_out_per_million=price.audio_out if price else None,
                    notes=NOTES.get(info.id, []),
                    usage=await self._usage(user_id, info.id),
                )
            )
        return ComparisonOut(providers=out, price_note=price_table_for_display()["note"])

    async def _usage(self, user_id: int, provider: str) -> ProviderUsageOut:
        mine = (PracticeSession.user_id == user_id) & (PracticeSession.provider == provider)
        sessions, seconds, last = (
            await self.db.execute(
                select(func.count(PracticeSession.id), func.coalesce(func.sum(PracticeSession.duration_seconds), 0), func.max(PracticeSession.started_at)).where(mine)
            )
        ).one()
        cost = (
            await self.db.execute(
                select(func.coalesce(func.sum(UsageRecord.estimated_cost_usd), 0.0)).join(PracticeSession, UsageRecord.session_id == PracticeSession.id).where(mine)
            )
        ).scalar_one()
        report_cost, avg, reports = (
            await self.db.execute(
                select(
                    func.coalesce(func.sum(SessionReport.estimated_cost_usd), 0.0),
                    func.avg(SessionReport.overall_score),
                    func.count(SessionReport.id),
                )
                .join(PracticeSession, SessionReport.session_id == PracticeSession.id)
                .where(mine, SessionReport.status == "completed")
            )
        ).one()
        w_count, w_cost = (
            await self.db.execute(
                select(func.count(WritingSubmission.id), func.coalesce(func.sum(WritingSubmission.estimated_cost_usd), 0.0)).where(
                    WritingSubmission.user_id == user_id, WritingSubmission.provider == provider
                )
            )
        ).one()
        return ProviderUsageOut(
            sessions=int(sessions),
            speaking_minutes=round(float(seconds) / 60, 1),
            estimated_cost_usd=round(float(cost) + float(report_cost) + float(w_cost), 4),
            average_overall_score=round(float(avg), 1) if avg is not None else None,
            reports=int(reports),
            writing_submissions=int(w_count),
            last_used_at=last,
        )
