from datetime import date
from typing import Annotated, Literal

from pydantic import Field, field_validator

from app.schemas.common import ApiModel, UtcDatetime

SearchMode = Literal["hybrid", "keyword"]


def _clean(v: str | None) -> str | None:
    return " ".join(v.split()) if isinstance(v, str) else v


class CollectionIn(ApiModel):
    title: str = Field(min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=1000)
    search_mode: SearchMode = "hybrid"
    # True: the user agrees that this material is sent to their selected AI provider.
    consent: bool = False

    @field_validator("title")
    @classmethod
    def _title(cls, v: str) -> str:
        v = _clean(v) or ""
        if not v:
            raise ValueError("Give your collection a name.")
        return v


class CollectionUpdate(ApiModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=1000)
    search_mode: SearchMode | None = None
    consent: bool | None = None

    @field_validator("title")
    @classmethod
    def _title(cls, v: str | None) -> str | None:
        v = _clean(v)
        if v == "":
            raise ValueError("Give your collection a name.")
        return v


class SourceOut(ApiModel):
    id: int
    collection_id: int
    kind: Literal["file", "github"]
    title: str
    status: Literal["pending", "processing", "ready", "no_text", "failed"]
    progress: int
    error_message: str | None
    notes: list[str]
    version: int
    processed_at: UtcDatetime | None
    embedding_status: Literal["none", "pending", "ready", "failed"]
    embedding_error: str | None
    extension: str | None
    size_bytes: int
    repo_url: str | None
    branch: str | None
    commit_sha: str | None
    file_count: int
    page_count: int | None
    created_at: UtcDatetime


class ConsentOut(ApiModel):
    provider: str
    provider_name: str
    given: bool
    given_at: UtcDatetime | None = None


class CollectionOut(ApiModel):
    id: int
    title: str
    description: str | None
    search_mode: SearchMode
    consent: ConsentOut
    sources: list[SourceOut]
    section_count: int
    question_count: int
    current_section_id: int | None
    current_section_title: str | None
    last_active_at: UtcDatetime | None
    created_at: UtcDatetime
    topic_count: int = 0
    completed_topic_count: int = 0
    # The topic to continue with; None without a plan, or when everything is completed.
    current_topic_id: int | None = None
    current_topic_title: str | None = None


class CollectionListOut(ApiModel):
    items: list[CollectionOut]


class OutlineSectionOut(ApiModel):
    id: int
    level: int
    title: str
    page_start: int | None
    page_end: int | None
    line_start: int | None
    line_end: int | None
    has_text: bool


class OutlineDocumentOut(ApiModel):
    id: int
    source_id: int
    path: str
    title: str
    kind: str
    sections: list[OutlineSectionOut]


class OutlineOut(ApiModel):
    documents: list[OutlineDocumentOut]


class SectionOut(ApiModel):
    id: int
    collection_id: int
    source_id: int
    document_title: str
    document_path: str
    kind: str
    level: int
    title: str
    page_start: int | None
    page_end: int | None
    line_start: int | None
    line_end: int | None
    content: str
    # Address of this file at the indexed commit (GitHub sources).
    source_url: str | None = None


class RepoPreviewIn(ApiModel):
    url: str = Field(min_length=3, max_length=500)


class RepoFileOut(ApiModel):
    path: str
    size: int
    kind: str


class RepoPreviewOut(ApiModel):
    url: str
    owner: str
    name: str
    description: str | None
    branch: str
    commit_sha: str
    files: list[RepoFileOut]
    suggested: list[str]
    excluded: dict[str, int]
    truncated: bool
    max_files: int


class RepoAddIn(ApiModel):
    url: str = Field(min_length=3, max_length=500)
    branch: str = Field(min_length=1, max_length=250)
    commit_sha: str = Field(pattern=r"^[0-9a-f]{40,64}$")
    paths: list[str] = Field(min_length=1, max_length=5000)


class SessionIn(ApiModel):
    # True starts a new conversation; False continues the latest one.
    fresh: bool = False


class PositionIn(ApiModel):
    section_id: int


