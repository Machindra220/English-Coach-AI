"""Learning goals. Progress is counted from saved records each time and never stored. No AI."""

import json
import math
from datetime import date, timedelta

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ConflictError, NotFoundError
from app.core.local_time import today
from app.models import LearningCollection, LearningGoal, LearningTopic
from app.schemas.learning_analytics import ActionOut, GoalIn, GoalListOut, GoalOut, GoalPeriodOut, GoalTopicOut
from app.services.learning_course import current_topic
from app.services.learning_progress import Days, load_days, minutes

MAX_GOALS = 50
SHOWN = {"day": 14, "week": 8}  # finished periods
UNITS = {
    "minutes": ("minute", "minutes"), "topics": ("topic", "topics"), "explanations": ("explanation", "explanations"),
    "quizzes": ("quiz", "quizzes"), "revisions": ("revision", "revisions"),
}
ACTIONS = {"lesson": "study", "listen": "listen", "explain": "explain", "quiz": "practise", "task": "task", "revision": "revise"}
ENOUGH_PERIODS = 3  # before a lower target is suggested


def _counted(n: float, metric: str) -> str:
    return f"{n:g} {UNITS[metric][0 if n == 1 else 1]}"


def period_start(day: date, period: str) -> date:
    return day if period == "day" else day - timedelta(days=day.weekday())


def value_of(days: Days, metric: str, start: date, period: str) -> float:
    span = [start + timedelta(days=n) for n in range(1 if period == "day" else 7)]
    if metric == "minutes":
        return minutes(days.seconds, span)
    return sum(getattr(days, metric)[d] for d in span)


def finished_periods(days: Days, metric: str, target: int, period: str, start_day: date, end: date) -> list[GoalPeriodOut]:
    """All periods from the start of the goal up to, but not including, the one of `end`.

    The week in which the goal was made only counts when its target was reached, because it was shorter.
    """
    out = []
    step = timedelta(days=1 if period == "day" else 7)
    start, last = period_start(start_day, period), period_start(end, period)
    while start < last:
        value = value_of(days, metric, start, period)
        if value >= target or start >= start_day:
            out.append(GoalPeriodOut(start=start, value=value, reached=value >= target))
        start += step
    return out


def suggest(target: int, history: list[GoalPeriodOut]) -> int | None:
    """A smaller target when the last ones were clearly out of reach: about what was really done on the days with activity."""
    recent = history[-7:]
    if len(recent) < ENOUGH_PERIODS or 2 * sum(p.reached for p in recent) >= len(recent):
        return None
    done = [p.value for p in recent if p.value > 0]
    if not done:
        return None
    usual = sum(done) / len(done)
    if usual > 0.75 * target:
        return None
    smaller = max(1, math.ceil(usual / 5) * 5 if target >= 20 else round(usual))
    return smaller if smaller < target else None


