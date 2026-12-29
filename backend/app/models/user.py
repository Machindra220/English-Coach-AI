from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin


class User(TimestampMixin, Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    display_name: Mapped[str] = mapped_column(String(120), nullable=False)
    english_level: Mapped[str] = mapped_column(String(20), nullable=False, default="intermediate")
    # Login. Stored lower-case. Empty only for the pre-login local user until it is claimed
    # with `python -m scripts.create_user --claim-existing`; a user without a password cannot log in.
    email: Mapped[str | None] = mapped_column(String(254), unique=True)
    password_hash: Mapped[str | None] = mapped_column(String(255))
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="1")
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    password_changed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    settings: Mapped["UserSettings"] = relationship(back_populates="user", uselist=False, lazy="raise")


class UserSettings(TimestampMixin, Base):
    __tablename__ = "user_settings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), unique=True, nullable=False)
    preferred_provider: Mapped[str] = mapped_column(String(30), nullable=False, default="openai")
    realtime_model: Mapped[str] = mapped_column(String(80), nullable=False)
    transcription_model: Mapped[str] = mapped_column(String(80), nullable=False)
    voice: Mapped[str] = mapped_column(String(40), nullable=False)
    default_level: Mapped[str] = mapped_column(String(20), nullable=False, default="intermediate")
    default_duration_min: Mapped[int] = mapped_column(Integer, nullable=False, default=10)
    # auto | headset | laptop | off: which noise reduction the voice session uses. "auto" goes by the connected microphone.
    mic_type: Mapped[str] = mapped_column(String(20), nullable=False, default="auto", server_default="laptop")
    # Phase 2: session analysis
    analysis_model: Mapped[str] = mapped_column(String(80), nullable=False, default="gpt-6.1-terra", server_default="gpt-6.1-terra")
    auto_analyze: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="1")
    # AI Learning Studio: write a journal entry when a topic, quiz, task or revision is finished.
    auto_journal: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="1")
    # The provider the learner agreed to send recordings of their explanations to. Empty: not agreed.
    voice_consent_provider: Mapped[str | None] = mapped_column(String(30))
    # The last AI summary of the learning progress, with its date and what it was made from.
    learning_summary_json: Mapped[str | None] = mapped_column(Text)
    store_audio: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    # AI Presentation Coach: which illustrated coach demonstrates body language.
    presentation_coach: Mapped[str] = mapped_column(String(20), nullable=False, default="female", server_default="female")

    user: Mapped[User] = relationship(back_populates="settings", lazy="raise")
