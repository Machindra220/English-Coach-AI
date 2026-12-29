"""English Coach AI backend entry point.

Run with:  uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
"""

import asyncio
import logging
from contextlib import asynccontextmanager
from datetime import timedelta

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.ai_providers.registry import ProviderRegistry, build_registry
from app.analysis.runner import AnalysisRunner
from app.learning.github import GitHubClient
from app.learning.runner import LearningRunner
from app.api.router import api_router
from app.core.config import Settings, get_settings
from app.core.crypto import SecretBox, derive_key
from app.core.hardening import BodySizeLimitMiddleware, CompressionMiddleware, SecurityHeadersMiddleware
from app.core.errors import register_error_handlers
from app.core.logging import configure_logging
from app.core.rate_limit import SlidingWindowLimiter
from app.db.migrate import upgrade_to_head
from app.db.session import Database
from app.services.session_service import SessionService
from app.services.auth_service import AuthService
from app.services.practice_service import prune_speech_cache
from app.core.security import SameOriginMiddleware

log = logging.getLogger("app")

TOO_MANY = "Too many requests in a short time. Please wait {retry} seconds and try again."


def create_app(settings: Settings | None = None, registry: ProviderRegistry | None = None) -> FastAPI:
    settings = settings or get_settings()
    configure_logging(settings.log_level)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        app.state.settings = settings
        app.state.box = SecretBox(settings.master_key)  # fails fast if MASTER_KEY is missing/invalid
        app.state.csrf_key = derive_key(settings.master_key, "csrf-v1")
        if settings.auto_migrate:
            await asyncio.to_thread(upgrade_to_head, settings.resolved_database_url)
        app.state.db = Database(settings.resolved_database_url)
        app.state.registry = registry or build_registry(settings)
        app.state.session_limiter = SlidingWindowLimiter(settings.session_create_limit_per_minute)
        app.state.practice_limiter = SlidingWindowLimiter(20, message=TOO_MANY)
        app.state.writing_limiter = SlidingWindowLimiter(10, message=TOO_MANY)
        app.state.write_limiter = SlidingWindowLimiter(
            settings.write_limit_per_minute, message="Too many changes in a short time. Please wait {retry} seconds and try again."
        )
        app.state.register_limiter = SlidingWindowLimiter(settings.register_limit_per_hour, window_seconds=3600)
        app.state.password_limiter = SlidingWindowLimiter(
            5, window_seconds=900, message="Too many password change attempts. Please wait {retry} seconds and try again."
        )
        app.state.analysis_runner = AnalysisRunner(app.state.db.sessionmaker, app.state.registry, app.state.box)
        app.state.learning_ask_limiter = SlidingWindowLimiter(
            settings.learning_ask_limit_per_minute, message="Too many questions in a short time. Please wait {retry} seconds and try again."
        )
        app.state.learning_repo_limiter = SlidingWindowLimiter(10, message="Too many repository checks. Please wait {retry} seconds and try again.")
        app.state.github = GitHubClient(
            api_base=settings.github_api_base, raw_base=settings.github_raw_base, max_file_bytes=settings.learning_max_repo_file_bytes
        )
        app.state.learning_runner = LearningRunner(app.state.db.sessionmaker, app.state.registry, app.state.box, settings, app.state.github)
        async with app.state.db.sessionmaker() as db:
            auth = AuthService(db, settings, app.state.registry)
            await auth.prune_sessions()
            await asyncio.to_thread(prune_speech_cache)
            if not await auth.any_login_user():
                log.warning(
                    "no account can sign in yet: run `python -m scripts.create_user` in the backend folder "
                    "(add --claim-existing to keep data from before login was added)"
                )
            recovered = await SessionService(
                db,
                app.state.registry,
                app.state.box,
                app.state.session_limiter,
                client_secret_ttl=settings.realtime_client_secret_ttl_seconds,
                stale_after=timedelta(minutes=settings.stale_session_minutes),
            ).recover_stale()
        await app.state.analysis_runner.start()
        await app.state.learning_runner.start()
        log.info("startup complete", extra={"env": settings.app_env, "recovered_sessions": recovered})
        yield
        await app.state.learning_runner.stop()
        await app.state.analysis_runner.stop()
        await app.state.db.dispose()

    # The interactive API docs list every endpoint; they are for development only.
    docs = {} if not settings.is_production else {"docs_url": None, "redoc_url": None, "openapi_url": None}
    app = FastAPI(title="English Coach AI", version="0.1.0", lifespan=lifespan, **docs)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        # Same-origin setups (the default) don't need CORS at all. A split frontend/backend setup
        # uses COOKIE_SAMESITE=none + COOKIE_SECURE=true, and then the browser must send the cookie.
        allow_credentials=settings.cookie_samesite == "none",
        allow_methods=["GET", "POST", "PUT", "DELETE"],
        allow_headers=["Content-Type", "X-CSRF-Token", "X-Time-Offset"],
    )
    # Middleware added later runs earlier: security headers -> body size limit -> CSRF/origin/write limit -> compression -> CORS.
    app.add_middleware(CompressionMiddleware)
    app.add_middleware(SameOriginMiddleware, settings=settings)
    app.add_middleware(BodySizeLimitMiddleware, settings=settings)
    app.add_middleware(SecurityHeadersMiddleware, settings=settings)
    register_error_handlers(app)
    app.include_router(api_router)
    return app


app = create_app()
