from typing import Literal

from pydantic import Field

from app.schemas.common import ApiModel, UtcDatetime

LevelKey = Literal["beginner", "intermediate", "advanced"]


class SettingsOut(ApiModel):
    preferred_provider: str
    realtime_model: str
    transcription_model: str
    voice: str
    default_level: str
    default_duration_min: int
    mic_type: str
    analysis_model: str
    auto_analyze: bool
    auto_journal: bool
    store_audio: bool
    presentation_coach: str


class SettingsUpdate(ApiModel):
    preferred_provider: str | None = None
    realtime_model: str | None = Field(default=None, min_length=1, max_length=80)
    transcription_model: str | None = Field(default=None, min_length=1, max_length=80)
    voice: str | None = Field(default=None, min_length=1, max_length=40)
    default_level: LevelKey | None = None
    default_duration_min: int | None = Field(default=None, ge=1, le=60)
    mic_type: Literal["auto", "headset", "laptop", "off"] | None = None
    analysis_model: str | None = Field(default=None, min_length=1, max_length=80)
    auto_analyze: bool | None = None
    auto_journal: bool | None = None
    presentation_coach: Literal["male", "female"] | None = None


class ProviderStatusOut(ApiModel):
    provider: str
    name: str
    configured: bool
    key_hint: str | None = None
    status: Literal["valid", "invalid", "unchecked", "not_configured"]
    last_validated_at: UtcDatetime | None = None
    last_error: str | None = None


class ApiKeyIn(ApiModel):
    api_key: str = Field(min_length=20, max_length=400)
