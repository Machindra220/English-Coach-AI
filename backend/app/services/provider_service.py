import logging

from sqlalchemy.ext.asyncio import AsyncSession

from app.ai_providers.base import InsufficientPermissions, InvalidApiKey, ProviderError
from app.ai_providers.registry import ProviderRegistry
from app.core.crypto import SecretBox, key_hint
from app.core.errors import ConfigurationError, NotFoundError
from app.core.time import utcnow
from app.models import AIProviderConfiguration
from app.repositories.providers import ProviderConfigRepository
from app.repositories.users import UserRepository
from app.schemas.settings import ProviderStatusOut

log = logging.getLogger("app.providers")


def _context(user_id: int, provider: str) -> str:
    return f"user:{user_id}:provider:{provider}"


class ProviderService:
    def __init__(self, db: AsyncSession, registry: ProviderRegistry, box: SecretBox):
        self.db = db
        self.registry = registry
        self.box = box
        self.repo = ProviderConfigRepository(db)

    async def statuses(self, user_id: int) -> list[ProviderStatusOut]:
        configs = {c.provider: c for c in await self.repo.list_for_user(user_id)}
        out = []
        for info in self.registry.all_info():
            c = configs.get(info.id)
            out.append(
                ProviderStatusOut(
                    provider=info.id,
                    name=info.name,
                    configured=c is not None,
                    key_hint=c.key_hint if c else None,
                    status=c.status if c else "not_configured",
                    last_validated_at=c.last_validated_at if c else None,
                    last_error=c.last_error if c else None,
                )
            )
        return out

    async def status(self, user_id: int, provider: str) -> ProviderStatusOut:
        return next(s for s in await self.statuses(user_id) if s.provider == provider)

    async def _realtime_model(self, user_id: int, provider: str) -> str:
        settings = await UserRepository(self.db).get_settings(user_id)
        info = self.registry.get(provider).info
        if settings and settings.preferred_provider == provider:
            return settings.realtime_model
        return info.default_realtime_model

    async def save_key(self, user_id: int, provider: str, api_key: str) -> ProviderStatusOut:
        """Validate the key with the provider first; only a working key is saved."""
        api_key = api_key.strip()
        impl = self.registry.get(provider)
        await impl.validate_key(api_key, await self._realtime_model(user_id, provider))
        config = await self.repo.get(user_id, provider) or AIProviderConfiguration(user_id=user_id, provider=provider)
        config.encrypted_api_key = self.box.encrypt(api_key, _context(user_id, provider))
        config.key_hint = key_hint(api_key)
        config.status = "valid"
        config.last_validated_at = utcnow()
        config.last_error = None
        await self.repo.upsert(config)
        await self.db.commit()
        log.info("provider key saved", extra={"provider": provider, "user_id": user_id})
        return await self.status(user_id, provider)

    async def test_key(self, user_id: int, provider: str) -> ProviderStatusOut:
        config = await self.repo.get(user_id, provider)
        if config is None:
            raise NotFoundError("No API key saved for this provider.", code="not_configured")
        api_key = self.box.decrypt(config.encrypted_api_key, _context(user_id, provider))
        try:
            await self.registry.get(provider).validate_key(api_key, await self._realtime_model(user_id, provider))
        except (InvalidApiKey, InsufficientPermissions) as exc:
            config.status = "invalid"
            config.last_error = exc.message
            config.last_validated_at = utcnow()
            await self.db.commit()
            raise
        except ProviderError as exc:
            # Transient failure: keep the previous status, record the error.
            config.last_error = exc.message
            await self.db.commit()
            raise
        config.status = "valid"
        config.last_error = None
        config.last_validated_at = utcnow()
        await self.db.commit()
        return await self.status(user_id, provider)

    async def delete_key(self, user_id: int, provider: str) -> ProviderStatusOut:
        self.registry.get(provider)
        config = await self.repo.get(user_id, provider)
        if config is not None:
            await self.repo.delete(config)
            await self.db.commit()
            log.info("provider key removed", extra={"provider": provider, "user_id": user_id})
        return await self.status(user_id, provider)

    async def get_api_key(self, user_id: int, provider: str) -> str:
        config = await self.repo.get(user_id, provider)
        if config is None:
            raise ConfigurationError(
                "Add your API key in Settings before starting a practice session.", code="api_key_missing"
            )
        if config.status == "invalid":
            raise ConfigurationError(
                "Your saved API key was rejected by the provider. Update it in Settings.", code="api_key_invalid"
            )
        return self.box.decrypt(config.encrypted_api_key, _context(user_id, provider))

    async def mark_invalid(self, user_id: int, provider: str, message: str) -> None:
        config = await self.repo.get(user_id, provider)
        if config is not None:
            config.status = "invalid"
            config.last_error = message
            await self.db.commit()
