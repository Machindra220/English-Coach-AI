from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import User, UserSettings


class UserRepository:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def get(self, user_id: int) -> User | None:
        return await self.db.get(User, user_id)

    async def first(self) -> User | None:
        return (await self.db.execute(select(User).order_by(User.id).limit(1))).scalar_one_or_none()

    async def add(self, user: User) -> User:
        self.db.add(user)
        await self.db.flush()
        return user

    async def get_settings(self, user_id: int) -> UserSettings | None:
        return (await self.db.execute(select(UserSettings).where(UserSettings.user_id == user_id))).scalar_one_or_none()

    async def add_settings(self, settings: UserSettings) -> UserSettings:
        self.db.add(settings)
        await self.db.flush()
        return settings
