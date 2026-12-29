from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import current_user_id, get_db
from app.schemas.usage import AppUsageOut
from app.services.usage_service import app_usage

router = APIRouter(prefix="/usage", tags=["usage"])


@router.get("", response_model=AppUsageOut)
async def usage(days: int = Query(30, ge=1, le=366), user_id: int = Depends(current_user_id), db: AsyncSession = Depends(get_db)):
    return await app_usage(db, user_id, days)
