from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import current_user_id, get_db, session_service
from app.repositories.sessions import SessionRepository
from app.repositories.users import UserRepository
from app.schemas.sessions import StatsSummaryOut
from app.services.session_service import SessionService

router = APIRouter(prefix="/stats", tags=["stats"])


@router.get("/summary", response_model=StatsSummaryOut)
async def summary(
    user_id: int = Depends(current_user_id),
    db: AsyncSession = Depends(get_db),
    svc: SessionService = Depends(session_service),
):
    recent, _ = await svc.list(user_id, limit=5, offset=0)
    repo = SessionRepository(db)
    stats = await repo.stats(user_id)
    coaching = await repo.coaching_stats(user_id)
    settings = await UserRepository(db).get_settings(user_id)
    return StatsSummaryOut(
        total_sessions=stats["total"],
        completed_sessions=stats["completed"],
        total_speaking_minutes=round(stats["seconds"] / 60, 1),
        total_user_messages=stats["user_messages"],
        current_level=settings.default_level if settings else "intermediate",
        recent_sessions=recent,
        **coaching,
    )
