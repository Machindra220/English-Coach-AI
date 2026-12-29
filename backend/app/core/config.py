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

    # --- AI Learning Studio -----------------------------------------------
    # Uploaded files are kept here (default: a "learning" folder next to the database).
    learning_storage_dir: str = ""
    learning_max_file_bytes: int = Field(default=25_000_000, ge=1_000, le=200_000_000)
    learning_max_user_bytes: int = 500_000_000
    learning_max_pages: int = 1500
    # Extracted text per file (characters).
    learning_max_text_chars: int = 5_000_000
    # A file that can't be read within this time is given up on.
    learning_extract_timeout_seconds: float = 180.0
    learning_max_repo_files: int = 300
    learning_max_repo_file_bytes: int = 200_000
    # Questions per minute for one user.
    learning_ask_limit_per_minute: int = 15
    # What one question may send to the AI provider. Raising these raises the cost of every question.
    learning_max_passages: int = Field(default=6, ge=1, le=20)
    learning_passage_token_budget: int = Field(default=3000, ge=300, le=20_000)
    learning_recent_messages: int = Field(default=4, ge=0, le=20)
    learning_history_token_budget: int = Field(default=800, ge=0, le=8_000)
    # Source text for one lesson. A longer topic is taught in several parts.
    learning_lesson_token_budget: int = Field(default=5000, ge=1000, le=30_000)
    # Days until the next revision, after each successful one.
    learning_review_days: list[int] = Field(default=[1, 3, 7, 14, 30, 60], min_length=1, max_length=20)
    # Vector length. Shorter vectors need less space; changing this means re-indexing.
    learning_embedding_dimensions: int = Field(default=512, ge=128, le=1536)
    github_api_base: str = "https://api.github.com"
    github_raw_base: str = "https://raw.githubusercontent.com"

    realtime_client_secret_ttl_seconds: int = 600
    # How much of a voice conversation the coach keeps in mind (about 13 minutes of talking for OpenAI, 8 for Gemini).
    # Every reply is charged for all of it. Beyond this the older half is dropped.
    realtime_context_tokens: int = Field(default=12_000, ge=5_000, le=100_000)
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
    def learning_dir(self) -> Path:
        if self.learning_storage_dir:
            path = Path(self.learning_storage_dir)
            return path if path.is_absolute() else BACKEND_DIR / path
        url, prefix = self.resolved_database_url, "sqlite+aiosqlite:///"
        if url.startswith(prefix) and ":memory:" not in url:
            return Path(url[len(prefix):]).parent / "learning"
        return BACKEND_DIR / "data" / "learning"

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
