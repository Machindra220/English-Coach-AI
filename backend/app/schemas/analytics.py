from typing import Literal

from app.schemas.common import ApiModel, UtcDatetime


class StreakOut(ApiModel):
    current_days: int
    longest_days: int
    practiced_today: bool
    active_days_last_30: int


class WeekOut(ApiModel):
    week_start: str  # local date (Monday), YYYY-MM-DD
    sessions: int
    minutes: float
    sentences_practised: int
    grammar: int | None
    vocabulary: int | None
    fluency: int | None


class ScorePointOut(ApiModel):
    session_id: int
    date: UtcDatetime
    topic_title: str
    overall: int | None
    grammar: int | None
    vocabulary: int | None
    fluency: int | None


class RecurringMistakeOut(ApiModel):
    category: str
    label: str
    total: int
    sessions: int
    to_practice: int
    learned: int
    # Mistakes of this kind per analysed session: the last 3 reports vs the ones before.
    recent_per_session: float | None
    earlier_per_session: float | None
    trend: Literal["improving", "worse", "steady", "not_enough_data"]
    example_original: str
    example_corrected: str


class MistakeTotalsOut(ApiModel):
    total: int
    to_practice: int
    learned: int
    practised: int
    attempts: int
    correct_attempts: int


class ImprovementOut(ApiModel):
    metric: Literal["overall", "grammar", "vocabulary", "fluency"]
    label: str
    earlier: int
    recent: int
    change: int
    reports_compared: int


class RecommendationOut(ApiModel):
    kind: Literal["practice_mistakes", "focus_category", "next_topic", "vocabulary", "streak", "start", "analyse"]
    title: str
    detail: str
    action_label: str
    action_url: str


class AnalyticsOut(ApiModel):
    total_sessions: int
    total_minutes: float
    analysed_sessions: int
    streak: StreakOut
    weekly: list[WeekOut]
    score_history: list[ScorePointOut]
    recurring_mistakes: list[RecurringMistakeOut]
    top_mistakes: list[RecurringMistakeOut]
    mistakes: MistakeTotalsOut
    vocabulary_total: int
    vocabulary_learned: int
    improvement: list[ImprovementOut]
    recommendations: list[RecommendationOut]
