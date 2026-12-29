"""Learning journal, reflection and learning activity."""

from datetime import date
from typing import Annotated, Literal

from pydantic import Field, StringConstraints, field_validator

from app.schemas.common import ApiModel, UtcDatetime

EntryKind = Literal["note", "topic", "quiz", "task", "revision", "reflection", "teachback"]
TEXT_FIELDS = ("covered", "concepts", "takeaways", "understood", "difficult", "mistakes", "questions", "next_steps", "reflections")
MAX_TEXT = 10_000
Text = Annotated[str, StringConstraints(max_length=MAX_TEXT)]


class EntryUpdate(ApiModel):
    """Only the fields that are sent change. An empty text clears the field."""

    title: str | None = Field(default=None, max_length=200)
    day: date | None = None
    draft: bool | None = None
    collection_id: int | None = Field(default=None, ge=1)
    topic_id: int | None = Field(default=None, ge=1)
    understanding: int | None = Field(default=None, ge=1, le=5)
    covered: Text | None = None
    concepts: Text | None = None
    takeaways: Text | None = None
    understood: Text | None = None
    difficult: Text | None = None
    mistakes: Text | None = None
    questions: Text | None = None
    next_steps: Text | None = None
    reflections: Text | None = None

    @field_validator("title")
    @classmethod
    def _title(cls, v: str | None) -> str | None:
        return None if v is None else " ".join(v.split())

    @field_validator("day")
    @classmethod
    def _day(cls, v: date | None) -> date | None:
        if v is not None and v.year < 2000:
            raise ValueError("Choose a later date.")
        return v


class EntryIn(EntryUpdate):
    # Made by the browser for one new entry: sending it again after a lost reply doesn't create a second one.
    client_id: str = Field(min_length=8, max_length=64, pattern=r"^[A-Za-z0-9-]+$")


class EntryOut(ApiModel):
    id: int
    day: date
    kind: str
    origin: Literal["manual", "auto", "ai"]
    draft: bool
    edited: bool
    title: str
    collection_id: int | None
    topic_id: int | None
    course: str
    topic: str
    covered: str
    concepts: str
    takeaways: str
    understood: str
    difficult: str
    mistakes: str
    questions: str
    next_steps: str
    reflections: str
    understanding: int | None
    created_at: UtcDatetime
    updated_at: UtcDatetime


class EntryListOut(ApiModel):
    items: list[EntryOut]
    total: int


class NamedOut(ApiModel):
    id: int
    title: str


class JournalSummaryOut(ApiModel):
    entries: int
    drafts: int
    journal_days: int
    topics_covered: int
    # Average of the learner's own ratings, and how many entries have one.
    average_understanding: float | None
    rated_entries: int
    collections: list[NamedOut]
    topics: list[NamedOut]


class ReflectionQuestionOut(ApiModel):
    key: str
    question: str


class ReflectionOut(ApiModel):
    """Today's saved results and a few questions about them. Made without AI."""

    day: date
    facts: list[str]
    questions: list[ReflectionQuestionOut]
    # Whether the AI can write the entry; otherwise the answers are saved as they are.
    ai_available: bool
    ai_message: str | None


class ReflectionAnswer(ApiModel):
    key: str = Field(min_length=1, max_length=40)
    text: str = Field(default="", max_length=3000)


class ReflectionIn(ApiModel):
    answers: list[ReflectionAnswer] = Field(min_length=1, max_length=6)
    use_ai: bool = True
    understanding: int | None = Field(default=None, ge=1, le=5)


class StudyTimeIn(ApiModel):
    seconds: int = Field(ge=1, le=120)
    collection_id: int | None = Field(default=None, ge=1)
    topic_id: int | None = Field(default=None, ge=1)


class ActivityWeekOut(ApiModel):
    week_start: date
    minutes: float
    active_days: int
    topics: int
    quizzes: int
    tasks: int
    explanations: int


class ActivityOut(ApiModel):
    today: date
    # Study time is measured from this day on. None: nothing measured yet.
    measured_since: date | None
    minutes_today: float
    minutes_this_week: float
    minutes_last_30_days: float
    current_streak: int
    longest_streak: int
    active_days_last_30: int
    topics_completed: int
    quizzes: int
    tasks_done: int
    explanations: int
    topics_to_revise: int
    weeks: list[ActivityWeekOut]
