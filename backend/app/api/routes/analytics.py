from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import current_user_id, get_db
from app.schemas.analytics import AnalyticsOut
from app.services.analytics_service import AnalyticsService

router = APIRouter(prefix="/analytics", tags=["analytics"])


@router.get("", response_model=AnalyticsOut)
async def analytics(
    weeks: int = Query(12, ge=1, le=52),
    tz_offset_minutes: int = Query(0, ge=-840, le=840, description="Browser Date.getTimezoneOffset()"),
    user_id: int = Depends(current_user_id),
    db: AsyncSession = Depends(get_db),
):
    return await AnalyticsService(db).build(user_id, weeks=weeks, tz_offset_minutes=tz_offset_minutes)
