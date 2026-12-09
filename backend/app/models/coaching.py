"""Phase 2: session analysis, corrections, vocabulary and sentence practice."""

from datetime import datetime

from sqlalchemy import Boolean, DateTime, Float, ForeignKey, Index, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TimestampMixin


class SessionReport(TimestampMixin, Base):
    """The coaching report for one practice session. Created when analysis is requested."""

    __tablename__ = "session_reports"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    session_id: Mapped[int] = mapped_column(
        ForeignKey("practice_sessions.id", ondelete="CASCADE"), unique=True, nullable=False
    )
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    # pending -> running -> completed | failed | insufficient
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="pending", index=True)
    model: Mapped[str] = mapped_column(String(80), nullable=False)
    prompt_version: Mapped[str] = mapped_column(String(20), nullable=False)
    error_message: Mapped[str | None] = mapped_column(String(500))
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    grammar_score: Mapped[int | None] = mapped_column(Integer)
    vocabulary_score: Mapped[int | None] = mapped_column(Integer)
    fluency_score: Mapped[int | None] = mapped_column(Integer)
    pronunciation_score: Mapped[int | None] = mapped_column(Integer)  # null: not assessed
    overall_score: Mapped[int | None] = mapped_column(Integer)
    cefr_estimate: Mapped[str | None] = mapped_column(String(4))

    metrics_json: Mapped[str | None] = mapped_column(Text)  # measured fluency metrics
    content_json: Mapped[str | None] = mapped_column(Text)  # summary, strengths, exercises, ...

    input_tokens: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    output_tokens: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    estimated_cost_usd: Mapped[float | None] = mapped_column(Float)


class SentenceCorrection(TimestampMixin, Base):
    """One sentence the learner said, with its correction and better alternatives.
    The original is always kept verbatim; this is the learner's mistake history."""

    __tablename__ = "sentence_corrections"
    __table_args__ = (Index("ix_sentence_corrections_user_status", "user_id", "status"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    session_id: Mapped[int] = mapped_column(ForeignKey("practice_sessions.id", ondelete="CASCADE"), nullable=False, index=True)
    report_id: Mapped[int] = mapped_column(ForeignKey("session_reports.id", ondelete="CASCADE"), nullable=False, index=True)
    message_id: Mapped[int | None] = mapped_column(ForeignKey("conversation_messages.id", ondelete="SET NULL"))
    original: Mapped[str] = mapped_column(Text, nullable=False)
    corrected: Mapped[str] = mapped_column(Text, nullable=False)
    natural: Mapped[str | None] = mapped_column(Text)
    professional: Mapped[str | None] = mapped_column(Text)
    explanation: Mapped[str] = mapped_column(Text, nullable=False)
    category: Mapped[str] = mapped_column(String(40), nullable=False)
    severity: Mapped[str] = mapped_column(String(20), nullable=False)
    is_grammar_error: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    position: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

    # Practice tracking: to_practice | learned
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="to_practice")
    attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    correct_attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    last_practiced_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    learned_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class VocabularySuggestion(TimestampMixin, Base):
    __tablename__ = "vocabulary_suggestions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    session_id: Mapped[int] = mapped_column(ForeignKey("practice_sessions.id", ondelete="CASCADE"), nullable=False, index=True)
    report_id: Mapped[int] = mapped_column(ForeignKey("session_reports.id", ondelete="CASCADE"), nullable=False)
    message_id: Mapped[int | None] = mapped_column(ForeignKey("conversation_messages.id", ondelete="SET NULL"))
    original_phrase: Mapped[str] = mapped_column(Text, nullable=False)
    suggestion: Mapped[str] = mapped_column(Text, nullable=False)
    meaning: Mapped[str] = mapped_column(Text, nullable=False)
    example: Mapped[str] = mapped_column(Text, nullable=False)
    when_to_use: Mapped[str] = mapped_column(Text, nullable=False)
    position: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    # Vocabulary notebook (Phase 3): new | learned
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="new", server_default="new")
    learned_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class PracticeAttempt(TimestampMixin, Base):
    """One spoken attempt at a corrected sentence. Only the transcript is kept, never audio."""

    __tablename__ = "practice_attempts"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    correction_id: Mapped[int] = mapped_column(
        ForeignKey("sentence_corrections.id", ondelete="CASCADE"), nullable=False, index=True
    )
    target_variant: Mapped[str] = mapped_column(String(20), nullable=False, default="corrected")
    transcript: Mapped[str] = mapped_column(Text, nullable=False)
    similarity: Mapped[float] = mapped_column(Float, nullable=False)
    is_correct: Mapped[bool] = mapped_column(Boolean, nullable=False)
    repeated_original_mistake: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    feedback: Mapped[str] = mapped_column(Text, nullable=False)
