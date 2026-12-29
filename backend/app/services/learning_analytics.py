"""Learning analytics: activity, levels, trends, gaps and recommendations, all counted by plain code from saved results.

The AI is used in one place only: the summary the learner asks for, which is saved and shown until they ask again.
"""

import json
from collections import defaultdict
from dataclasses import dataclass
from datetime import date, timedelta

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ConflictError, NotFoundError
from app.core.local_time import local_day, today
from app.core.single_flight import one_at_a_time
from app.core.time import utcnow
from app.learning.mastery import LEVELS, TREND_DAYS, TREND_RESULTS, Understanding, before_last_day, countable, is_trend, understanding
from app.learning.progress_prompt import MAX_TOPICS, NEEDED_RESULTS, PROGRESS_SCHEMA, PROGRESS_SYSTEM
from app.learning.schedule import GOOD, WEAK
from app.models import LearningActivity, LearningCollection, LearningJournalEntry, LearningMasteryHistory, LearningQuestion, LearningTeachback, LearningTopic
from app.repositories.users import UserRepository
from app.schemas.journal import NamedOut
from app.schemas.learning_analytics import (
    ActivityTotalsOut,
    AnalyticsOut,
    ChangeOut,
    GapOut,
    LevelChangeOut,
    PeriodOut,
    ProgressSummaryOut,
    RecommendationOut,
    RepeatedMistakeOut,
    TopicProfileOut,
    TrendOut,
    TrendPointOut,
)
from app.services.learning_ai import LearningAI
from app.services.learning_course import current_topic
from app.services.learning_progress import ACTIVE_SECONDS, Days, Evidence, collection_titles, load_days, load_evidence, minutes

LONG_AGO = 30  # days without studying or revising a completed topic
OVERDUE = 7  # days after the planned revision
CHANGE = 10  # percentage points; less is not called a change
POINTS = 60  # newest ones in a chart
QUIZ_ANSWERS = 3  # questions before a quiz average says something


@dataclass
class Topic:
    """A topic with everything known about it."""

    row: LearningTopic
    evidence: Evidence
    now: Understanding
    quiz: list[int]  # the last answer to each question
    quizzes: list[tuple[date, int]]  # average per quiz, only answers that count
    explained: list[tuple[date, int, str]]  # explanations that count, with what they were compared to
    wrong_again: dict[int, int]  # question still answered wrongly -> on how many days
    closed: list[date]  # when a wrong question was answered correctly
    open: int

    @property
    def quiz_average(self) -> int | None:
        return round(sum(self.quiz) / len(self.quiz)) if self.quiz else None


def _topic(row: LearningTopic, evidence: Evidence) -> Topic:
    ordered = evidence.ordered
    counted = countable(ordered)
    explanations = {r.item for r in counted if r.kind == "explanation"}
    by_question: dict[int, dict[date, int]] = defaultdict(dict)
    rounds: dict[str, list] = defaultdict(list)
    for a in evidence.answers:
        if a.day not in by_question[a.question_id]:
            by_question[a.question_id][a.day] = a.score
            rounds[a.round].append(a)
    wrong_again, closed, still_open = {}, [], 0
    for question, days in by_question.items():
        wrong = [d for d, score in days.items() if score < WEAK]
        if not wrong:
            continue
        if later := [d for d in days if d > wrong[-1]]:
            closed.append(later[0])
        else:
            still_open += 1
            if len(wrong) > 1:
                wrong_again[question] = len(wrong)
    return Topic(
        row=row, evidence=evidence, now=understanding(row.status != "not_started", ordered), quiz=[list(d.values())[-1] for d in by_question.values()],
        quizzes=[(r[0].day, round(sum(a.score for a in r) / len(r))) for r in rounds.values()],
        explained=[(e.day, e.overall, e.reference) for e in evidence.explanations if e.id in explanations], wrong_again=wrong_again, closed=closed, open=still_open,
    )