class LearningGoals:
    def __init__(self, db: AsyncSession, offset: int):
        self.db = db
        self.offset = offset
        self.today = today(offset)

    async def _goal(self, user_id: int, goal_id: int) -> LearningGoal:
        g = LearningGoal
        row = (await self.db.execute(select(g).where(g.id == goal_id, g.user_id == user_id))).scalar_one_or_none()
        if row is None:
            raise NotFoundError("Goal not found.")
        return row

    async def _apply(self, row: LearningGoal, data: GoalIn) -> None:
        titles = {}
        if data.collection_id is not None:
            c, t = LearningCollection, LearningTopic
            if (await self.db.execute(select(c.id).where(c.id == data.collection_id, c.user_id == row.user_id))).first() is None:
                raise NotFoundError("Collection not found.")
            if data.topic_scope == "chosen":
                found = await self.db.execute(select(t.id, t.title).where(t.user_id == row.user_id, t.collection_id == data.collection_id, t.id.in_(data.topic_ids)))
                titles = dict(found.all())
                # A topic that has left the plan stays in the goal when it was there before.
                titles |= {x["id"]: x["title"] for x in json.loads(row.topics_json or "[]") if x["id"] in data.topic_ids and x["id"] not in titles}
                if set(data.topic_ids) - titles.keys():
                    raise NotFoundError("Topic not found.")
        if (row.period, row.metric, row.target) != (data.period, data.metric, data.target):
            row.start_day = self.today  # earlier days had another target, so they aren't judged by the new one
        for name in ("title", "period", "metric", "target", "collection_id", "topic_scope", "target_date", "activity"):
            setattr(row, name, getattr(data, name))
        row.topics_json = json.dumps([{"id": i, "title": titles[i]} for i in dict.fromkeys(data.topic_ids)] if data.topic_scope == "chosen" else [])

    async def create(self, user_id: int, data: GoalIn) -> GoalOut:
        g = LearningGoal
        if (await self.db.execute(select(func.count()).select_from(g).where(g.user_id == user_id))).scalar_one() >= MAX_GOALS:
            raise ConflictError("There are too many goals. Delete some old ones first.", code="too_many_goals")
        row = g(user_id=user_id, start_day=self.today, status="active")
        await self._apply(row, data)
        self.db.add(row)
        await self.db.commit()
        return await self._out(row)

    async def update(self, user_id: int, goal_id: int, data: GoalIn) -> GoalOut:
        row = await self._goal(user_id, goal_id)
        await self._apply(row, data)
        await self.db.commit()
        return await self._out(row)

    async def set_status(self, user_id: int, goal_id: int, status: str) -> GoalOut:
        row = await self._goal(user_id, goal_id)
        if row.status != status:
            row.status, row.finished_day = status, self.today if status == "finished" else None
            await self.db.commit()
        return await self._out(row)

    async def delete(self, user_id: int, goal_id: int) -> None:
        await self.db.delete(await self._goal(user_id, goal_id))
        await self.db.commit()

    async def list(self, user_id: int) -> GoalListOut:
        g = LearningGoal
        rows = (await self.db.execute(select(g).where(g.user_id == user_id).order_by(g.status, g.id.desc()))).scalars().all()
        cache: dict = {}
        return GoalListOut(today=self.today, items=[await self._out(r, cache) for r in rows])

    async def _out(self, g: LearningGoal, cache: dict | None = None) -> GoalOut:
        cache = {} if cache is None else cache
        end = g.finished_day or self.today
        value, remaining, history, suggested = None, None, [], None
        if g.metric and g.period and g.target:
            if ("days", g.collection_id) not in cache:
                cache["days", g.collection_id] = await load_days(self.db, g.user_id, self.offset, g.collection_id)
            days: Days = cache["days", g.collection_id]
            value = value_of(days, g.metric, period_start(end, g.period), g.period)
            remaining = round(max(g.target - value, 0), 1)
            history = finished_periods(days, g.metric, g.target, g.period, g.start_day, end)
            suggested = suggest(g.target, history) if g.status == "active" else None
        course, topics = None, []
        if g.collection_id is not None:
            if ("course", g.collection_id) not in cache:
                c, t = LearningCollection, LearningTopic
                title = (await self.db.execute(select(c.title).where(c.id == g.collection_id))).scalar_one()
                rows = await self.db.execute(select(t.id, t.title, t.status, t.last_studied_at).where(t.collection_id == g.collection_id, t.user_id == g.user_id).order_by(t.position, t.id))
                cache["course", g.collection_id] = (title, rows.all())
            course, topics = cache["course", g.collection_id]
        chosen = [x["id"] for x in json.loads(g.topics_json)]
        wanted = topics if g.topic_scope == "all" else [t for t in topics if t.id in set(chosen)] if g.topic_scope == "chosen" else []
        left = [t for t in wanted if t.status != "completed"]
        days_left = (g.target_date - self.today).days if g.target_date else None
        per_week = math.ceil(7 * len(left) / (days_left + 1)) if left and days_left is not None and days_left >= 0 else None
        step = None
        # The first topic that is still open; without topics in the goal, where the learner stopped in the course
        if g.status == "active" and (following := current_topic(left or topics)) is not None:
            step = ActionOut(action=ACTIONS[g.activity or "lesson"], collection_id=g.collection_id, topic_id=following.id, topic=following.title)
        return GoalOut(
            id=g.id, title=g.title, period=g.period, metric=g.metric, target=g.target, collection_id=g.collection_id, collection_title=course, topic_scope=g.topic_scope, topic_ids=chosen,
            target_date=g.target_date, activity=g.activity, status=g.status, start_day=g.start_day, finished_day=g.finished_day, value=value, remaining=remaining,
            history=history[-SHOWN[g.period or "day"]:], periods_reached=sum(p.reached for p in history), periods_finished=len(history),
            topics_total=len(wanted), topics_completed=len(wanted) - len(left), topics_left=[GoalTopicOut(id=t.id, title=t.title) for t in left[:20]],
            topics_missing=len(set(chosen) - {t.id for t in wanted}) if g.topic_scope == "chosen" else 0, days_left=days_left, topics_per_week=per_week,
            message=_message(g, value, remaining, history, suggested, len(wanted), left, days_left, per_week), suggested_target=suggested, next_step=step,
        )


def _message(g: LearningGoal, value, remaining, history, suggested, total: int, left: list, days_left: int | None, per_week: int | None) -> str:
    """Friendly and honest: what is left, never a reproach."""
    if g.status == "finished":
        return "This goal is finished. Well done for working on it."
    if g.topic_scope != "none" and total and not left:
        return "All topics of this goal are completed. You can finish the goal, or keep it for the target."
    out = []
    if value is not None:
        period = "today" if g.period == "day" else "this week"
        if remaining == 0:
            out.append(f"You reached your target for {period}.")
        elif value:
            out.append(f"{_counted(remaining, g.metric)} to go {period}.")
        elif history and not history[-1].reached:
            out.append(f"{'A new day' if g.period == 'day' else 'A new week'}, a fresh start: even a small step counts.")
        else:
            out.append(f"Your target for {period} is {_counted(g.target, g.metric)}.")
        if suggested:
            out.append(f"The target was hard to reach lately. {_counted(suggested, g.metric)} may fit better right now, and you can raise it later.")
    if g.topic_scope != "none":
        if not total:
            out.append("The topics of this goal are no longer in your plan. Choose new ones.")
        elif days_left is not None and days_left < 0:
            out.append(f"The date has passed, and {len(left)} of {total} topics are left. Choose a new date that suits you; what you learned stays.")
        elif per_week is not None:
            when = "today is the last day" if days_left == 0 else "1 day left" if days_left == 1 else f"{days_left} days left"
            out.append(f"{_counted(len(left), 'topics')} and {when}." + (f" About {per_week} per week gets you there." if days_left and days_left > 7 else ""))
            if per_week > 7 and days_left and days_left > 7:
                out.append("That is a lot. A later date may be more realistic.")
        else:
            out.append(f"{_counted(len(left), 'topics')} left to complete.")
    return " ".join(out)
