from collections.abc import AsyncIterator
from datetime import timedelta

from fastapi import Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai_providers.registry import ProviderRegistry
from app.core.config import Settings
from app.core.crypto import SecretBox
from app.core.errors import AuthenticationError
from app.core.security import read_session_token
from app.models import User
from app.services.auth_service import AuthService
from app.services.analysis_service import AnalysisService
from app.services.practice_service import PracticeService
from app.services.presentation_plan_service import PresentationPlanService
from app.services.presentation_service import PresentationService
from app.services.vocabulary_service import VocabularyService
from app.services.writing_service import WritingService
from app.services.provider_service import ProviderService
from app.services.session_service import SessionService
from app.services.settings_service import SettingsService


async def get_db(request: Request) -> AsyncIterator[AsyncSession]:
    async with request.app.state.db.sessionmaker() as session:
        yield session


def get_registry(request: Request) -> ProviderRegistry:
    return request.app.state.registry


def get_box(request: Request) -> SecretBox:
    return request.app.state.box


def get_app_settings(request: Request) -> Settings:
    return request.app.state.settings


async def current_user(request: Request, db: AsyncSession = Depends(get_db)) -> User:
    """The logged-in user, from the session cookie. Raises 401 if there is no valid login.

    Every protected route depends on this (directly or through current_user_id), so the backend
    checks the login on every request, independent of what the frontend shows.
    """
    settings: Settings = request.app.state.settings
    resolved = await AuthService(db, settings).resolve(read_session_token(request, settings))
    if resolved is None:
        raise AuthenticationError("Please sign in to continue.", code="not_authenticated")
    user, session = resolved
    request.state.user_id = user.id
    request.state.auth_session_id = session.id
    return user


async def current_user_id(user: User = Depends(current_user)) -> int:
    """The id used to scope every query to the logged-in user's own records.

    It comes only from the server-side session, never from the request body or URL.
    """
    return user.id


def auth_service(request: Request, db: AsyncSession = Depends(get_db)) -> AuthService:
    return AuthService(db, request.app.state.settings, request.app.state.registry)


def settings_service(db: AsyncSession = Depends(get_db), registry: ProviderRegistry = Depends(get_registry)) -> SettingsService:
    return SettingsService(db, registry)


def provider_service(
    db: AsyncSession = Depends(get_db),
    registry: ProviderRegistry = Depends(get_registry),
    box: SecretBox = Depends(get_box),
) -> ProviderService:
    return ProviderService(db, registry, box)


def session_service(
    request: Request,
    db: AsyncSession = Depends(get_db),
    registry: ProviderRegistry = Depends(get_registry),
    box: SecretBox = Depends(get_box),
) -> SessionService:
    s: Settings = request.app.state.settings
    return SessionService(
        db,
        registry,
        box,
        request.app.state.session_limiter,
        client_secret_ttl=s.realtime_client_secret_ttl_seconds,
        stale_after=timedelta(minutes=s.stale_session_minutes),
    )


def analysis_service(
    db: AsyncSession = Depends(get_db),
    registry: ProviderRegistry = Depends(get_registry),
    box: SecretBox = Depends(get_box),
) -> AnalysisService:
    return AnalysisService(db, registry, box)


def practice_service(
    db: AsyncSession = Depends(get_db),
    registry: ProviderRegistry = Depends(get_registry),
    box: SecretBox = Depends(get_box),
) -> PracticeService:
    return PracticeService(db, registry, box)


def vocabulary_service(
    db: AsyncSession = Depends(get_db),
    registry: ProviderRegistry = Depends(get_registry),
    box: SecretBox = Depends(get_box),
) -> VocabularyService:
    return VocabularyService(db, registry, box)


def writing_service(
    db: AsyncSession = Depends(get_db),
    registry: ProviderRegistry = Depends(get_registry),
    box: SecretBox = Depends(get_box),
) -> WritingService:
    return WritingService(db, registry, box)


def presentation_service(db: AsyncSession = Depends(get_db)) -> PresentationService:
    return PresentationService(db)


def presentation_plan_service(
    db: AsyncSession = Depends(get_db),
    registry: ProviderRegistry = Depends(get_registry),
    box: SecretBox = Depends(get_box),
) -> PresentationPlanService:
    return PresentationPlanService(db, registry, box)


def get_runner(request: Request):
    return request.app.state.analysis_runner
