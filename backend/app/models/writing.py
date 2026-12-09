"""Phase 4: writing practice (sentences, paragraphs, emails, messages)."""

from sqlalchemy import Boolean, Float, ForeignKey, Index, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TimestampMixin


class WritingSubmission(TimestampMixin, Base):
    """A piece of writing and the coach's corrections. The original text is always kept."""

    __tablename__ = "writing_submissions"
    __table_args__ = (Index("ix_writing_submissions_user_created", "user_id", "created_at"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    provider: Mapped[str] = mapped_column(String(30), nullable=False)
    model: Mapped[str] = mapped_column(String(80), nullable=False)
    kind: Mapped[str] = mapped_column(String(20), nullable=False)  # sentence | paragraph | email | message
    context: Mapped[str | None] = mapped_column(String(300))
    original_text: Mapped[str] = mapped_column(Text, nullable=False)
    corrected_text: Mapped[str] = mapped_column(Text, nullable=False)
    natural_text: Mapped[str] = mapped_column(Text, nullable=False)
    professional_text: Mapped[str] = mapped_column(Text, nullable=False)
    summary: Mapped[str] = mapped_column(Text, nullable=False)
    changes_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
    vocabulary_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
    exercises_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
    mistake_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    input_tokens: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    output_tokens: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    estimated_cost_usd: Mapped[float | None] = mapped_column(Float)


class WritingExerciseAttempt(TimestampMixin, Base):
    """The learner's answer to one rewriting exercise, with the coach's verdict."""

    __tablename__ = "writing_exercise_attempts"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    submission_id: Mapped[int] = mapped_column(ForeignKey("writing_submissions.id", ondelete="CASCADE"), nullable=False, index=True)
    exercise_index: Mapped[int] = mapped_column(Integer, nullable=False)
    answer: Mapped[str] = mapped_column(Text, nullable=False)
    is_correct: Mapped[bool] = mapped_column(Boolean, nullable=False)
    feedback: Mapped[str] = mapped_column(Text, nullable=False)
    suggestion: Mapped[str | None] = mapped_column(Text)
