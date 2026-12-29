"""Learning by voice: sessions, recordings, explanations and their results."""

from typing import Literal

from pydantic import Field, field_validator

from app.learning.teachback import MAX_CHARS
from app.schemas.common import ApiModel, UtcDatetime
from app.schemas.learning import CallUsageOut

Mode = Literal["learn", "explain"]


class VoiceConsentIn(ApiModel):
    allow: bool


class VoiceStatusOut(ApiModel):
    provider: str
    provider_name: str
    consent: bool
    # A natural voice can read lessons (paid); the browser's own voice always can.
    natural_voice: bool


class VoiceSessionIn(ApiModel):
    topic_id: int = Field(ge=1)
    mode: Mode
    # Start from the beginning instead of continuing an unfinished session.
    fresh: bool = False


class VoiceSessionUpdate(ApiModel):
    transcript: str | None = Field(default=None, max_length=20_000)
    part: int | None = Field(default=None, ge=1, le=1000)
    position: int | None = Field(default=None, ge=0, le=500)
    status: Literal["ended", "completed"] | None = None


class VoiceSessionOut(ApiModel):
    id: int
    collection_id: int
    topic_id: int | None
    topic_title: str
    mode: Mode
    status: Literal["open", "ended", "completed"]
    part: int
    position: int
    transcript: str
    audio_seconds: float
    created_at: UtcDatetime
    updated_at: UtcDatetime


class ClipOut(ApiModel):
    text: str
    # explain: everything said so far, including this recording
    transcript: str
    audio_seconds: float


class ExplanationIn(ApiModel):
    transcript: str = Field(min_length=1, max_length=MAX_CHARS)

    @field_validator("transcript")
    @classmethod
    def _text(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("Record or type your explanation first.")
        return v


class KeyPointOut(ApiModel):
    text: str
    result: Literal["explained", "partly", "missing", "wrong", "unchecked"]
    note: str
    # Where to read about it. Empty for a topic without material.
    label: str | None
    section_id: int | None


class MisconceptionOut(ApiModel):
    said: str
    why: str
    correct: str


class CorrectionOut(ApiModel):
    said: str
    better: str
    why: str


class LanguageOut(ApiModel):
    structure: str
    corrections: list[CorrectionOut]
    # Measured from the recordings. None: typed, or too short to measure.
    filler_count: int | None
    repeated_words: int | None
    words_per_minute: float | None


class ScoresOut(ApiModel):
    completeness: int
    accuracy: int
    concepts: int
    practical: int
    clarity: int


class ChangeOut(ApiModel):
    """Compared with the attempt before, only if both were judged against the same key points."""

    overall: int
    improved: list[str]
    weaker: list[str]


class TeachbackOut(ApiModel):
    id: int
    collection_id: int
    topic_id: int | None
    topic_title: str
    # None: the explanation was too unclear to be scored
    number: int | None
    created_at: UtcDatetime
    transcript: str | None
    audio_seconds: float
    overall: int | None
    scores: ScoresOut | None
    points: list[KeyPointOut]
    misconceptions: list[MisconceptionOut]
    beyond: list[str]
    followups: list[str]
    next_step: str
    language: LanguageOut | None
    change: ChangeOut | None
    after_answer: bool
    answer_shown: bool
    journal_entry_id: int | None
    usage: CallUsageOut


class TeachbackListOut(ApiModel):
    items: list[TeachbackOut]


class ExplanationRowOut(ApiModel):
    id: int
    collection_id: int
    topic_id: int | None
    topic_title: str
    number: int
    overall: int
    created_at: UtcDatetime


class VoiceOverviewOut(ApiModel):
    unfinished: list[VoiceSessionOut]
    explanations: list[ExplanationRowOut]


class ModelAnswerOut(ApiModel):
    # The saved lesson's own words. Empty if there is no lesson yet.
    explanation: str
    example: str
    points: list[KeyPointOut]


class ReadIn(ApiModel):
    topic_id: int = Field(ge=1)
    text: str = Field(min_length=1, max_length=3000)
