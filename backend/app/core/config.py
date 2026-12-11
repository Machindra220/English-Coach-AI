"""Application configuration loaded from environment variables / backend/.env."""

from functools import lru_cache
from pathlib import Path

from typing import Literal

from pydantic import Field, field_validator, model_validator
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
    # Any other request body (JSON) larger than this is rejected with 413.
    max_request_bytes: int = 1_000_000
    # Changes (POST/PUT/DELETE) allowed per minute from one network address, across the whole API.
    write_limit_per_minute: int = 120

    realtime_client_secret_ttl_seconds: int = 600
    session_create_limit_per_minute: int = 6
    stale_session_minutes: int = 5

    # --- Authentication ---------------------------------------------------
    # invite: a valid invite code is needed to register (create codes with `python -m scripts.invite`)
    # open: anyone who can reach the app can register; closed: accounts only via `python -m scripts.create_user`
    registration_mode: Literal["invite", "open", "closed"] = "invite"
    # A login without "Remember me" lasts this many hours (and ends when the browser closes).
    session_hours: int = Field(default=12, ge=1, le=24 * 7)
    # A login with "Remember me" lasts this many days.
    remember_me_days: int = Field(default=30, ge=1, le=90)
    # Any login ends after this many days without using the app.
    session_idle_days: int = Field(default=7, ge=1, le=90)
    # auto: Secure cookie when the browser uses HTTPS (tunnel, production), plain cookie on http://localhost.
    cookie_secure: Literal["auto", "true", "false"] = "auto"
    cookie_samesite: Literal["lax", "strict", "none"] = "lax"
    # Temporary sign-in throttling (never a permanent lock).
    login_max_failures_per_account: int = 5
    login_max_failures_per_ip: int = 20
    login_failure_window_minutes: int = 15
    register_limit_per_hour: int = 5

    @model_validator(mode="after")
    def _production_safety(self) -> "Settings":
        if "*" in self.cors_origin_list:
            raise ValueError("CORS_ORIGINS must list exact addresses; '*' is not allowed.")
        if self.is_production:
            if self.cookie_secure == "false":
                raise ValueError("COOKIE_SECURE=false is not allowed when APP_ENV=production (HTTPS is required).")
        if self.cookie_samesite == "none" and self.cookie_secure == "false":
            raise ValueError("COOKIE_SAMESITE=none needs secure cookies (set COOKIE_SECURE=true).")
        return self

    @property
    def is_production(self) -> bool:
        return self.app_env.strip().lower() == "production"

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
