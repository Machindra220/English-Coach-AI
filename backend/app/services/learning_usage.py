"""Usage of every AI call made by the Learning Studio."""

from datetime import date

from sqlalchemy import case, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai_providers.base import EmbeddingResult, SpokenText, StructuredResult, Transcription
from app.models import LearningUsage
from app.schemas.learning import LearningUsageOut, UsageRowOut
from app.services.pricing import (
    PRICE_TABLE_VERSION,
    WEB_SEARCH_PRICES,
    estimate_embedding_cost,
    estimate_realtime_cost,
    estimate_text_cost,
    estimate_transcription_cost,
)

LABELS = {
    "index": "Indexing material", "search": "Searching", "answer": "Answers", "summary": "Conversation notes",
    "plan": "Learning plans",
    "lesson": "Lessons",
    "explain": "Extra explanations",
    "resources": "Web resources",
    "practice": "Quiz questions and flashcards",
    "grading": "Checking answers",
    "task": "Hands-on tasks",
    "review": "Reviewing your work",
    "transcription": "Writing down recordings",
    "teachback": "Checking explanations",
    "speech": "Natural reading voice",
    "reflection": "Journal entries from your reflection",
    "progress": "Summaries of your progress",
}


def text_usage(user_id: int, operation: str, provider: str, model: str, result: StructuredResult, *, succeeded: bool = True, **refs) -> LearningUsage:
    # Providers always count at least one input token, so zero means "not reported".
    reported = result.input_tokens > 0
    cost = (
        estimate_text_cost(
            model, input_tokens=result.input_tokens, cached_input_tokens=result.cached_input_tokens, output_tokens=result.output_tokens,
            cache_write_tokens=result.cache_write_tokens,
        )
        if reported
        else None
    )
    if cost is not None and result.web_searches:
        fee = WEB_SEARCH_PRICES.get(provider)
        cost = cost + fee * result.web_searches if fee is not None else None
    return LearningUsage(
        user_id=user_id, operation=operation, provider=provider, model=model, succeeded=succeeded,
        input_tokens=result.input_tokens if reported else None,
        cached_input_tokens=result.cached_input_tokens if reported else None,
        output_tokens=result.output_tokens if reported else None,
        web_searches=result.web_searches or None,
        estimated_cost_usd=cost, price_table_version=PRICE_TABLE_VERSION if cost is not None else None, **refs,
    )


def embedding_usage(user_id: int, operation: str, provider: str, model: str, result: EmbeddingResult, **refs) -> LearningUsage:
    cost = estimate_embedding_cost(model, result.input_tokens)
    return LearningUsage(
        user_id=user_id, operation=operation, provider=provider, model=model,
        input_tokens=result.input_tokens, output_tokens=0 if result.input_tokens is not None else None,
        estimated_cost_usd=cost, price_table_version=PRICE_TABLE_VERSION if cost is not None else None, **refs,
    )


def _known_sum(*values: float | None) -> float | None:
    known = [v for v in values if v is not None]
    return sum(known) if known else None


def transcription_usage(user_id: int, provider: str, result: Transcription, measured_seconds: float, **refs) -> LearningUsage:
    """Speech is billed by length or by audio tokens. The length is the provider's, or else the one the browser measured."""
    seconds = result.seconds if result.seconds is not None else measured_seconds
    cost = estimate_transcription_cost(result.model, seconds)
    return LearningUsage(
        user_id=user_id, operation="transcription", provider=provider, model=result.model, input_tokens=result.input_tokens, output_tokens=result.output_tokens,
        audio_seconds=round(seconds, 1), audio_tokens=result.audio_tokens, estimated_cost_usd=cost, price_table_version=PRICE_TABLE_VERSION if cost is not None else None, **refs,
    )


def speech_usage(user_id: int, provider: str, result: SpokenText, seconds: float | None, **refs) -> LearningUsage:
    cost = None
    if result.audio_tokens is not None:
        cost = estimate_realtime_cost(
            result.model, input_text=result.input_tokens or 0, input_audio=0, input_cached=0, output_text=result.output_tokens or 0, output_audio=result.audio_tokens
        )
    return LearningUsage(
        user_id=user_id, operation="speech", provider=provider, model=result.model, input_tokens=result.input_tokens, output_tokens=result.output_tokens,
        audio_seconds=seconds, audio_tokens=result.audio_tokens, estimated_cost_usd=cost, price_table_version=PRICE_TABLE_VERSION if cost is not None else None, **refs,
    )


def _day(column, offset: int):
    return func.date(column, f"{-offset:+d} minutes")


async def usage_summary(
    db: AsyncSession, user_id: int, *, collection_id: int | None = None, session_id: int | None = None, days: tuple[date, date] | None = None, offset: int = 0
) -> LearningUsageOut:
    u = LearningUsage
    query = (
        select(
            u.operation, u.model, func.count(), func.sum(case((u.succeeded.is_(False), 1), else_=0)),
            func.coalesce(func.sum(u.input_tokens), 0), func.coalesce(func.sum(u.output_tokens), 0),
            func.sum(case((u.input_tokens.is_(None), 1), else_=0)), func.sum(u.estimated_cost_usd),
            func.sum(u.audio_seconds), func.sum(u.audio_tokens),
        )
        .where(u.user_id == user_id)
        .group_by(u.operation, u.model)
        .order_by(u.operation, u.model)
    )
    if collection_id is not None:
        query = query.where(u.collection_id == collection_id)
    if session_id is not None:
        query = query.where(u.session_id == session_id)
    if days is not None:
        query = query.where(_day(u.created_at, offset).between(str(days[0]), str(days[1])))
    rows = [
        UsageRowOut(
            operation=op, label=LABELS.get(op, op), model=model, calls=calls, failed_calls=int(failed or 0), input_tokens=int(tin), output_tokens=int(tout),
            unreported_calls=int(unreported or 0), estimated_cost_usd=cost, audio_seconds=seconds, audio_tokens=audio,
        )
        for op, model, calls, failed, tin, tout, unreported, cost, seconds, audio in (await db.execute(query)).all()
    ]
    costs = [r.estimated_cost_usd for r in rows if r.estimated_cost_usd is not None]
    tin, tout = sum(r.input_tokens for r in rows), sum(r.output_tokens for r in rows)
    return LearningUsageOut(
        calls=sum(r.calls for r in rows), input_tokens=tin, output_tokens=tout, total_tokens=tin + tout,
        unreported_calls=sum(r.unreported_calls for r in rows), estimated_cost_usd=sum(costs) if costs else None, rows=rows,
        audio_seconds=_known_sum(*(r.audio_seconds for r in rows)), audio_tokens=_known_sum(*(r.audio_tokens for r in rows)),
        note="Token counts are reported by the AI provider and cover text only; speech is shown separately in minutes. Costs are estimates; check your provider's dashboard for actual charges.",
    )