class LearningAnalytics:
    def __init__(self, db: AsyncSession, ai: LearningAI, offset: int):
        self.db = db
        self.ai = ai
        self.offset = offset
        self.today = today(offset)

    def _day(self, moment) -> date | None:
        return local_day(moment, self.offset) if moment else None

    async def _topics(self, user_id: int, collection_id: int | None) -> list[Topic]:
        t = LearningTopic
        only = [t.collection_id == collection_id] if collection_id is not None else []
        rows = (await self.db.execute(select(t).where(t.user_id == user_id, *only).order_by(t.collection_id, t.position, t.id))).scalars().all()
        evidence = await load_evidence(self.db, user_id, self.offset, collection_id=collection_id)
        return [_topic(r, evidence.get(r.id) or Evidence()) for r in rows]

    async def analytics(self, user_id: int, *, start: date | None, end: date | None, collection_id: int | None) -> AnalyticsOut:
        titles = await collection_titles(self.db, user_id)
        if collection_id is not None and collection_id not in titles:
            raise NotFoundError("Collection not found.")
        days = await load_days(self.db, user_id, self.offset, collection_id)
        topics = await self._topics(user_id, collection_id)
        first_day = min([*days.active, *days.seconds], default=None)
        end = min(end or self.today, self.today)
        start = min(start or first_day or end, end)
        counted = max(start, first_day or end)  # nothing to count before the first record
        profiles = await self._profiles(user_id, topics, titles)
        by_id = {t.row.id: t for t in topics}
        explained = await self._last_explanations(user_id, topics)
        repeated = await self._repeated(user_id, topics, explained)
        gaps = [g for t in topics if (g := self._gap(t, by_id, explained.get(t.row.id, []))) is not None]
        # The most reasons first, then the lowest score
        gaps.sort(key=lambda g: (-len(g[1].reasons), g[0].now.average if g[0].now.average is not None else 101))
        within = lambda d: start <= d <= end  # noqa: E731
        return AnalyticsOut(
            today=self.today, start=start, end=end, first_day=first_day, measured_since=min(days.seconds, default=None),
            collections=[NamedOut(id=i, title=t) for i, t in titles.items()], totals=_totals(days, counted, end),
            weeks=_periods(days, counted, end, lambda d: d - timedelta(days=d.weekday())) if first_day else [],
            months=_periods(days, counted, end, lambda d: d.replace(day=1)) if first_day else [],
            trend_results=TREND_RESULTS, trend_days=TREND_DAYS,
            quiz_trend=_trend([(d, s, t.row.title) for t in topics for d, s in t.quizzes if within(d)]),
            explanation_trend=_trend([(d, s, t.row.title) for t in topics for d, s, _ in t.explained if within(d)]),
            changes=_changes(topics, within), level_changes=await self._level_changes(user_id, by_id, start, end),
            gaps_closed=sum(within(d) for t in topics for d in t.closed), gaps_open=sum(t.open for t in topics),
            levels={level: sum(t.now.level == level for t in topics) for level in LEVELS}, topics=profiles, repeated_mistakes=repeated,
            gaps=[g for _, g in gaps[:10]], recommendations=self._recommendations(topics, by_id, titles, [g for _, g in gaps]),
        )

    async def _profiles(self, user_id: int, topics: list[Topic], titles: dict[int, str]) -> list[TopicProfileOut]:
        x, e = LearningActivity, LearningJournalEntry
        studied = select(x.topic_id, func.sum(x.seconds), func.count().filter(x.seconds >= ACTIVE_SECONDS), func.max(x.day)).where(
            x.user_id == user_id, x.kind == "study", x.topic_id.is_not(None)
        )
        time = {t: (seconds, sessions, day) for t, seconds, sessions, day in (await self.db.execute(studied.group_by(x.topic_id))).all()}
        rated = select(e.topic_id, e.understanding).where(e.user_id == user_id, e.topic_id.is_not(None), e.understanding.is_not(None), e.draft.is_(False))
        ratings = dict((await self.db.execute(rated.order_by(e.day, e.id))).all())
        out = []
        for t in topics:
            r = t.row
            seconds, sessions, last = time.get(r.id, (0, 0, None))
            results = t.evidence.ordered
            before = understanding(True, before_last_day(results))
            seen = [d for d in (last, self._day(r.last_studied_at), *(x.day for x in results)) if d]
            scores = [score for _, score, _ in t.explained]
            out.append(
                TopicProfileOut(
                    topic_id=r.id, collection_id=r.collection_id, collection_title=titles[r.collection_id], title=r.title, level=t.now.level, score=t.now.average, results=t.now.results,
                    previous_score=before.average, minutes=round(seconds / 60, 1), sessions=sessions, quizzes=len({a.round for a in t.evidence.answers}), quiz_average=t.quiz_average,
                    tasks_reviewed=len({x.item for x in results if x.kind == "task"}), explanations=len(t.evidence.explanations), latest_explanation=scores[-1] if scores else None,
                    previous_explanation=scores[-2] if len(scores) > 1 else None, last_studied=max(seen, default=None), last_revised=self._day(r.reviewed_at),
                    own_rating=ratings.get(r.id), felt=r.felt,
                )
            )
        return out

    async def _last_explanations(self, user_id: int, topics: list[Topic]) -> dict[int, list[tuple[list[dict], int, list[str]]]]:
        """(key points, completeness, corrected misconceptions) of the last three explanations of each topic, oldest first."""
        wanted = {e.id: t.row.id for t in topics for e in t.evidence.explanations[-3:]}
        x = LearningTeachback
        out: dict[int, list] = defaultdict(list)
        if wanted:
            rows = select(x.id, x.result_json, x.scores_json).where(x.user_id == user_id, x.id.in_(wanted)).order_by(x.id)
            for id_, result, scores in (await self.db.execute(rows)).all():
                found = json.loads(result)
                out[wanted[id_]].append((found.get("points", []), json.loads(scores).get("completeness", 100), [m["correct"] for m in found.get("misconceptions", []) if m.get("correct")]))
        return out

    async def _repeated(self, user_id: int, topics: list[Topic], explained: dict) -> list[RepeatedMistakeOut]:
        """Questions answered wrongly on several days, and key points missing or wrong in several explanations."""
        q = LearningQuestion
        common = lambda t: dict(topic_id=t.row.id, collection_id=t.row.collection_id, topic=t.row.title)  # noqa: E731
        times = sorted(((n, i, t) for t in topics for i, n in t.wrong_again.items()), key=lambda x: (-x[0], -x[1]))[:10]
        texts = dict((await self.db.execute(select(q.id, q.question).where(q.user_id == user_id, q.id.in_([i for _, i, _ in times])))).all()) if times else {}
        out = [RepeatedMistakeOut(**common(t), text=texts[i][:300], kind="quiz", times=n) for n, i, t in times]
        for t in topics:
            attempts = explained.get(t.row.id, [])
            if len(attempts) < 2:
                continue
            for point in attempts[-1][0]:
                n = sum(any(p["text"] == point["text"] and p["result"] in ("missing", "wrong") for p in points) for points, *_ in attempts)
                if point["result"] in ("missing", "wrong") and n > 1:
                    out.append(RepeatedMistakeOut(**common(t), text=point["text"][:300], kind="explanation", times=n))
        return sorted(out, key=lambda m: -m.times)[:10]

    async def _level_changes(self, user_id: int, by_id: dict[int, Topic], start: date, end: date) -> list[LevelChangeOut]:
        h = LearningMasteryHistory
        rows = (await self.db.execute(select(h.topic_id, h.day, h.level).where(h.user_id == user_id).order_by(h.id))).all()
        last: dict[int, str] = {}
        out = []
        for topic_id, day, level in rows:
            if topic_id in by_id and topic_id in last and start <= day <= end:
                out.append(LevelChangeOut(day=day, topic_id=topic_id, topic=by_id[topic_id].row.title, before=last[topic_id], after=level))
            last[topic_id] = level
        return out[::-1][:20]

    # ---- what needs attention --------------------------------------------
    def _weak_prerequisite(self, t: Topic, by_id: dict[int, Topic]) -> Topic | None:
        needed = [by_id[i] for i in json.loads(t.row.prerequisites_json) if i in by_id]
        return next((p for p in needed if p.now.level in ("not_started", "needs_practice")), None)

    def _overdue(self, t: Topic) -> int | None:
        """Days since the planned revision."""
        due = self._day(t.row.review_due_at)
        return (self.today - due).days if due and due <= self.today else None

    def _gap(self, t: Topic, by_id: dict[int, Topic], explained: list[tuple[list[dict], int, list[str]]]) -> tuple[Topic, GapOut] | None:
        if t.now.level == "not_started":
            return None
        r, reasons, action, advice, target = t.row, [], None, "", t

        def suggest(name: str, text: str, to: Topic | None = None) -> None:
            nonlocal action, advice, target
            if action is None:
                action, advice, target = name, text, to or t

        struggling = t.now.level == "needs_practice" or bool(t.wrong_again)
        if (struggling or t.row.status == "in_progress") and (p := self._weak_prerequisite(t, by_id)) is not None:
            reasons.append(f"It builds on “{p.row.title}”, which {'you haven’t studied yet' if p.now.level == 'not_started' else 'needs practice'}.")
            suggest("study", f"Study “{p.row.title}” first. It makes this topic easier.", p)
        if len(t.quiz) >= QUIZ_ANSWERS and t.quiz_average < WEAK:
            reasons.append(f"Your last answers to {len(t.quiz)} questions average {t.quiz_average}%.")
            suggest("study", "Go through the lesson again, then take a new quiz.")
        if t.wrong_again:
            n = len(t.wrong_again)
            reasons.append(f"{n} {'question was' if n == 1 else 'questions were'} answered wrongly on more than one day.")
            suggest("practise", "Take a quiz. Questions you got wrong come first.")
        if explained:
            points, completeness, corrected = explained[-1]
            if wrong := corrected or [p["text"] for p in points if p["result"] == "wrong"]:
                reasons.append(f"Something in your last explanation was not right. Correct is: “{wrong[0][:200]}”")
                suggest("study", "Read this part of the lesson again, then explain the topic once more.")
            if completeness < WEAK:
                reasons.append(f"Your last explanation covered {completeness}% of the key points.")
                suggest("explain", "Explain it again. The feedback on your last explanation shows what was missing.")
        overdue, last = self._overdue(t), self._day(r.reviewed_at or r.completed_at or r.last_studied_at)
        if overdue is not None and overdue >= OVERDUE:
            reasons.append(f"The planned revision was {overdue} days ago.")
            suggest("revise", "Read the short revision notes or take a quiz.")
        elif overdue is None and r.review_due_at is None and last and (self.today - last).days >= LONG_AGO:
            reasons.append(f"You last studied it {(self.today - last).days} days ago.")
            suggest("revise", "Read the short revision notes or take a quiz.")
        if action is None:
            return None
        return t, GapOut(action=action, collection_id=target.row.collection_id, topic_id=target.row.id, topic=target.row.title, about_id=r.id, about=r.title, reasons=reasons, advice=advice)

    def _recommendations(self, topics: list[Topic], by_id: dict[int, Topic], titles: dict[int, str], gaps: list[GapOut]) -> list[RecommendationOut]:
        """At most one of each kind, each with the reason from the data."""
        out: list[RecommendationOut] = []
        used: set[int] = set()

        def add(kind: str, action: str, t: Topic | None, reason: str) -> None:
            if t is not None and t.row.id not in used:
                used.add(t.row.id)
                out.append(RecommendationOut(kind=kind, action=action, collection_id=t.row.collection_id, topic_id=t.row.id, topic=t.row.title, reason=reason))

        if (g := next((g for g in gaps if g.about_id != g.topic_id), None)) is not None:
            add("prerequisite", "study", by_id[g.topic_id], f"“{g.about}” builds on it.")
        weak = [t for t in topics if t.now.level == "needs_practice" or t.wrong_again]
        if weak:
            t = min(weak, key=lambda t: t.now.average)
            n = len(t.wrong_again)
            add("practise", "practise", t, f"Your results so far average {t.now.average}%." if t.now.level == "needs_practice" else f"{n} {'question keeps' if n == 1 else 'questions keep'} going wrong.")
        if due := [(days, t) for t in topics if (days := self._overdue(t)) is not None and t.row.id not in used]:
            days, t = max(due, key=lambda x: x[0])
            add("revise", "revise", t, "Its revision is planned for today." if days == 0 else f"Its revision was planned {days} {'day' if days == 1 else 'days'} ago.")
        ready = [t for t in topics if len(t.quiz) >= QUIZ_ANSWERS and t.quiz_average >= WEAK and not t.evidence.explanations and t.row.id not in used]
        if ready:
            t = max(ready, key=lambda t: t.quiz_average)
            add("explain", "explain", t, f"You answered its questions well ({t.quiz_average}%), but haven’t explained it in your own words yet.")
        theory = [t for t in topics if (t.now.average or 0) >= GOOD and t.now.level != "learning" and not any(r.kind == "task" for _, r in t.evidence.results) and t.row.id not in used]
        if theory:
            t = max(theory, key=lambda t: t.now.average)
            add("task", "task", t, f"Your results are good ({t.now.average}%), but you haven’t had a hands-on task checked yet.")
        # The course studied last, and where to go on in it
        studied = [t for t in topics if t.row.last_studied_at is not None]
        course = max(studied, key=lambda t: t.row.last_studied_at.replace(tzinfo=None)).row.collection_id if studied else next((t.row.collection_id for t in topics), None)
        following = current_topic([t.row for t in topics if t.row.collection_id == course])
        if following is not None:
            text = f"You have started it in “{titles[course]}”." if following.status == "in_progress" else f"It is the next topic in “{titles[course]}”."
            add("next", "study", by_id[following.id], text)
        return out

    # ---- AI summary --------------------------------------------------------
    async def _allowed(self, user_id: int, provider: str) -> set[int]:
        c = LearningCollection
        return set((await self.db.execute(select(c.id).where(c.user_id == user_id, c.consent_provider == provider))).scalars())

    async def summary(self, user_id: int) -> ProgressSummaryOut:
        """The saved summary and whether a new one makes sense. No AI."""
        access = await self.ai.access_without_material(user_id)
        allowed = await self._allowed(user_id, access.info.id)
        results = sum(len(t.evidence.results) for t in await self._topics(user_id, None) if t.row.collection_id in allowed)
        return await self._summary_out(user_id, access.info, results)

    async def _summary_out(self, user_id: int, info, results: int) -> ProgressSummaryOut:
        settings = await UserRepository(self.db).get_settings(user_id)
        await self.db.refresh(settings)
        saved = json.loads(settings.learning_summary_json) if settings.learning_summary_json else {}
        # After deleting a course there are fewer results. That is also a reason for a new summary.
        new = abs(results - saved.get("results", 0))
        ready = (await self.ai.providers.status(user_id, info.id)).status == "valid"
        message = None
        if not ready:
            message = f"Add a working {info.name} API key in Settings to use this."
        elif new < NEEDED_RESULTS:
            message = f"A summary makes sense after {NEEDED_RESULTS} {'new ' if saved else ''}checked results. You have {new}."
        return ProgressSummaryOut(
            available=message is None, message=message, results=results, new_results=new, needed_results=NEEDED_RESULTS, created_at=saved.get("created_at"),
            based_on_results=saved.get("results"), overview=saved.get("overview"), **{k: saved.get(k, []) for k in ("going_well", "needs_attention", "next_steps")},
        )

    async def write_summary(self, user_id: int) -> ProgressSummaryOut:
        """One AI call from counted results. Refused while there is nothing new to say."""
        lock = one_at_a_time("progress", user_id)
        waited = lock.locked()
        async with lock:
            await self.db.commit()  # see what a request before this one saved
            access = await self.ai.access_without_material(user_id)
            allowed = await self._allowed(user_id, access.info.id)
            topics = [t for t in await self._topics(user_id, None) if t.row.collection_id in allowed]
            results = sum(len(t.evidence.results) for t in topics)
            before = await self._summary_out(user_id, access.info, results)
            if waited and before.created_at is not None and before.new_results == 0:
                return before  # a double click
            if not before.available:
                raise ConflictError(before.message, code="nothing_new")
            a = await self.analytics(user_id, start=self.today - timedelta(days=89), end=None, collection_id=None)
            result, _ = await self.ai.json(
                access, "progress", system=PROGRESS_SYSTEM, user=progress_data(a, allowed), schema_name="progress_summary", schema=PROGRESS_SCHEMA, max_output_tokens=1000,
                context="summarising your progress", effort="none",
            )
            text = lambda v: " ".join(str(v or "").split())[:600]  # noqa: E731
            saved = {"overview": text(result.data.get("overview"))}
            saved |= {k: [x for x in map(text, result.data.get(k) or []) if x][:3] for k in ("going_well", "needs_attention", "next_steps")}
            if saved["overview"]:
                settings = await UserRepository(self.db).get_settings(user_id)
                settings.learning_summary_json = json.dumps(saved | {"results": results, "created_at": utcnow().isoformat()})
            await self.db.commit()  # also keeps the usage record
            if not saved["overview"]:
                raise ConflictError("The AI returned an empty summary. Please try again.", code="empty_summary")
            return await self._summary_out(user_id, access.info, results)

    async def delete_summary(self, user_id: int) -> None:
        settings = await UserRepository(self.db).get_settings(user_id)
        if settings is not None:
            settings.learning_summary_json = None
            await self.db.commit()


