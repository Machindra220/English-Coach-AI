from typing import Literal

from pydantic import Field, field_validator

from app.schemas.common import ApiModel, UtcDatetime

WritingKind = Literal["sentence", "paragraph", "email", "message"]


class WritingIn(ApiModel):
    kind: WritingKind = "paragraph"
    context: str | None = Field(default=None, max_length=300)
    text: str = Field(min_length=3, max_length=4000)

    @field_validator("text")
    @classmethod
    def not_blank(cls, v: str) -> str:
        if len(v.strip()) < 3:
            raise ValueError("Write at least a few words.")
        return v.strip()


class WritingChangeOut(ApiModel):
    original: str
    improved: str
    explanation: str
    category: str
    category_label: str
    is_mistake: bool


class WritingVocabOut(ApiModel):
    original: str
    suggestion: str
    why: str


class WritingExerciseOut(ApiModel):
    index: int
    instruction: str
    sentence: str
    model_answer: str
    attempts: int = 0
    solved: bool = False


class WritingSummaryOut(ApiModel):
    id: int
    kind: WritingKind
    preview: str
    mistake_count: int
    created_at: UtcDatetime


class WritingOut(WritingSummaryOut):
    provider: str
    model: str
    context: str | None
    original_text: str
    corrected_text: str
    natural_text: str
    professional_text: str
    summary: str
    changes: list[WritingChangeOut]
    vocabulary: list[WritingVocabOut]
    exercises: list[WritingExerciseOut]
    estimated_cost_usd: float | None


class WritingCategoryOut(ApiModel):
    key: str
    label: str
    count: int
    submissions: int


class WritingListOut(ApiModel):
    items: list[WritingSummaryOut]
    total: int
    repeated_mistakes: list[WritingCategoryOut]


class ExerciseAnswerIn(ApiModel):
    answer: str = Field(min_length=1, max_length=600)


class ExerciseResultOut(ApiModel):
    is_correct: bool
    feedback: str
    suggestion: str | None
    model_answer: str
    exercise: WritingExerciseOut
