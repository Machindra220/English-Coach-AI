from typing import Literal

from pydantic import Field

from app.schemas.common import ApiModel, UtcDatetime


class CorrectionOut(ApiModel):
    id: int
    session_id: int
    message_id: int | None
    original: str
    corrected: str
    natural: str | None
    professional: str | None
    explanation: str
    category: str
    category_label: str
    severity: str
    is_grammar_error: bool
    status: Literal["to_practice", "learned"]
    attempts: int
    correct_attempts: int
    last_practiced_at: UtcDatetime | None
    learned_at: UtcDatetime | None


class VocabularyOut(ApiModel):
    id: int
    message_id: int | None
    original_phrase: str
    suggestion: str
    meaning: str
    example: str
    when_to_use: str
    status: Literal["new", "learned"] = "new"
    learned_at: UtcDatetime | None = None


class VocabularyItemOut(VocabularyOut):
    session_id: int
    session_topic: str
    session_started_at: UtcDatetime


class VocabularyListOut(ApiModel):
    items: list[VocabularyItemOut]
    total: int
    counts: dict[str, int]


class VocabularyStatusIn(ApiModel):
    status: Literal["new", "learned"]


class ScoreOut(ApiModel):
    key: Literal["grammar", "vocabulary", "fluency", "pronunciation", "overall"]
    label: str
    value: int | None
    methodology: str


class ReportOut(ApiModel):
    id: int
    session_id: int
    status: Literal["pending", "running", "completed", "failed", "insufficient"]
    model: str
    error_message: str | None
    created_at: UtcDatetime
    completed_at: UtcDatetime | None
    scores: list[ScoreOut] = []
    cefr_estimate: str | None = None
    metrics: dict | None = None
    content: dict | None = None
    corrections: list[CorrectionOut] = []
    vocabulary: list[VocabularyOut] = []
    estimated_cost_usd: float | None = None


class PracticeItemOut(CorrectionOut):
    # Decides which audio formats a recording may have (Gemini can't read webm).
    provider: str
    session_topic: str
    session_started_at: UtcDatetime


class CategoryCountOut(ApiModel):
    key: str
    label: str
    count: int


class PracticeListOut(ApiModel):
    items: list[PracticeItemOut]
    total: int = 0
    counts: dict[str, int]
    categories: list[CategoryCountOut] = []


class DiffTokenOut(ApiModel):
    text: str
    status: Literal["match", "missing", "extra"]


class AttemptOut(ApiModel):
    id: int
    transcript: str
    similarity: float
    is_correct: bool
    repeated_original_mistake: bool
    feedback: str
    tokens: list[DiffTokenOut]
    item: CorrectionOut


class StatusIn(ApiModel):
    status: Literal["to_practice", "learned"]


Variant = Literal["corrected", "natural", "professional"]


class AttemptMeta(ApiModel):
    variant: Variant = "corrected"
    duration_ms: int | None = Field(default=None, ge=0)
