"""Saved results as numbers: what happened on which day, and the evidence for each topic. No AI.

The journal, analytics and goals all count with these functions, so two pages never show different numbers.
"""

import json
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from datetime import date, datetime

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.local_time import local_day
from app.learning.mastery import Result, Understanding, own_words, task_score, understanding
from app.models import (
    LearningActivity,
    LearningAttempt,
    LearningCollection,
    LearningLesson,
    LearningMasteryHistory,
    LearningMessage,
    LearningQuestion,
    LearningSession,
    LearningTask,
    LearningTeachback,
    LearningTopic,
)

# A day counts as active from one minute of study time, or with any answer, question, lesson or milestone.
ACTIVE_SECONDS = 60


def day_of(column, offset: int):
    """The learner's calendar day of a UTC timestamp, as text."""
    return func.date(column, f"{-offset:+d} minutes")


def minutes(seconds: dict[date, int], days) -> float:
    return round(sum(seconds.get(d, 0) for d in days) / 60, 1)


@dataclass
class Days:
    """Counts per calendar day of the learner."""

    seconds: dict[date, int] = field(default_factory=dict)
    sessions: Counter[date] = field(default_factory=Counter)  # a topic studied for at least a minute on a day
    topics: Counter[date] = field(default_factory=Counter)
    quizzes: Counter[date] = field(default_factory=Counter)
    tasks: Counter[date] = field(default_factory=Counter)
    explanations: Counter[date] = field(default_factory=Counter)
    revisions: Counter[date] = field(default_factory=Counter)
    active: set[date] = field(default_factory=set)
    tasks_done: int = 0  # also those finished before days were recorded


async def load_days(db: AsyncSession, user_id: int, offset: int, collection_id: int | None = None) -> Days:
    """Older days come from real timestamps; study time exists only since it is measured."""
    x, a, q, t, k, m = LearningActivity, LearningAttempt, LearningQuestion, LearningTopic, LearningTask, LearningMessage
    only = lambda column: [column == collection_id] if collection_id is not None else []  # noqa: E731
    out = Days()
    studied = select(x.day, func.sum(x.seconds), func.count().filter(x.seconds >= ACTIVE_SECONDS)).where(x.user_id == user_id, x.kind == "study", *only(x.collection_id))
    for day, seconds, sessions in (await db.execute(studied.group_by(x.day))).all():
        out.seconds[day], out.sessions[day] = seconds, sessions

    async def per_day(column, *where, count=None, link=None) -> dict[date, int]:
        day = day_of(column, offset)
        query = select(day, func.count() if count is None else count).select_from(column.class_)
        if link is not None and collection_id is not None:
            query = query.join(*link).where(link[0].collection_id == collection_id)
        return {date.fromisoformat(d): n for d, n in (await db.execute(query.where(*where).group_by(day))).all() if d}

    out.topics.update(await per_day(t.completed_at, t.user_id == user_id, t.status == "completed", *only(t.collection_id)))
    out.quizzes.update(await per_day(a.created_at, a.user_id == user_id, count=func.count(a.round.distinct()), link=(q, q.id == a.question_id)))
    out.active = set(out.topics) | set(out.quizzes) | {d for d, s in out.seconds.items() if s >= ACTIVE_SECONDS}
    out.active |= set(await per_day(m.created_at, m.user_id == user_id, m.role == "user", link=(LearningSession, LearningSession.id == m.session_id)))
    out.active |= set(await per_day(LearningLesson.created_at, LearningLesson.user_id == user_id, *only(LearningLesson.collection_id)))
    out.tasks_done = (await db.execute(select(func.count()).select_from(k).where(k.user_id == user_id, k.done.is_(True), *only(k.collection_id)))).scalar_one()
    milestones = select(x.day, x.kind, func.count(), func.sum(x.collection_id.is_(None))).where(x.user_id == user_id, x.kind != "study", *only(x.collection_id))
    for day, kind, count, deleted in (await db.execute(milestones.group_by(x.day, x.kind))).all():
        out.active.add(day)
        if kind == "task":
            out.tasks[day] += count
            out.tasks_done += deleted or 0
        elif kind == "teachback":
            out.explanations[day] += count
        elif kind == "revision":
            out.revisions[day] += count
        elif kind in ("topic", "quiz") and deleted:  # their collection is gone, but the work was done
            (out.topics if kind == "topic" else out.quizzes)[day] += deleted
    return out


