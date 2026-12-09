"""Application configuration loaded from environment variables / backend/.env."""

from functools import lru_cache
from pathlib import Path

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=BACKEND_DIR / ".env", env_file_encoding="utf-8", extra="ignore"
    )

    app_env: str = "development"
    log_level: str = "INFO"
    database_url: str = f"sqlite+aiosqlite:///{(BACKEND_DIR / 'data' / 'english_coach.db').as_posix()}"
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    # Apply database migrations automatically at startup (convenient for local use).
    auto_migrate: bool = True

    master_key: str = Field(default="", repr=False)

    openai_api_base: str = "https://api.openai.com/v1"
    gemini_api_base: str = "https://generativelanguage.googleapis.com/v1beta"
    # Gemini Live WebSocket endpoint the browser connects to (ephemeral-token variant). Override only for testing.
    gemini_live_ws_url: str | None = None
    provider_timeout_seconds: float = 20.0
    provider_max_retries: int = 2
    # Session analysis can take longer than other provider calls.
    analysis_timeout_seconds: float = 120.0
    # Practice recordings: max upload size.
    max_practice_audio_bytes: int = 5_000_000

    realtime_client_secret_ttl_seconds: int = 600
    session_create_limit_per_minute: int = 6
    stale_session_minutes: int = 5

    @field_validator("realtime_client_secret_ttl_seconds")
    @classmethod
    def _ttl_range(cls, v: int) -> int:
        # OpenAI accepts 10..7200 seconds.
        if not 10 <= v <= 7200:
            raise ValueError("REALTIME_CLIENT_SECRET_TTL_SECONDS must be between 10 and 7200")
        return v

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def resolved_database_url(self) -> str:
        """Relative SQLite paths are resolved against the backend folder, so the
        database location does not depend on the current working directory."""
        url = self.database_url
        prefix = "sqlite+aiosqlite:///"
        if url.startswith(prefix) and not url.startswith(prefix + "/") and ":memory:" not in url:
            rel = url[len(prefix):]
            if not (len(rel) > 1 and rel[1] == ":"):  # not a Windows absolute path
                return prefix + (BACKEND_DIR / rel).resolve().as_posix()
        return url


@lru_cache
def get_settings() -> Settings:
    return Settings()
