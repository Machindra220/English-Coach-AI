"""AI Presentation Coach. The browser measures; the backend only stores numbers."""

from typing import Annotated, Literal

from pydantic import Field

from app.schemas.common import ApiModel, UtcDatetime

Pct = Field(default=None, ge=0, le=100)
ShortText = Annotated[str, Field(min_length=1, max_length=300)]

Scenario = Literal[
    "free",
    "self_introduction",
    "project_update",
    "technical_explanation",
    "business_idea",
    "incident_explanation",
    "interview_answer",
    "client_presentation",
    "product_demo",
    "short_speech",
    "standup_update",
]
EndReason = Literal["completed", "time_limit", "user_ended", "camera_stopped", "left_page", "error"]
DataQuality = Literal["good", "limited", "insufficient"]
PracticeMode = Literal["camera_only", "interview", "presentation", "meeting"]
PlanStatus = Literal["none", "waiting", "pending", "running", "completed", "failed", "skipped"]
Area = Literal["framing", "head", "posture", "movement", "hands", "lighting"]


class FramingMetrics(ApiModel):
    face_visible_pct: float | None = Pct
    centered_pct: float | None = Pct
    too_close_pct: float | None = Pct
    too_far_pct: float | None = Pct
    out_of_frame_events: int = Field(default=0, ge=0, le=10000)
    low_light_pct: float | None = Pct


class HeadMetrics(ApiModel):
    available: bool = False
    facing_camera_pct: float | None = Pct
    looking_down_pct: float | None = Pct
    head_tilt_pct: float | None = Pct
    looking_away_pct: float | None = Pct


class PostureMetrics(ApiModel):
    available: bool = False
    shoulders_level_pct: float | None = Pct
    uneven_shoulders_pct: float | None = Pct
    leaning_in_pct: float | None = Pct
    slumped_pct: float | None = Pct
    leaning_side_pct: float | None = Pct
    stance: Literal["sitting", "standing", "unknown"] = "unknown"


class MovementMetrics(ApiModel):
    available: bool = False
    level: Literal["still", "natural", "restless"] | None = None
    restless_pct: float | None = Pct
    still_pct: float | None = Pct


class HandMetrics(ApiModel):
    available: bool = False
    visible_pct: float | None = Pct
    gesture_level: Literal["limited", "natural", "a_lot"] | None = None
    active_gesture_pct: float | None = Pct
    hand_on_face_events: int = Field(default=0, ge=0, le=10000)


class PresentationMetrics(ApiModel):
    framing: FramingMetrics = FramingMetrics()
    head: HeadMetrics = HeadMetrics()
    posture: PostureMetrics = PostureMetrics()
    movement: MovementMetrics = MovementMetrics()
    hands: HandMetrics = HandMetrics()


class Improvement(ApiModel):
    area: Area
    observation: str = Field(min_length=1, max_length=300)
    suggestion: str = Field(min_length=1, max_length=300)


class PresentationSessionIn(ApiModel):
    scenario: Scenario
    topic: str | None = Field(default=None, max_length=200)
    posture_mode: Literal["sitting", "standing"]
    coach: Literal["male", "female"]
    planned_duration_sec: int = Field(ge=60, le=3600)
    duration_sec: int = Field(ge=0, le=7200)
    analysed_sec: float = Field(ge=0, le=7200)
    end_reason: EndReason
    data_quality: DataQuality
    started_at: UtcDatetime
    metrics: PresentationMetrics
    highlights: list[ShortText] = Field(default_factory=list, max_length=5)
    improvements: list[Improvement] = Field(default_factory=list, max_length=6)
    exercises: list[ShortText] = Field(default_factory=list, max_length=8)
    tips_shown: int = Field(default=0, ge=0, le=10000)
    client_version: str = Field(min_length=1, max_length=20)
    # Phase 2: voice modes link the voice conversation (its transcript and communication report).
    mode: PracticeMode = "camera_only"
    practice_session_id: int | None = Field(default=None, ge=1)


class PlanPoint(ApiModel):
    point: str
    evidence_type: Literal["camera", "transcript", "report"]
    evidence: str
    suggestion: str | None = None


class PlanNextSession(ApiModel):
    mode: PracticeMode
    topic: str
    duration_min: int
    reason: str


class PresentationPlanOut(ApiModel):
    summary: str
    clarity: str
    professionalism: str
    did_well: list[PlanPoint]
    improve: list[PlanPoint]
    body_language_exercises: list[str]
    speaking_exercises: list[str]
    next_session: PlanNextSession | None = None
    camera_limited: list[str] = []
    communication_available: bool = False


class PresentationSessionSummaryOut(ApiModel):
    id: int
    scenario: str
    topic: str | None
    posture_mode: str
    coach: str
    duration_sec: int
    analysed_sec: float
    data_quality: str
    end_reason: str
    started_at: UtcDatetime
    created_at: UtcDatetime
    mode: str
    practice_session_id: int | None
    plan_status: str


class PresentationSessionOut(PresentationSessionSummaryOut):
    planned_duration_sec: int
    metrics: PresentationMetrics
    highlights: list[str]
    improvements: list[Improvement]
    exercises: list[str]
    tips_shown: int
    client_version: str
    plan: PresentationPlanOut | None = None
    plan_error: str | None = None
    plan_model: str | None = None
    plan_cost_usd: float | None = None
    # Status of the linked communication report (None when there is no voice conversation or no report).
    report_status: str | None = None


class PresentationSessionListOut(ApiModel):
    items: list[PresentationSessionSummaryOut]
    total: int


class ProgressPoint(ApiModel):
    id: int
    started_at: UtcDatetime
    mode: str
    data_quality: str
    duration_sec: int
    # None = not measured in that session (shown as a gap, never as zero).
    facing_camera_pct: float | None
    looking_down_pct: float | None
    shoulders_level_pct: float | None
    out_of_frame_per_min: float | None


class AreaCount(ApiModel):
    area: str
    sessions: int


class PresentationProgressOut(ApiModel):
    sessions: int
    usable_sessions: int
    practice_minutes: float
    this_month_minutes: float
    last_month_minutes: float
    points: list[ProgressPoint]
    frequent_areas: list[AreaCount]