def progress_data(a: AnalyticsOut, allowed: set[int]) -> str:
    """Numbers and topic names only, from courses this provider may see."""
    t = a.totals
    known = [x for x in a.topics if x.collection_id in allowed and x.level != "not_started"]
    known.sort(key=lambda x: str(x.last_studied or ""), reverse=True)
    lines = [
        f"Last {(a.end - a.start).days + 1} days: active on {t.active_days} days, {t.topics} topics completed, {t.quizzes} quizzes, {t.explanations} explanations, {t.tasks} hands-on tasks."
        + (f" Measured study time: {t.minutes:g} minutes." if t.minutes else ""),
        "Topics, last studied first:",
    ]
    for x in known[:MAX_TOPICS]:
        parts = [f"level {x.level.replace('_', ' ')}"]
        if x.score is not None:
            parts.append(f"score {x.score}% from {x.results} results" + (f", before {x.previous_score}%" if x.previous_score is not None else ""))
        if x.quiz_average is not None:
            parts.append(f"quiz {x.quiz_average}%")
        if x.latest_explanation is not None:
            parts.append(f"last explanation {x.latest_explanation}%" + (f", the one before {x.previous_explanation}%" if x.previous_explanation is not None else ""))
        lines.append(f"- {x.title[:80]}: {'; '.join(parts)}")
    if len(known) > MAX_TOPICS:
        lines.append(f"({len(known) - MAX_TOPICS} more topics)")
    titles = {x.title for x in known}
    if gaps := [g for g in a.gaps if g.about in titles and g.collection_id in allowed][:5]:
        lines.append("Needs attention:\n" + "\n".join(f"- {g.about[:80]}: {g.advice[:200]}" for g in gaps))
    return "\n".join(lines)


