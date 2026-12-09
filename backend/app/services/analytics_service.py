"""Phase 3: progress analytics, recurring mistakes and practice recommendations.

Everything here is computed from saved data. Nothing is estimated or invented: when there
isn't enough data for a figure, it is returned as null / "not_enough_data".
"""

import json
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.analysis.prompts import CATEGORY_LABELS
from app.core.time import utcnow
from app.models import (
    ConversationMessage,
    PracticeAttempt,
    PracticeSession,
    SentenceCorrection,
    SessionReport,
    VocabularySuggestion,
)
from app.prompts.catalog import TOPICS_BY_KEY
from app.schemas.analytics import (
    AnalyticsOut,
    ImprovementOut,
    MistakeTotalsOut,
    RecommendationOut,
    RecurringMistakeOut,
    ScorePointOut,
    StreakOut,
    WeekOut,
)

RECENT_REPORTS = 3


def _aware(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


class AnalyticsService:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def build(self, user_id: int, *, weeks: int = 12, tz_offset_minutes: int = 0) -> AnalyticsOut:
        # JS getTimezoneOffset(): minutes to add to local time to get UTC (IST = -330).
        tz = timezone(timedelta(minutes=-tz_offset_minutes))
        now_local = utcnow().astimezone(tz)
        today = now_local.date()

        sessions = list(
            (
                await self.db.execute(
                    select(PracticeSession).where(PracticeSession.user_id == user_id).order_by(PracticeSession.started_at)
                )
            ).scalars()
        )
        spoke = set(
            (
                await self.db.execute(
                    select(ConversationMessage.session_id)
                    .join(PracticeSession, PracticeSession.id == ConversationMessage.session_id)
                    .where(PracticeSession.user_id == user_id, ConversationMessage.role == "user")
                    .distinct()
                )
            ).scalars()
        )
        reports = list(
            (
                await self.db.execute(
                    select(SessionReport, PracticeSession)
                    .join(PracticeSession, PracticeSession.id == SessionReport.session_id)
                    .where(SessionReport.user_id == user_id, SessionReport.status == "completed")
                    .order_by(PracticeSession.started_at)
                )
            ).all()
        )
        corrections = list(
            (await self.db.execute(select(SentenceCorrection).where(SentenceCorrection.user_id == user_id))).scalars()
        )
        attempts = list(
            (
                await self.db.execute(
                    select(PracticeAttempt.created_at, PracticeAttempt.is_correct)
                    .join(SentenceCorrection, SentenceCorrection.id == PracticeAttempt.correction_id)
                    .where(SentenceCorrection.user_id == user_id)
                )
            ).all()
        )
        vocab_counts = dict(
            (
                await self.db.execute(
                    select(VocabularySuggestion.status, func.count())
                    .where(VocabularySuggestion.user_id == user_id)
                    .group_by(VocabularySuggestion.status)
                )
            ).all()
        )

        local_day = lambda dt: _aware(dt).astimezone(tz).date()  # noqa: E731

        # ---- streak: a day counts if you spoke in a session or practised a sentence.
        days = {local_day(s.started_at) for s in sessions if s.id in spoke} | {local_day(a.created_at) for a in attempts}
        streak = _streak(days, today)

        # ---- weekly (Monday-based, local time)
        this_monday = today - timedelta(days=today.weekday())
        week_starts = [this_monday - timedelta(weeks=i) for i in range(weeks - 1, -1, -1)]
        wk = {w: {"sessions": 0, "seconds": 0, "practised": 0, "scores": defaultdict(list)} for w in week_starts}
        monday = lambda d: d - timedelta(days=d.weekday())  # noqa: E731
        for s in sessions:
            w = monday(local_day(s.started_at))
            if w in wk and s.id in spoke:
                wk[w]["sessions"] += 1
                wk[w]["seconds"] += s.duration_seconds or 0
        for a in attempts:
            w = monday(local_day(a.created_at))
            if w in wk:
                wk[w]["practised"] += 1
        for r, s in reports:
            w = monday(local_day(s.started_at))
            if w in wk:
                for key in ("grammar", "vocabulary", "fluency"):
                    v = getattr(r, f"{key}_score")
                    if v is not None:
                        wk[w]["scores"][key].append(v)
        avg = lambda xs: round(sum(xs) / len(xs)) if xs else None  # noqa: E731
        weekly = [
            WeekOut(
                week_start=w.isoformat(),
                sessions=d["sessions"],
                minutes=round(d["seconds"] / 60, 1),
                sentences_practised=d["practised"],
                grammar=avg(d["scores"]["grammar"]),
                vocabulary=avg(d["scores"]["vocabulary"]),
                fluency=avg(d["scores"]["fluency"]),
            )
            for w, d in wk.items()
        ]

        # ---- score history (chronological, last 30 reports)
        score_history = [
            ScorePointOut(
                session_id=s.id,
                date=s.started_at,
                topic_title=TOPICS_BY_KEY[s.topic_key].title if s.topic_key in TOPICS_BY_KEY else s.topic_key,
                overall=r.overall_score,
                grammar=r.grammar_score,
                vocabulary=r.vocabulary_score,
                fluency=r.fluency_score,
            )
            for r, s in reports[-30:]
        ]

        # ---- mistakes by category, and which ones recur across sessions
        report_order = [r.id for r, _ in reports]
        recent_ids = set(report_order[-RECENT_REPORTS:])
        earlier_ids = set(report_order[:-RECENT_REPORTS])
        by_cat: dict[str, list[SentenceCorrection]] = defaultdict(list)
        for c in corrections:
            by_cat[c.category].append(c)
        cat_rows = []
        for cat, items in by_cat.items():
            recent = sum(1 for c in items if c.report_id in recent_ids)
            earlier = sum(1 for c in items if c.report_id in earlier_ids)
            recent_rate = round(recent / len(recent_ids), 2) if recent_ids else None
            earlier_rate = round(earlier / len(earlier_ids), 2) if earlier_ids else None
            if recent_rate is None or earlier_rate is None:
                trend = "not_enough_data"
            elif recent_rate < earlier_rate * 0.75:
                trend = "improving"
            elif recent_rate > earlier_rate * 1.25 + 0.01:
                trend = "worse"
            else:
                trend = "steady"
            example = max(items, key=lambda c: (c.severity == "important", c.id))
            cat_rows.append(
                RecurringMistakeOut(
                    category=cat,
                    label=CATEGORY_LABELS.get(cat, cat),
                    total=len(items),
                    sessions=len({c.session_id for c in items}),
                    to_practice=sum(1 for c in items if c.status == "to_practice"),
                    learned=sum(1 for c in items if c.status == "learned"),
                    recent_per_session=recent_rate,
                    earlier_per_session=earlier_rate,
                    trend=trend,
                    example_original=example.original,
                    example_corrected=example.corrected,
                )
            )
        cat_rows.sort(key=lambda r: (-r.total, -r.sessions, r.label))
        recurring = [r for r in cat_rows if r.sessions >= 2]

        mistakes = MistakeTotalsOut(
            total=len(corrections),
            to_practice=sum(1 for c in corrections if c.status == "to_practice"),
            learned=sum(1 for c in corrections if c.status == "learned"),
            practised=sum(1 for c in corrections if c.attempts > 0),
            attempts=len(attempts),
            correct_attempts=sum(1 for a in attempts if a.is_correct),
        )

        improvement = _improvement([r for r, _ in reports])
        vocab_total = int(sum(vocab_counts.values()))
        vocab_learned = int(vocab_counts.get("learned", 0))
        latest_next_topic = None
        if reports:
            try:
                latest_next_topic = (json.loads(reports[-1][0].content_json or "{}") or {}).get("next_topic")
            except ValueError:
                latest_next_topic = None

        recs = _recommendations(
            has_sessions=bool(spoke),
            analysed=len(reports),
            unanalysed=sum(1 for s in sessions if s.id in spoke and s.status != "active") - len(reports),
            mistakes=mistakes,
            recurring=recurring,
            vocab_new=vocab_total - vocab_learned,
            streak=streak,
            next_topic=latest_next_topic,
        )

        return AnalyticsOut(
            total_sessions=sum(1 for s in sessions if s.id in spoke),
            total_minutes=round(sum((s.duration_seconds or 0) for s in sessions if s.id in spoke) / 60, 1),
            analysed_sessions=len(reports),
            streak=streak,
            weekly=weekly,
            score_history=score_history,
            recurring_mistakes=recurring[:8],
            top_mistakes=cat_rows[:5],
            mistakes=mistakes,
            vocabulary_total=vocab_total,
            vocabulary_learned=vocab_learned,
            improvement=improvement,
            recommendations=recs,
        )


def _streak(days: set[date], today: date) -> StreakOut:
    # The current streak survives until the end of today even if you haven't practised yet today.
    current = 0
    d = today if today in days else today - timedelta(days=1)
    while d in days:
        current += 1
        d -= timedelta(days=1)
    longest = run = 0
    prev = None
    for d in sorted(days):
        run = run + 1 if prev is not None and d - prev == timedelta(days=1) else 1
        longest = max(longest, run)
        prev = d
    return StreakOut(
        current_days=current,
        longest_days=longest,
        practiced_today=today in days,
        active_days_last_30=sum(1 for d in days if today - timedelta(days=29) <= d <= today),
    )


def _improvement(reports: list[SessionReport]) -> list[ImprovementOut]:
    """Average of your first 3 analysed sessions vs your latest 3 (needs at least 4 reports)."""
    if len(reports) < RECENT_REPORTS + 1:
        return []
    n = min(RECENT_REPORTS, len(reports) // 2)
    out = []
    for metric, label in (("overall", "Overall"), ("grammar", "Grammar"), ("vocabulary", "Vocabulary"), ("fluency", "Fluency")):
        first = [getattr(r, f"{metric}_score") for r in reports[:n] if getattr(r, f"{metric}_score") is not None]
        last = [getattr(r, f"{metric}_score") for r in reports[-n:] if getattr(r, f"{metric}_score") is not None]
        if first and last:
            e, rc = round(sum(first) / len(first)), round(sum(last) / len(last))
            out.append(ImprovementOut(metric=metric, label=label, earlier=e, recent=rc, change=rc - e, reports_compared=n))
    return out


def _recommendations(*, has_sessions, analysed, unanalysed, mistakes, recurring, vocab_new, streak, next_topic) -> list[RecommendationOut]:
    recs: list[RecommendationOut] = []
    if not has_sessions:
        return [
            RecommendationOut(
                kind="start",
                title="Have your first conversation",
                detail="Pick a topic and talk with your coach for 5–10 minutes. Your feedback and progress start from there.",
                action_label="Start practice",
                action_url="/practice",
            )
        ]
    focus = next((r for r in recurring if r.to_practice > 0), None)
    if focus:
        recs.append(
            RecommendationOut(
                kind="focus_category",
                title=f"Focus on {focus.label.lower()}",
                detail=f"This came up {focus.total} times across {focus.sessions} sessions. "
                f"For example, “{focus.example_original.rstrip('.!?')}” → “{focus.example_corrected.rstrip('.!?')}”.",
                action_label="Practise these",
                action_url=f"/mistakes?category={focus.category}",
            )
        )
    if mistakes.to_practice > 0:
        recs.append(
            RecommendationOut(
                kind="practice_mistakes",
                title=f"Practise {min(mistakes.to_practice, 5)} sentence{'s' if min(mistakes.to_practice, 5) != 1 else ''} today",
                detail=f"You have {mistakes.to_practice} corrected sentence{'s' if mistakes.to_practice != 1 else ''} waiting. "
                "Say each one aloud until it's marked correct.",
                action_label="Open Mistake Notebook",
                action_url="/mistakes",
            )
        )
    if next_topic and next_topic.get("topic_key"):
        recs.append(
            RecommendationOut(
                kind="next_topic",
                title=f"Next conversation: {next_topic.get('title') or next_topic['topic_key']}",
                detail=next_topic.get("reason") or "Recommended in your latest report.",
                action_label="Start this topic",
                action_url=f"/practice?topic={next_topic['topic_key']}",
            )
        )
    if vocab_new > 0:
        recs.append(
            RecommendationOut(
                kind="vocabulary",
                title=f"Review {vocab_new} new word{'s' if vocab_new != 1 else ''}",
                detail="Listen to each example and try to use the word in your next conversation.",
                action_label="Open Vocabulary",
                action_url="/vocabulary",
            )
        )
    if unanalysed > 0 and analysed == 0:
        recs.append(
            RecommendationOut(
                kind="analyse",
                title="Get feedback on your sessions",
                detail="None of your sessions has a feedback report yet. Open one in Practice History and analyse it.",
                action_label="Open history",
                action_url="/history",
            )
        )
    if not streak.practiced_today:
        recs.append(
            RecommendationOut(
                kind="streak",
                title="Keep your streak going" if streak.current_days else "Practise today",
                detail=(
                    f"You've practised {streak.current_days} day{'s' if streak.current_days != 1 else ''} in a row. A short session today keeps it going."
                    if streak.current_days
                    else "A 5-minute conversation is enough to start a streak."
                ),
                action_label="Start practice",
                action_url="/practice",
            )
        )
    return recs[:5]
