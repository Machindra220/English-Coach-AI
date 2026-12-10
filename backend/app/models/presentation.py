"""AI Presentation Coach: one camera practice session.

Only derived numbers are stored (percentages, counts, durations). No video,
images or landmark streams ever reach the backend.
"""

from datetime import datetime

from sqlalchemy import DateTime, Float, ForeignKey, Index, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TimestampMixin


class PresentationSession(TimestampMixin, Base):
    __tablename__ = "presentation_sessions"
    __table_args__ = (Index("ix_presentation_sessions_user_started", "user_id", "started_at"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    scenario: Mapped[str] = mapped_column(String(40), nullable=False)
    topic: Mapped[str | None] = mapped_column(String(200))
    posture_mode: Mapped[str] = mapped_column(String(20), nullable=False)  # sitting | standing
    coach: Mapped[str] = mapped_column(String(20), nullable=False)  # male | female
    planned_duration_sec: Mapped[int] = mapped_column(Integer, nullable=False)
    duration_sec: Mapped[int] = mapped_column(Integer, nullable=False)
    analysed_sec: Mapped[float] = mapped_column(Float, nullable=False)
    end_reason: Mapped[str] = mapped_column(String(30), nullable=False)
    data_quality: Mapped[str] = mapped_column(String(20), nullable=False)  # good | limited | insufficient
    metrics_json: Mapped[str] = mapped_column(Text, nullable=False)
    highlights_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
    improvements_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
    exercises_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
    tips_shown: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    client_version: Mapped[str] = mapped_column(String(20), nullable=False)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    # Phase 2: voice modes. camera_only | interview | presentation | meeting
    mode: Mapped[str] = mapped_column(String(20), nullable=False, default="camera_only", server_default="camera_only")
    # The voice conversation recorded alongside (its transcript and communication report).
    practice_session_id: Mapped[int | None] = mapped_column(ForeignKey("practice_sessions.id", ondelete="SET NULL"), index=True)
    # AI improvement plan: none | waiting | pending | running | completed | failed | skipped
    plan_status: Mapped[str] = mapped_column(String(20), nullable=False, default="none", server_default="none")
    plan_json: Mapped[str | None] = mapped_column(Text)
    plan_error: Mapped[str | None] = mapped_column(String(500))
    plan_model: Mapped[str | None] = mapped_column(String(80))
    plan_input_tokens: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    plan_output_tokens: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    plan_cost_usd: Mapped[float | None] = mapped_column(Float)
