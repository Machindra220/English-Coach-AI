"""Learning analytics, the AI summary of progress, and goals."""

from datetime import date
from typing import Literal

from pydantic import Field, field_validator, model_validator

from app.schemas.common import ApiModel, UtcDatetime
from app.schemas.journal import NamedOut
from app.schemas.learning import Understanding

Action = Literal["study", "listen", "explain", "practise", "task", "revise"]


class PeriodOut(ApiModel):
    """A week or a month. The first and last one can be cut by the chosen dates."""

    start: date
    minutes: float
    sessions: int
    active_days: int
    topics: int
    quizzes: int
    tasks: int
    explanations: int
    revisions: int


class ActivityTotalsOut(ApiModel):
    minutes: float
    sessions: int
    active_days: int
    # Active days without measured time: something was done, but nobody knows for how long.
    unmeasured_days: int
    topics: int
    quizzes: int
    tasks: int
    explanations: int
    revisions: int


class TopicProfileOut(ApiModel):
    topic_id: int
    collection_id: int
    collection_title: str
    title: str
    level: Understanding
    score: int | None
    results: int
    # The score without the results of the last day with results
    previous_score: int | None
    minutes: float
    sessions: int
    quizzes: int
    quiz_average: int | None
    tasks_reviewed: int
    explanations: int
    latest_explanation: int | None
    previous_explanation: int | None
    last_studied: date | None
    last_revised: date | None
    # The learner's own rating from the journal (1 to 5) and from the lesson. Never part of the level.
    own_rating: int | None
    felt: Literal["easy", "ok", "hard"] | None


class TrendPointOut(ApiModel):
    day: date
    score: int
    topic: str


class TrendOut(ApiModel):
    """Points are only filled when there is enough for a direction."""

    results: int
    days: int
    enough: bool
    points: list[TrendPointOut]


class ChangeOut(ApiModel):
    """The first and the last of a topic's latest results of one kind."""

    topic_id: int
    collection_id: int
    topic: str
    kind: Literal["quiz", "explanation"]
    count: int
    first: int
    last: int


class LevelChangeOut(ApiModel):
    day: date
    topic_id: int
    topic: str
    before: Understanding
    after: Understanding


class RepeatedMistakeOut(ApiModel):
    topic_id: int
    collection_id: int
    topic: str
    text: str
    kind: Literal["quiz", "explanation"]
    times: int


class ActionOut(ApiModel):
    action: Action
    collection_id: int
    topic_id: int
    topic: str


class GapOut(ActionOut):
    """A topic that needs attention, why, and what to do about it."""

    about_id: int
    about: str  # the topic with the gap; the action can lead to another one, such as a prerequisite
    reasons: list[str]
    advice: str


class RecommendationOut(ActionOut):
    kind: Literal["next", "prerequisite", "revise", "explain", "practise", "task"]
    reason: str


class AnalyticsOut(ApiModel):
    today: date
    start: date
    end: date
    # The first day with any record. None: nothing recorded yet.
    first_day: date | None
    measured_since: date | None
    collections: list[NamedOut]
    totals: ActivityTotalsOut
    weeks: list[PeriodOut]
    months: list[PeriodOut]
    trend_results: int
    trend_days: int
    quiz_trend: TrendOut
    explanation_trend: TrendOut
    changes: list[ChangeOut]
    level_changes: list[LevelChangeOut]
    gaps_closed: int
    gaps_open: int
    # From here on: the situation now, independent of the chosen dates.
    levels: dict[Understanding, int]
    topics: list[TopicProfileOut]
    repeated_mistakes: list[RepeatedMistakeOut]
    gaps: list[GapOut]
    recommendations: list[RecommendationOut]


# ---- AI summary ------------------------------------------------------------
class ProgressSummaryOut(ApiModel):
    """The last summary. It is never written or renewed without a click."""

    available: bool
    message: str | None
    # Checked results now, and new ones since the last summary
    results: int
    new_results: int
    needed_results: int
    created_at: UtcDatetime | None
    based_on_results: int | None
    overview: str | None
    going_well: list[str]
    needs_attention: list[str]
    next_steps: list[str]


# ---- goals -----------------------------------------------------------------
Metric = Literal["minutes", "topics", "explanations", "quizzes", "revisions"]
Preferred = Literal["lesson", "listen", "explain", "quiz", "task", "revision"]
MAX_MINUTES = {"day": 960, "week": 6720}


class GoalIn(ApiModel):
    title: str = Field(min_length=1, max_length=200)
    period: Literal["day", "week"] | None = None
    metric: Metric | None = None
    target: int | None = Field(default=None, ge=1, le=6720)
    collection_id: int | None = Field(default=None, ge=1)
    topic_scope: Literal["none", "all", "chosen"] = "none"
    topic_ids: list[int] = Field(default_factory=list, max_length=200)
    target_date: date | None = None
    activity: Preferred | None = None

    @field_validator("title")
    @classmethod
    def _title(cls, v: str) -> str:
        v = " ".join(v.split())
        if not v:
            raise ValueError("Give the goal a name.")
        return v

    @model_validator(mode="after")
    def _complete(self) -> "GoalIn":
        target = (self.period, self.metric, self.target)
        if any(x is None for x in target) and any(x is not None for x in target):
            raise ValueError("A target needs a number, what to count, and day or week.")
        if self.target is None and self.topic_scope == "none":
            raise ValueError("Set a daily or weekly target, choose topics, or both.")
        if self.target is not None and self.target > (MAX_MINUTES[self.period or "day"] if self.metric == "minutes" else 100):
            raise ValueError("This target is too high to be reached.")
        if self.topic_scope != "none" and self.collection_id is None:
            raise ValueError("Choose the course of these topics.")
        if self.topic_scope == "chosen" and not self.topic_ids:
            raise ValueError("Choose at least one topic.")
        return self


class GoalStatusIn(ApiModel):
    status: Literal["active", "finished"]


class GoalPeriodOut(ApiModel):
    start: date
    value: float
    reached: bool


class GoalTopicOut(ApiModel):
    id: int
    title: str


class GoalOut(ApiModel):
    id: int
    title: str
    period: Literal["day", "week"] | None
    metric: Metric | None
    target: int | None
    collection_id: int | None
    collection_title: str | None
    topic_scope: Literal["none", "all", "chosen"]
    topic_ids: list[int]
    target_date: date | None
    activity: Preferred | None
    status: Literal["active", "finished"]
    start_day: date
    finished_day: date | None
    # The daily or weekly target: this period so far, and the finished ones before it (oldest first)
    value: float | None
    remaining: float | None
    history: list[GoalPeriodOut]
    periods_reached: int
    periods_finished: int
    # The topics
    topics_total: int
    topics_completed: int
    topics_left: list[GoalTopicOut]
    topics_missing: int  # chosen topics that are no longer in the plan
    days_left: int | None
    topics_per_week: int | None  # to finish by the date
    message: str
    suggested_target: int | None
    next_step: ActionOut | None


class GoalListOut(ApiModel):
    today: date
    items: list[GoalOut]