def _span(start: date, end: date):
    return (start + timedelta(days=n) for n in range((end - start).days + 1))


def _counts(d: Days, days: list[date]) -> dict:
    return {
        "minutes": minutes(d.seconds, days), "sessions": sum(d.sessions[x] for x in days), "active_days": len(d.active & set(days)),
        **{k: sum(getattr(d, k)[x] for x in days) for k in ("topics", "quizzes", "tasks", "explanations", "revisions")},
    }


def _totals(d: Days, start: date, end: date) -> ActivityTotalsOut:
    days = list(_span(start, end))
    return ActivityTotalsOut(**_counts(d, days), unmeasured_days=sum(x in d.active and not d.seconds.get(x) for x in days))


def _periods(d: Days, start: date, end: date, first_of) -> list[PeriodOut]:
    groups: dict[date, list[date]] = defaultdict(list)
    for x in _span(start, end):
        groups[first_of(x)].append(x)
    return [PeriodOut(start=first, **_counts(d, days)) for first, days in groups.items()]


def _trend(points: list[tuple[date, int, str]]) -> TrendOut:
    points.sort(key=lambda p: p[0])
    days = [d for d, *_ in points]
    enough = is_trend(days)
    return TrendOut(results=len(points), days=len(set(days)), enough=enough, points=[TrendPointOut(day=d, score=s, topic=t) for d, s, t in points[-POINTS:]] if enough else [])


def _changes(topics: list[Topic], within) -> list[ChangeOut]:
    """Topics whose last results of the same kind went clearly up or down. The same rule as for trends."""
    out = []
    for t in topics:
        # Explanations are only compared when they were judged by the same key points.
        same = [(d, s) for d, s, ref in t.explained if ref == t.explained[-1][2]] if t.explained else []
        for kind, results in (("quiz", t.quizzes), ("explanation", same)):
            last = sorted((x for x in results if within(x[0])), key=lambda x: x[0])[-TREND_RESULTS:]
            if is_trend([d for d, _ in last]) and abs(last[-1][1] - last[0][1]) >= CHANGE:
                out.append(ChangeOut(topic_id=t.row.id, collection_id=t.row.collection_id, topic=t.row.title, kind=kind, count=len(last), first=last[0][1], last=last[-1][1]))
    return sorted(out, key=lambda c: c.first - c.last)[:10]
