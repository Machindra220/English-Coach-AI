"""How much AI was used day by day, and how often saved work was used again. Counted from saved records; no AI, no estimates of tokens."""

from collections import defaultdict
from datetime import date, datetime

from sqlalchemy import case, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import NotFoundError
from app.core.local_time import local_day, today
from app.models import LearningActivity, LearningAttempt, LearningCollection, LearningLesson, LearningQuestion, LearningTopic, LearningTopicSection, LearningUsage
from app.schemas.learning import UsageDayOut, UsageReportOut
from app.services.learning_course import load_material
from app.services.learning_progress import ACTIVE_SECONDS, day_of
from app.services.learning_usage import usage_summary


async def usage_report(db: AsyncSession, user_id: int, offset: int, *, start: date | None, end: date | None, collection_id: int | None) -> UsageReportOut:
    u, x = LearningUsage, LearningActivity
    if collection_id is not None:
        c = LearningCollection
        if (await db.execute(select(c.id).where(c.id == collection_id, c.user_id == user_id))).first() is None:
            raise NotFoundError("Collection not found.")
    only = lambda column: [column == collection_id] if collection_id is not None else []  # noqa: E731
    end = min(end or today(offset), today(offset))
    if start is None:
        first: datetime | None = (await db.execute(select(func.min(u.created_at)).where(u.user_id == user_id, *only(u.collection_id)))).scalar_one()
        start = local_day(first, offset) if first else end
    start = min(start, end)

    day = day_of(u.created_at, offset)
    rows = await db.execute(
        select(
            day, func.count(), func.sum(case((u.succeeded.is_(False), 1), else_=0)), func.coalesce(func.sum(u.input_tokens), 0), func.coalesce(func.sum(u.output_tokens), 0),
            func.sum(u.audio_seconds), func.sum(u.estimated_cost_usd), func.coalesce(func.sum(u.cached_input_tokens), 0),
        )
        .where(u.user_id == user_id, day.between(str(start), str(end)), *only(u.collection_id))
        .group_by(day)
        .order_by(day)
    )
    days, cached = [], 0
    for d, calls, failed, tin, tout, seconds, cost, from_cache in rows.all():
        days.append(UsageDayOut(day=d, calls=calls, failed_calls=failed or 0, input_tokens=tin, output_tokens=tout, audio_seconds=seconds, estimated_cost_usd=cost))
        cached += from_cache

    study = [x.user_id == user_id, x.kind == "study", *only(x.collection_id)]
    measured_since = (await db.execute(select(func.min(x.day)).where(*study))).scalar_one()
    sessions = (await db.execute(select(x.topic_id, x.collection_id, x.day).where(*study, x.seconds >= ACTIVE_SECONDS, x.day.between(start, end)))).all()
    tokens = sum(d.input_tokens + d.output_tokens for d in days if measured_since and d.day >= measured_since)
    written, reused, saved = await _lessons(db, user_id, offset, sessions, start, end, collection_id)

    a, q = LearningAttempt, LearningQuestion
    first_day, made = func.min(day_of(a.created_at, offset)), func.max(day_of(q.created_at, offset))
    rounds = (
        select(first_day.label("day"), made.label("made")).join(q, q.id == a.question_id).where(a.user_id == user_id, *only(q.collection_id)).group_by(a.round)
        .having(first_day.between(str(start), str(end))).subquery()
    )
    quizzes, old = (await db.execute(select(func.count(), func.count().filter(rounds.c.made < rounds.c.day)))).one()
    summary = await usage_summary(db, user_id, collection_id=collection_id, days=(start, end), offset=offset)
    return UsageReportOut(
        **summary.model_dump(), start=start, end=end, failed_calls=sum(d.failed_calls for d in days), cached_input_tokens=cached, days=days, study_sessions=len(sessions),
        tokens_per_session=round(tokens / len(sessions)) if sessions and tokens else None, lessons_written=written, lessons_reused=reused, lesson_tokens_saved=saved,
        quizzes=quizzes, quizzes_reused=old,
    )


async def _lessons(db: AsyncSession, user_id: int, offset: int, sessions: list, start: date, end: date, collection_id: int | None) -> tuple[int, int, int | None]:
    """(lessons written, study sessions with a lesson saved on an earlier day, tokens reported for writing those lessons)."""
    x, t, s = LearningLesson, LearningTopic, LearningTopicSection
    only = [x.collection_id == collection_id] if collection_id is not None else []
    lessons: dict[tuple[int, str], list[tuple[date, int | None]]] = defaultdict(list)
    rows = select(x.collection_id, x.scope_key, x.created_at, x.input_tokens, x.output_tokens).where(x.user_id == user_id, x.variant == "lesson", x.part == 1, *only)
    for cid, key, created, tin, tout in (await db.execute(rows)).all():
        lessons[cid, key].append((local_day(created, offset), tin + tout if tin is not None and tout is not None else None))
    op = LearningUsage
    written = select(func.count()).where(
        op.user_id == user_id, op.operation == "lesson", op.succeeded.is_(True), day_of(op.created_at, offset).between(str(start), str(end)),
        *([op.collection_id == collection_id] if collection_id is not None else []),
    )
    made = (await db.execute(written)).scalar_one()
    courses = {cid for cid, _ in lessons} & {cid for _, cid, _ in sessions}
    if not courses:
        return made, 0, None
    topics = {i: (cid, scope) for i, cid, scope in (await db.execute(select(t.id, t.collection_id, t.scope).where(t.user_id == user_id, t.collection_id.in_(courses)))).all()}
    sections: dict[int, list[tuple[int, bool]]] = defaultdict(list)
    linked = select(s.topic_id, s.section_id, s.with_subsections).join(t, t.id == s.topic_id).where(t.user_id == user_id, t.collection_id.in_(courses)).order_by(s.position)
    for topic_id, section_id, below in (await db.execute(linked)).all():
        sections[topic_id].append((section_id, bool(below)))
    materials = {cid: await load_material(db, user_id, cid) for cid in courses}
    keys: dict[int, str] = {}
    reused, saved = 0, []
    for topic_id, _, day in sessions:
        if topic_id not in topics:
            continue
        cid, scope = topics[topic_id]
        if topic_id not in keys:
            keys[topic_id] = scope or materials[cid].scope_key(materials[cid].expand(sections[topic_id]))
        for created, tokens in lessons.get((cid, keys[topic_id]), []):
            if created < day:
                reused += 1
                saved.append(tokens)
    known = [n for n in saved if n is not None]
    return made, reused, sum(known) if known else None