@dataclass(frozen=True)
class Answer:
    question_id: int
    round: str
    kind: str
    day: date
    score: int


@dataclass(frozen=True)
class Explanation:
    id: int
    day: date
    overall: int
    reference: str


@dataclass
class Evidence:
    """Everything that was checked about one topic, oldest first."""

    results: list[tuple[datetime, Result]] = field(default_factory=list)
    answers: list[Answer] = field(default_factory=list)
    explanations: list[Explanation] = field(default_factory=list)

    @property
    def ordered(self) -> list[Result]:
        return [r for _, r in sorted(self.results, key=lambda x: x[0])]


async def load_evidence(db: AsyncSession, user_id: int, offset: int, *, topic_id: int | None = None, collection_id: int | None = None) -> dict[int, Evidence]:
    out: dict[int, Evidence] = defaultdict(Evidence)
    a, q, e, k = LearningAttempt, LearningQuestion, LearningTeachback, LearningTask

    def only(model):
        return [model.user_id == user_id, model.topic_id.is_not(None) if topic_id is None else model.topic_id == topic_id] + (
            [model.collection_id == collection_id] if collection_id is not None else []
        )

    rows = select(q.topic_id, q.id, q.kind, a.round, a.score, a.answer.is_not(None), a.created_at).join(a, a.question_id == q.id).where(*only(q)).order_by(a.id)
    for topic, question, kind, round_, score, answered, at in (await db.execute(rows)).all():
        day = local_day(at, offset)
        out[topic].answers.append(Answer(question, round_, kind, day, score))
        out[topic].results.append((_plain(at), Result("quiz", question, day, score, own_words(kind, "" if answered else None))))
    rows = select(e.topic_id, e.id, e.overall, e.reference_hash, e.after_answer, e.created_at).where(*only(e), e.number.is_not(None)).order_by(e.id)
    for topic, id_, overall, reference, after, at in (await db.execute(rows)).all():
        day = local_day(at, offset)
        out[topic].explanations.append(Explanation(id_, day, overall, reference))
        out[topic].results.append((_plain(at), Result("explanation", id_, day, overall, True, after)))
    rows = select(k.topic_id, k.id, k.reviews_json).where(*only(k), k.reviews_json != "[]")
    for topic, id_, reviews in (await db.execute(rows)).all():
        for review in json.loads(reviews):
            if (score := task_score(review["criteria"])) is not None:
                at = datetime.fromisoformat(review["created_at"])
                out[topic].results.append((_plain(at), Result("task", id_, local_day(at, offset), score, after_answer=review.get("after_solution", False))))
    return out


def _plain(moment: datetime) -> datetime:
    return moment.replace(tzinfo=None)


async def topic_understanding(db: AsyncSession, topic: LearningTopic, offset: int) -> Understanding:
    evidence = (await load_evidence(db, topic.user_id, offset, topic_id=topic.id)).get(topic.id)
    return understanding(topic.status != "not_started", evidence.ordered if evidence else [])


async def record_level(db: AsyncSession, topic: LearningTopic, offset: int, day: date) -> None:
    """Adds a line to the history when the level is another one than before."""
    now = await topic_understanding(db, topic, offset)
    h = LearningMasteryHistory
    last = (await db.execute(select(h.level).where(h.user_id == topic.user_id, h.topic_id == topic.id).order_by(h.id.desc()).limit(1))).scalar_one_or_none()
    if now.level != (last or "not_started"):
        db.add(h(user_id=topic.user_id, collection_id=topic.collection_id, topic_id=topic.id, day=day, level=now.level, score=now.average, results=now.results))


async def collection_titles(db: AsyncSession, user_id: int) -> dict[int, str]:
    c = LearningCollection
    return dict((await db.execute(select(c.id, c.title).where(c.user_id == user_id))).all())
