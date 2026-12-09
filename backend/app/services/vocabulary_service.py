"""Vocabulary notebook (Phase 3): every better-word suggestion from your reports."""

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai_providers.registry import ProviderRegistry
from app.core.crypto import SecretBox
from app.core.errors import NotFoundError
from app.core.time import utcnow
from app.models import PracticeSession, VocabularySuggestion
from app.prompts.catalog import TOPICS_BY_KEY
from app.schemas.coaching import VocabularyItemOut, VocabularyListOut
from app.services.practice_service import PracticeService


class VocabularyService:
    def __init__(self, db: AsyncSession, registry: ProviderRegistry, box: SecretBox):
        self.db = db
        self.practice = PracticeService(db, registry, box)

    async def list(self, user_id: int, *, status: str, q: str | None, limit: int, offset: int) -> VocabularyListOut:
        scope = [VocabularySuggestion.user_id == user_id]
        if q and q.strip():
            like = f"%{q.strip().lower()}%"
            scope.append(
                func.lower(VocabularySuggestion.suggestion).like(like)
                | func.lower(VocabularySuggestion.original_phrase).like(like)
                | func.lower(VocabularySuggestion.meaning).like(like)
            )
        listed = list(scope)
        if status in ("new", "learned"):
            listed.append(VocabularySuggestion.status == status)
        stmt = (
            select(VocabularySuggestion, PracticeSession)
            .join(PracticeSession, PracticeSession.id == VocabularySuggestion.session_id)
            .where(*listed)
            .order_by(PracticeSession.started_at.desc(), VocabularySuggestion.position)
            .limit(limit)
            .offset(offset)
        )
        rows = (await self.db.execute(stmt)).all()
        total = (await self.db.execute(select(func.count()).select_from(VocabularySuggestion).where(*listed))).scalar_one()
        counts = dict(
            (
                await self.db.execute(
                    select(VocabularySuggestion.status, func.count()).where(*scope).group_by(VocabularySuggestion.status)
                )
            ).all()
        )
        items = []
        for v, s in rows:
            topic = TOPICS_BY_KEY.get(s.topic_key)
            items.append(
                VocabularyItemOut(
                    id=v.id,
                    message_id=v.message_id,
                    original_phrase=v.original_phrase,
                    suggestion=v.suggestion,
                    meaning=v.meaning,
                    example=v.example,
                    when_to_use=v.when_to_use,
                    status=v.status,
                    learned_at=v.learned_at,
                    session_id=s.id,
                    session_topic=topic.title if topic else s.topic_key,
                    session_started_at=s.started_at,
                )
            )
        return VocabularyListOut(
            items=items, total=int(total), counts={"new": int(counts.get("new", 0)), "learned": int(counts.get("learned", 0))}
        )

    async def set_status(self, user_id: int, vocab_id: int, status: str) -> VocabularySuggestion:
        v = await self._get(user_id, vocab_id)
        v.status = status
        v.learned_at = utcnow() if status == "learned" else None
        await self.db.commit()
        return v

    async def speech(self, user_id: int, vocab_id: int) -> tuple[bytes, str]:
        v = await self._get(user_id, vocab_id)
        session = await self.db.get(PracticeSession, v.session_id)
        return await self.practice.speak(user_id, session.provider, v.example or v.suggestion)

    async def _get(self, user_id: int, vocab_id: int) -> VocabularySuggestion:
        v = (
            await self.db.execute(
                select(VocabularySuggestion).where(VocabularySuggestion.id == vocab_id, VocabularySuggestion.user_id == user_id)
            )
        ).scalar_one_or_none()
        if v is None:
            raise NotFoundError("Vocabulary item not found.")
        return v
