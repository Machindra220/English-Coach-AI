from sqlalchemy.ext.asyncio import AsyncSession

from app.ai_providers.registry import ProviderRegistry
from app.core.errors import AppError, NotFoundError
from app.models import User, UserSettings
from app.repositories.users import UserRepository
from app.schemas.settings import SettingsUpdate

DEFAULT_USER_NAME = "Learner"


async def ensure_default_user(db: AsyncSession, registry: ProviderRegistry) -> User:
    """Phase 1 runs as a single local user. The schema already supports many users."""
    repo = UserRepository(db)
    user = await repo.first()
    if user is None:
        user = await repo.add(User(display_name=DEFAULT_USER_NAME, english_level="intermediate"))
    if await repo.get_settings(user.id) is None:
        info = registry.get("openai").info
        await repo.add_settings(
            UserSettings(
                user_id=user.id,
                preferred_provider=info.id,
                realtime_model=info.default_realtime_model,
                transcription_model=info.default_transcription_model,
                voice=info.default_voice,
                default_level="intermediate",
                default_duration_min=10,
                mic_type="laptop",
                analysis_model=info.default_analysis_model,
                auto_analyze=True,
                store_audio=False,
                presentation_coach="female",
            )
        )
    await db.commit()
    return user


class SettingsService:
    def __init__(self, db: AsyncSession, registry: ProviderRegistry):
        self.db = db
        self.registry = registry
        self.users = UserRepository(db)

    async def get(self, user_id: int) -> UserSettings:
        settings = await self.users.get_settings(user_id)
        if settings is None:
            raise NotFoundError("Settings not found.")
        return settings

    async def update(self, user_id: int, data: SettingsUpdate) -> UserSettings:
        settings = await self.get(user_id)
        changes = data.model_dump(exclude_unset=True, exclude_none=True)
        provider_id = changes.get("preferred_provider", settings.preferred_provider)
        info = self.registry.get(provider_id).info

        if "preferred_provider" in changes and changes["preferred_provider"] != settings.preferred_provider:
            # Switching provider resets provider-specific choices to that provider's defaults.
            changes.setdefault("realtime_model", info.default_realtime_model)
            changes.setdefault("transcription_model", info.default_transcription_model)
            changes.setdefault("voice", info.default_voice)
            changes.setdefault("analysis_model", info.default_analysis_model)

        _check_choice(changes.get("realtime_model"), [m.id for m in info.realtime_models], "realtime model")
        _check_choice(changes.get("transcription_model"), [m.id for m in info.transcription_models], "transcription model")
        _check_choice(changes.get("voice"), [v.id for v in info.voices], "voice")
        _check_choice(changes.get("analysis_model"), [m.id for m in info.analysis_models], "analysis model")

        for key, value in changes.items():
            setattr(settings, key, value)
        if "default_level" in changes:
            user = await self.users.get(user_id)
            if user:
                user.english_level = changes["default_level"]
        await self.db.commit()
        await self.db.refresh(settings)
        return settings


def _check_choice(value: str | None, allowed: list[str], label: str) -> None:
    if value is not None and value not in allowed:
        raise AppError(f"Unsupported {label}: {value}", code="invalid_setting", status_code=422)