class AskIn(ApiModel):
    question: str = Field(min_length=1, max_length=8000)
    section_id: int | None = None
    # Set while a lesson is open; it then replaces section_id as "what I'm looking at".
    topic_id: int | None = None
    # auto: search all material, but stay on the current section or topic for questions like "explain this again"
    scope: Literal["auto", "section"] = "auto"
    deep: bool = False
    # Made by the browser for each question. Sending the same id again returns the first answer instead of paying twice.
    request_id: str | None = Field(default=None, max_length=64)

    @field_validator("question")
    @classmethod
    def _question(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("Type a question first.")
        return v.strip()


class CitationOut(ApiModel):
    number: int
    label: str
    section_id: int | None
    excerpt: str


class CallUsageOut(ApiModel):
    model: str
    input_tokens: int | None
    output_tokens: int | None
    estimated_cost_usd: float | None


class LearningMessageOut(ApiModel):
    id: int
    role: Literal["user", "assistant"]
    content: str
    section_id: int | None
    deep: bool
    citations: list[CitationOut]
    general_knowledge: str | None
    coverage: Literal["full", "partial", "none"] | None
    passages_sent: int | None
    usage: CallUsageOut | None
    created_at: UtcDatetime


class LearningSessionOut(ApiModel):
    id: int
    collection_id: int
    current_section_id: int | None
    last_active_at: UtcDatetime
    messages: list[LearningMessageOut]


class AskOut(ApiModel):
    question: LearningMessageOut
    answer: LearningMessageOut


class UsageRowOut(ApiModel):
    operation: str
    label: str
    model: str
    calls: int
    failed_calls: int
    input_tokens: int
    output_tokens: int
    # Calls for which the provider returned no token counts.
    unreported_calls: int
    estimated_cost_usd: float | None
    # Speech, never part of the token counts. None: no speech, or not reported.
    audio_seconds: float | None = None
    audio_tokens: int | None = None


class LearningUsageOut(ApiModel):
    calls: int
    input_tokens: int
    output_tokens: int
    total_tokens: int
    unreported_calls: int
    estimated_cost_usd: float | None
    audio_seconds: float | None = None
    audio_tokens: int | None = None
    rows: list[UsageRowOut]
    note: str


class UsageDayOut(ApiModel):
    day: date
    calls: int
    failed_calls: int
    input_tokens: int
    output_tokens: int
    audio_seconds: float | None
    estimated_cost_usd: float | None


class UsageReportOut(LearningUsageOut):
    """How much AI a learner used, and how often saved work made a call unnecessary."""

    start: date
    end: date
    failed_calls: int
    # Input tokens the provider took from its own cache at a lower price
    cached_input_tokens: int
    days: list[UsageDayOut]  # only days with calls
    # Studying a topic for at least a minute on one day. Counts only from the first day with measured time, and so do its tokens.
    study_sessions: int
    tokens_per_session: int | None
    lessons_written: int
    # Study sessions with a lesson that was saved on an earlier day
    lessons_reused: int
    # What the provider reported when those lessons were written. None: not reported.
    lesson_tokens_saved: int | None
    quizzes: int
    # Quizzes made only of questions saved on an earlier day
    quizzes_reused: int


# ---- guided learning -------------------------------------------------------
Level = Literal["beginner", "intermediate", "advanced"]
Variant = Literal["lesson", "again", "simple", "examples", "deep", "diagram", "code"]


class PlanIn(ApiModel):
    # ai: a tutor orders and describes the topics | outline: follow the outline, without AI and free
    # goal: a roadmap for `goal` from general knowledge, for a collection without material
    method: Literal["ai", "outline", "goal"]
    level: Level = "beginner"
    goal: str | None = Field(default=None, max_length=300)


class PlanUpdate(ApiModel):
    level: Level


class TopicPickIn(ApiModel):
    section_id: int


class TopicOrderIn(ApiModel):
    topic_ids: list[int] = Field(min_length=1, max_length=1000)


class TopicUpdate(ApiModel):
    title: str | None = Field(default=None, min_length=1, max_length=300)
    status: Literal["in_progress", "completed"] | None = None
    felt: Literal["easy", "ok", "hard"] | None = None
    # Where the learner is inside the lesson.
    part: int | None = Field(default=None, ge=1, le=1000)
    step: int | None = Field(default=None, ge=0, le=20)

    @field_validator("title")
    @classmethod
    def _title(cls, v: str | None) -> str | None:
        v = _clean(v)
        if v == "":
            raise ValueError("Give the topic a name.")
        return v


class TopicOut(ApiModel):
    id: int
    module: str | None
    title: str
    objective: str | None
    completion: str | None
    difficulty: Level | None
    minutes: int
    prerequisites: list[int]
    picked: bool
    status: Literal["not_started", "in_progress", "completed"]
    part: int
    parts: int
    step: int
    is_code: bool
    section_ids: list[int]
    last_studied_at: UtcDatetime | None
    completed_at: UtcDatetime | None
    # Subtopics of a goal without material; empty for topics from the material.
    points: list[str]
    felt: Literal["easy", "ok", "hard"] | None
    review_due_at: UtcDatetime | None
    # The material changed after this topic was studied.
    source_updated: bool


class PlanOut(ApiModel):
    collection_id: int
    origin: Literal["ai", "outline", "goal", "none"]
    level: Level
    goal: str | None
    topics: list[TopicOut]
    completed: int
    current_topic_id: int | None
    # Sections with text that no topic teaches.
    uncovered: list[int]


class LessonIn(ApiModel):
    part: int = Field(default=1, ge=1, le=1000)
    variant: Variant = "lesson"
    # True: write it again even if a saved one exists.
    renew: bool = False


class LessonOut(ApiModel):
    variant: Variant
    part: int
    content: dict
    citations: list[CitationOut]
    # Why a new version may be better: the material changed, or level/model/prompt changed.
    outdated: Literal["source", "settings"] | None
    created_at: UtcDatetime
    usage: CallUsageOut


class LessonPageOut(ApiModel):
    part: int
    parts: int
    lessons: list[LessonOut]


class ResourceSearchIn(ApiModel):
    wish: str | None = Field(default=None, max_length=200)


class ResourceUpdate(ApiModel):
    saved: bool


class ResourceOut(ApiModel):
    id: int
    topic_id: int | None
    topic_title: str
    title: str
    url: str
    kind: str
    level: Level
    official: bool
    paid: bool
    why: str
    link_ok: bool
    saved: bool
    created_at: UtcDatetime


class ResourceListOut(ApiModel):
    items: list[ResourceOut]
    # False when the selected provider can't be used for this.
    available: bool
    message: str | None = None


# ---- practice --------------------------------------------------------------
Understanding = Literal["not_started", "learning", "needs_practice", "developing", "proficient", "strong"]


class PracticeIn(ApiModel):
    part: int = Field(default=1, ge=1, le=1000)
    want: Literal["both", "questions", "cards"] = "both"


class PracticeOut(ApiModel):
    topic_id: int
    questions: int
    # Written before the material changed; not used in quizzes any more.
    outdated_questions: int
    answered: int
    understanding: Understanding
    average: int | None
    parts: int
    parts_with_questions: list[int]
    cards: int
    due_cards: int
    felt: Literal["easy", "ok", "hard"] | None
    review_due_at: UtcDatetime | None
    reviewed_at: UtcDatetime | None


class QuestionOut(ApiModel):
    id: int
    kind: Literal["choice", "truefalse", "short", "explain", "scenario", "practical"]
    question: str
    options: list[str]
    section_id: int | None


class QuizOut(ApiModel):
    topic_id: int
    round: str
    questions: list[QuestionOut]


Round = Annotated[str, Field(pattern=r"^[0-9a-f]{32}$")]


class AnswerIn(ApiModel):
    round: Round
    # Neither: "I don't know".
    choice: int | None = Field(default=None, ge=0, le=10)
    text: str | None = Field(default=None, max_length=6000)


class PointOut(ApiModel):
    text: str
    met: bool


class AttemptOut(ApiModel):
    question_id: int
    score: int
    answer: int | None
    model_answer: str | None
    why: str
    feedback: str | None
    points: list[PointOut]


class ReviewIn(ApiModel):
    # The finished quiz; empty after only reading the recap.
    round: Round | None = None


class CardIn(ApiModel):
    front: str = Field(min_length=1, max_length=500)
    back: str = Field(min_length=1, max_length=2000)
    topic_id: int | None = None

    @field_validator("front", "back")
    @classmethod
    def _text(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("Fill in both sides of the card.")
        return v.strip()


class CardUpdate(CardIn):
    pass


class CardRatingIn(ApiModel):
    rating: Literal["again", "hard", "easy"]


class CardOut(ApiModel):
    id: int
    collection_id: int
    topic_id: int | None
    section_id: int | None
    kind: str
    front: str
    back: str
    own: bool
    due_at: UtcDatetime
    reviewed_at: UtcDatetime | None
    rating: Literal["again", "hard", "easy"] | None


class CardListOut(ApiModel):
    items: list[CardOut]


class MistakeOut(ApiModel):
    question_id: int
    topic_id: int | None
    topic_title: str
    collection_id: int
    question: str
    your_answer: str | None
    correct_answer: str
    why: str
    score: int
    answered_at: UtcDatetime


class RevisionTopicOut(ApiModel):
    topic_id: int
    collection_id: int
    collection_title: str
    title: str
    understanding: Understanding
    average: int | None
    due_at: UtcDatetime | None
    reasons: list[str]


class RevisionOut(ApiModel):
    due_cards: list[CardOut]
    due_card_count: int
    card_count: int
    topics: list[RevisionTopicOut]
    upcoming: list[RevisionTopicOut]
    mistakes: list[MistakeOut]
    mistake_count: int
    # Number of studied topics per level of understanding.
    understanding: dict[str, int]
    next_card_due_at: UtcDatetime | None
    intervals: list[int]


class RecapOut(ApiModel):
    topic_id: int
    takeaways: list[str]
    mistakes: list[str]
    diagrams: list[dict]
    terms: list[CardOut]
    wrong: list[MistakeOut]
    outdated: bool


# ---- notes and tasks -------------------------------------------------------
NoteKind = Literal["note", "explanation", "code", "link", "question"]


class NoteIn(ApiModel):
    kind: NoteKind = "note"
    title: str = Field(min_length=1, max_length=200)
    body: str = Field(default="", max_length=20_000)
    topic_id: int | None = None
    section_id: int | None = None

    @field_validator("title")
    @classmethod
    def _title(cls, v: str) -> str:
        v = _clean(v) or ""
        if not v:
            raise ValueError("Give the note a title.")
        return v


class NoteUpdate(ApiModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    body: str | None = Field(default=None, max_length=20_000)
    done: bool | None = None


class NoteOut(ApiModel):
    id: int
    collection_id: int
    topic_id: int | None
    topic_title: str | None
    section_id: int | None
    kind: NoteKind
    title: str
    body: str
    done: bool
    created_at: UtcDatetime
    updated_at: UtcDatetime


class NoteListOut(ApiModel):
    items: list[NoteOut]


class TaskIn(ApiModel):
    size: Literal["exercise", "project"] = "exercise"
    wish: str | None = Field(default=None, max_length=300)


class TaskUpdate(ApiModel):
    done: bool | None = None
    submission: str | None = Field(default=None, max_length=20_000)


class TaskReviewIn(ApiModel):
    submission: str = Field(min_length=1, max_length=20_000)
    deep: bool = False

    @field_validator("submission")
    @classmethod
    def _work(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("Paste your work first.")
        return v


class TaskReviewOut(ApiModel):
    criteria: list[dict]
    good: list[str]
    improve: list[dict]
    next: str
    model: str
    created_at: UtcDatetime


class TaskOut(ApiModel):
    id: int
    topic_id: int | None
    topic_title: str
    size: Literal["exercise", "project"]
    title: str
    description: str
    outcome: str
    steps: list[str]
    criteria: list[str]
    # Only the hints that were asked for.
    hints: list[str]
    hint_count: int
    solution: str | None
    submission: str | None
    reviews: list[TaskReviewOut]
    done: bool
    created_at: UtcDatetime


class TaskListOut(ApiModel):
    items: list[TaskOut]
