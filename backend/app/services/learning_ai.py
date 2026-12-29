"""One place for AI calls of the Learning Studio: consent, model choice, usage records, key errors."""

from dataclasses import dataclass

from sqlalchemy.ext.asyncio import AsyncSession

from app.ai_providers.base import Effort, InvalidApiKey, ProviderError, ProviderInfo, StructuredResult
from app.ai_providers.registry import ProviderRegistry
from app.core.crypto import SecretBox
from app.core.errors import AppError, NotFoundError
from app.models import LearningCollection, LearningUsage
from app.repositories.users import UserRepository
from app.services.learning_usage import text_usage
from app.services.provider_service import ProviderService


@dataclass(frozen=True)
class Access:
    """The provider the learner selected and agreed to, and the models for the two kinds of work."""

    user_id: int
    # None: only the learner's own words are sent, nothing from their material.
    collection_id: int | None
    info: ProviderInfo
    everyday_model: str
    deep_model: str

    def model(self, deep: bool) -> str:
        return self.deep_model if deep else self.everyday_model


class LearningAI:
    def __init__(self, db: AsyncSession, registry: ProviderRegistry, box: SecretBox):
        self.db = db
        self.registry = registry
        self.providers = ProviderService(db, registry, box)

    async def access(self, user_id: int, collection: LearningCollection) -> Access:
        settings = await UserRepository(self.db).get_settings(user_id)
        if settings is None:
            raise NotFoundError("Settings not found.")
        info = self.registry.get(settings.preferred_provider).info
        if collection.consent_provider != info.id:
            raise AppError(f"Allow sending passages of this material to {info.name} first.", code="consent_required", status_code=409)
        return Access(user_id, collection.id, info, info.feedback_model or settings.analysis_model, settings.analysis_model)

    async def access_without_material(self, user_id: int) -> Access:
        """For text the learner writes and sends with a click. The caller must not add passages or anything made from them."""
        settings = await UserRepository(self.db).get_settings(user_id)
        if settings is None:
            raise NotFoundError("Settings not found.")
        info = self.registry.get(settings.preferred_provider).info
        return Access(user_id, None, info, info.feedback_model or settings.analysis_model, settings.analysis_model)

    async def key(self, access: Access) -> str:
        return await self.providers.get_api_key(access.user_id, access.info.id)

    async def json(
        self,
        access: Access,
        operation: str,
        *,
        system: str,
        user: str,
        schema_name: str,
        schema: dict,
        max_output_tokens: int,
        context: str,
        deep: bool = False,
        web: bool = False,
        effort: Effort = "low",
        **refs,
    ) -> tuple[StructuredResult, LearningUsage]:
        """The result and its usage record, which is added to the open transaction. The caller commits both."""
        api_key = await self.key(access)
        await self.db.commit()  # don't hold a transaction open while the AI works
        model = access.model(deep)
        refs["collection_id"] = access.collection_id
        text = self.registry.text(access.info.id)
        request = dict(model=model, system=system, user=user, schema_name=schema_name, schema=schema, max_output_tokens=max_output_tokens, context=context)
        try:
            result = await (text.search_web(api_key, **request) if web else text.generate_json(api_key, **request, effort=effort))
        except ProviderError as exc:
            if exc.usage is not None:
                self.db.add(text_usage(access.user_id, operation, access.info.id, model, exc.usage, succeeded=False, **refs))
                await self.db.commit()
            if isinstance(exc, InvalidApiKey):
                await self.providers.mark_invalid(access.user_id, access.info.id, exc.message)
            raise
        usage = text_usage(access.user_id, operation, access.info.id, model, result, **refs)
        self.db.add(usage)
        return result, usage
