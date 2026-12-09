from datetime import datetime

from sqlalchemy import DateTime, Float, ForeignKey, Index, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin


class PracticeSession(TimestampMixin, Base):
    __tablename__ = "practice_sessions"
    __table_args__ = (Index("ix_practice_sessions_user_started", "user_id", "started_at"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    provider: Mapped[str] = mapped_column(String(30), nullable=False)
    model: Mapped[str] = mapped_column(String(80), nullable=False)
    transcription_model: Mapped[str] = mapped_column(String(80), nullable=False)
    voice: Mapped[str] = mapped_column(String(40), nullable=False)
    mode: Mapped[str] = mapped_column(String(20), nullable=False, default="realtime")
    topic_key: Mapped[str] = mapped_column(String(60), nullable=False)
    level: Mapped[str] = mapped_column(String(20), nullable=False)
    planned_duration_min: Mapped[int] = mapped_column(Integer, nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="active", index=True)
    prompt_version: Mapped[str] = mapped_column(String(20), nullable=False)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    last_activity_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    duration_seconds: Mapped[int | None] = mapped_column(Integer)
    end_reason: Mapped[str | None] = mapped_column(String(40))
    error_message: Mapped[str | None] = mapped_column(String(500))

    messages: Mapped[list["ConversationMessage"]] = relationship(
        back_populates="session", order_by="ConversationMessage.sequence", lazy="raise", cascade="all, delete-orphan"
    )
    usage_records: Mapped[list["UsageRecord"]] = relationship(lazy="raise", cascade="all, delete-orphan")


class ConversationMessage(TimestampMixin, Base):
    """One finalized utterance. The user's original words are always kept verbatim."""

    __tablename__ = "conversation_messages"
    __table_args__ = (
        UniqueConstraint("session_id", "provider_item_id", name="uq_conversation_messages_session_item"),
        Index("ix_conversation_messages_session_sequence", "session_id", "sequence"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    session_id: Mapped[int] = mapped_column(ForeignKey("practice_sessions.id", ondelete="CASCADE"), nullable=False)
    role: Mapped[str] = mapped_column(String(20), nullable=False)
    text: Mapped[str] = mapped_column(Text, nullable=False)
    provider_item_id: Mapped[str] = mapped_column(String(120), nullable=False)
    sequence: Mapped[int] = mapped_column(Integer, nullable=False)
    is_complete: Mapped[bool] = mapped_column(default=True, nullable=False)
    # How long the learner spoke for this turn (from voice activity detection), if known.
    speech_ms: Mapped[int | None] = mapped_column(Integer)
    spoken_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    session: Mapped[PracticeSession] = relationship(back_populates="messages", lazy="raise")


class UsageRecord(TimestampMixin, Base):
    """Token usage reported by the provider for one response. Cost is an estimate."""

    __tablename__ = "usage_records"
    __table_args__ = (UniqueConstraint("session_id", "provider_response_id", name="uq_usage_records_session_response"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    session_id: Mapped[int] = mapped_column(
        ForeignKey("practice_sessions.id", ondelete="CASCADE"), nullable=False, index=True
    )
    provider_response_id: Mapped[str] = mapped_column(String(120), nullable=False)
    kind: Mapped[str] = mapped_column(String(20), nullable=False, default="response")
    model: Mapped[str] = mapped_column(String(80), nullable=False)
    input_text_tokens: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    input_audio_tokens: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    input_cached_tokens: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    output_text_tokens: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    output_audio_tokens: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    audio_seconds: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    estimated_cost_usd: Mapped[float | None] = mapped_column(Float)
    price_table_version: Mapped[str | None] = mapped_column(String(20))
    raw: Mapped[str | None] = mapped_column(Text)
