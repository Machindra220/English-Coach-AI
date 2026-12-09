from datetime import datetime

from sqlalchemy import case, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import ConversationMessage, PracticeSession, SentenceCorrection, SessionReport, UsageRecord


class SessionRepository:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def add(self, session: PracticeSession) -> PracticeSession:
        self.db.add(session)
        await self.db.flush()
        return session

    async def get_for_user(self, session_id: int, user_id: int, *, lock: bool = False) -> PracticeSession | None:
        stmt = select(PracticeSession).where(PracticeSession.id == session_id, PracticeSession.user_id == user_id)
        if lock:
            stmt = stmt.with_for_update()
        return (await self.db.execute(stmt)).scalar_one_or_none()

    async def list_for_user(
        self, user_id: int, *, limit: int, offset: int, topic_key: str | None = None
    ) -> tuple[list[PracticeSession], int]:
        where = [PracticeSession.user_id == user_id]
        if topic_key:
            where.append(PracticeSession.topic_key == topic_key)
        total = (await self.db.execute(select(func.count()).select_from(PracticeSession).where(*where))).scalar_one()
        stmt = (
            select(PracticeSession)
            .where(*where)
            .order_by(PracticeSession.started_at.desc(), PracticeSession.id.desc())
            .limit(limit)
            .offset(offset)
        )
        return list((await self.db.execute(stmt)).scalars()), total

    async def message_counts(self, session_ids: list[int]) -> dict[int, tuple[int, int]]:
        if not session_ids:
            return {}
        stmt = (
            select(
                ConversationMessage.session_id,
                func.count(),
                func.sum(case((ConversationMessage.role == "user", 1), else_=0)),
            )
            .where(ConversationMessage.session_id.in_(session_ids))
            .group_by(ConversationMessage.session_id)
        )
        return {sid: (int(total), int(users or 0)) for sid, total, users in (await self.db.execute(stmt)).all()}

    async def messages(self, session_id: int) -> list[ConversationMessage]:
        stmt = (
            select(ConversationMessage)
            .where(ConversationMessage.session_id == session_id)
            .order_by(ConversationMessage.sequence, ConversationMessage.id)
        )
        return list((await self.db.execute(stmt)).scalars())

    async def messages_by_item_ids(self, session_id: int, item_ids: list[str]) -> dict[str, ConversationMessage]:
        stmt = select(ConversationMessage).where(
            ConversationMessage.session_id == session_id, ConversationMessage.provider_item_id.in_(item_ids)
        )
        return {m.provider_item_id: m for m in (await self.db.execute(stmt)).scalars()}

    async def max_sequence(self, session_id: int) -> int:
        stmt = select(func.coalesce(func.max(ConversationMessage.sequence), 0)).where(
            ConversationMessage.session_id == session_id
        )
        return int((await self.db.execute(stmt)).scalar_one())

    async def add_message(self, message: ConversationMessage) -> None:
        self.db.add(message)

    async def usage_records(self, session_id: int) -> list[UsageRecord]:
        stmt = select(UsageRecord).where(UsageRecord.session_id == session_id)
        return list((await self.db.execute(stmt)).scalars())

    async def usage_exists(self, session_id: int, response_id: str) -> bool:
        stmt = select(UsageRecord.id).where(
            UsageRecord.session_id == session_id, UsageRecord.provider_response_id == response_id
        )
        return (await self.db.execute(stmt)).first() is not None

    async def add_usage(self, record: UsageRecord) -> None:
        self.db.add(record)

    async def active_sessions(self, user_id: int | None = None) -> list[PracticeSession]:
        stmt = select(PracticeSession).where(PracticeSession.status == "active")
        if user_id is not None:
            stmt = stmt.where(PracticeSession.user_id == user_id)
        return list((await self.db.execute(stmt)).scalars())

    async def touch(self, session_id: int, when: datetime) -> None:
        await self.db.execute(update(PracticeSession).where(PracticeSession.id == session_id).values(last_activity_at=when))

    async def stats(self, user_id: int) -> dict:
        row = (
            await self.db.execute(
                select(
                    func.count(),
                    func.sum(case((PracticeSession.status == "completed", 1), else_=0)),
                    func.coalesce(func.sum(PracticeSession.duration_seconds), 0),
                ).where(PracticeSession.user_id == user_id)
            )
        ).one()
        user_msgs = (
            await self.db.execute(
                select(func.count())
                .select_from(ConversationMessage)
                .join(PracticeSession, PracticeSession.id == ConversationMessage.session_id)
                .where(PracticeSession.user_id == user_id, ConversationMessage.role == "user")
            )
        ).scalar_one()
        return {
            "total": int(row[0]),
            "completed": int(row[1] or 0),
            "seconds": int(row[2] or 0),
            "user_messages": int(user_msgs),
        }

    async def report_summaries(self, session_ids: list[int]) -> dict[int, tuple[str, int | None]]:
        if not session_ids:
            return {}
        stmt = select(SessionReport.session_id, SessionReport.status, SessionReport.overall_score).where(
            SessionReport.session_id.in_(session_ids)
        )
        return {sid: (status, score) for sid, status, score in (await self.db.execute(stmt)).all()}

    async def coaching_stats(self, user_id: int) -> dict:
        recent = (
            select(SessionReport.grammar_score, SessionReport.vocabulary_score, SessionReport.fluency_score)
            .where(SessionReport.user_id == user_id, SessionReport.status == "completed")
            .order_by(SessionReport.completed_at.desc())
            .limit(10)
            .subquery()
        )
        avg = (
            await self.db.execute(
                select(func.avg(recent.c.grammar_score), func.avg(recent.c.vocabulary_score), func.avg(recent.c.fluency_score))
            )
        ).one()
        analysed = (
            await self.db.execute(
                select(func.count()).select_from(SessionReport).where(SessionReport.user_id == user_id, SessionReport.status == "completed")
            )
        ).scalar_one()
        status_counts = dict(
            (
                await self.db.execute(
                    select(SentenceCorrection.status, func.count())
                    .where(SentenceCorrection.user_id == user_id)
                    .group_by(SentenceCorrection.status)
                )
            ).all()
        )
        r = lambda v: round(v) if v is not None else None  # noqa: E731
        return {
            "analysed_sessions": int(analysed),
            "avg_grammar_score": r(avg[0]),
            "avg_vocabulary_score": r(avg[1]),
            "avg_fluency_score": r(avg[2]),
            "sentences_to_practice": int(status_counts.get("to_practice", 0)),
            "sentences_learned": int(status_counts.get("learned", 0)),
        }
