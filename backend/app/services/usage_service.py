"""AI usage of one learner across the whole app. Only token counts the providers reported; nothing is guessed."""

from datetime import timedelta

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.time import utcnow
from app.models import LearningUsage, PracticeSession, PresentationSession, SessionReport, UsageRecord, WritingSubmission
from app.schemas.usage import AppUsageOut, AreaUsageOut

NOTE = (
    "Token counts are reported by the AI provider and costs are estimates. Not included, because the provider doesn't report tokens "
    "for them or they are very small: spoken example sentences, transcribing practice recordings, and short feedback on exercises."
)


async def app_usage(db: AsyncSession, user_id: int, days: int) -> AppUsageOut:
    since = utcnow() - timedelta(days=days)
    u, r, w, p, x = UsageRecord, SessionReport, WritingSubmission, PresentationSession, LearningUsage
    queries = [
        ("voice", "Voice conversations", u.input_text_tokens + u.input_audio_tokens, u.input_cached_tokens, u.output_text_tokens + u.output_audio_tokens, u.estimated_cost_usd,
         lambda q: q.join(PracticeSession, PracticeSession.id == u.session_id).where(PracticeSession.user_id == user_id, u.created_at >= since)),
        ("reports", "Feedback reports", r.input_tokens, None, r.output_tokens, r.estimated_cost_usd,
         lambda q: q.where(r.user_id == user_id, r.created_at >= since, r.input_tokens > 0)),
        ("writing", "Writing practice", w.input_tokens, None, w.output_tokens, w.estimated_cost_usd,
         lambda q: q.where(w.user_id == user_id, w.created_at >= since)),
        ("presentation", "Presentation improvement plans", p.plan_input_tokens, None, p.plan_output_tokens, p.plan_cost_usd,
         lambda q: q.where(p.user_id == user_id, p.created_at >= since, p.plan_input_tokens > 0)),
        ("learning", "AI Learning Studio", x.input_tokens, x.cached_input_tokens, x.output_tokens, x.estimated_cost_usd,
         lambda q: q.where(x.user_id == user_id, x.created_at >= since)),
    ]
    areas = []
    for key, label, tokens_in, cached, tokens_out, cost, scoped in queries:
        columns = [func.count(), func.coalesce(func.sum(tokens_in), 0), func.coalesce(func.sum(tokens_out), 0), func.sum(cost)]
        if cached is not None:
            columns.append(func.coalesce(func.sum(cached), 0))
        row = (await db.execute(scoped(select(*columns)))).one()
        if row[0]:
            areas.append(
                AreaUsageOut(
                    key=key, label=label, calls=row[0], input_tokens=row[1], output_tokens=row[2], estimated_cost_usd=row[3],
                    cached_input_tokens=row[4] if cached is not None else None,
                )
            )
    costs = [a.estimated_cost_usd for a in areas if a.estimated_cost_usd is not None]
    return AppUsageOut(
        days=days, areas=areas, total_tokens=sum(a.input_tokens + a.output_tokens for a in areas), estimated_cost_usd=sum(costs) if costs else None, note=NOTE
    )
