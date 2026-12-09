from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import AIProviderConfiguration


class ProviderConfigRepository:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def get(self, user_id: int, provider: str) -> AIProviderConfiguration | None:
        stmt = select(AIProviderConfiguration).where(
            AIProviderConfiguration.user_id == user_id, AIProviderConfiguration.provider == provider
        )
        return (await self.db.execute(stmt)).scalar_one_or_none()

    async def list_for_user(self, user_id: int) -> list[AIProviderConfiguration]:
        stmt = select(AIProviderConfiguration).where(AIProviderConfiguration.user_id == user_id)
        return list((await self.db.execute(stmt)).scalars())

    async def upsert(self, config: AIProviderConfiguration) -> AIProviderConfiguration:
        self.db.add(config)
        await self.db.flush()
        return config

    async def delete(self, config: AIProviderConfiguration) -> None:
        await self.db.delete(config)
        await self.db.flush()
