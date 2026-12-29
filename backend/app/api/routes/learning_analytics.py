"""Learning analytics and goals. Only the summary uses AI, and only when asked."""

from datetime import date

from fastapi import APIRouter, Depends, Query, Request, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import current_user_id, get_db, learning_analytics, learning_goals
from app.core.local_time import time_offset
from app.schemas.learning import UsageReportOut
from app.schemas.learning_analytics import AnalyticsOut, GoalIn, GoalListOut, GoalOut, GoalStatusIn, ProgressSummaryOut
from app.services.learning_analytics import LearningAnalytics
from app.services.learning_goals import LearningGoals
from app.services.learning_usage_report import usage_report

router = APIRouter(prefix="/learning", tags=["learning analytics"])


@router.get("/analytics", response_model=AnalyticsOut)
async def get_analytics(
    start: date | None = None, end: date | None = None, collection_id: int | None = Query(None, ge=1),
    user_id: int = Depends(current_user_id), analytics: LearningAnalytics = Depends(learning_analytics),
):
    """Everything is counted from saved records. No AI."""
    return await analytics.analytics(user_id, start=start, end=end, collection_id=collection_id)


@router.get("/analytics/summary", response_model=ProgressSummaryOut)
async def get_progress_summary(user_id: int = Depends(current_user_id), analytics: LearningAnalytics = Depends(learning_analytics)):
    return await analytics.summary(user_id)


@router.post("/analytics/summary", response_model=ProgressSummaryOut)
async def write_progress_summary(request: Request, user_id: int = Depends(current_user_id), analytics: LearningAnalytics = Depends(learning_analytics)):
    """One AI call."""
    request.app.state.learning_ask_limiter.check(f"ask:{user_id}")
    return await analytics.write_summary(user_id)


@router.delete("/analytics/summary", status_code=204)
async def delete_progress_summary(user_id: int = Depends(current_user_id), analytics: LearningAnalytics = Depends(learning_analytics)) -> Response:
    await analytics.delete_summary(user_id)
    return Response(status_code=204)


@router.get("/usage/report", response_model=UsageReportOut)
async def get_usage_report(
    request: Request, start: date | None = None, end: date | None = None, collection_id: int | None = Query(None, ge=1),
    user_id: int = Depends(current_user_id), db: AsyncSession = Depends(get_db),
):
    """Tokens per day, task and model, and how often saved work was used again. No AI."""
    return await usage_report(db, user_id, time_offset(request), start=start, end=end, collection_id=collection_id)


@router.get("/goals", response_model=GoalListOut)
async def list_goals(user_id: int = Depends(current_user_id), goals: LearningGoals = Depends(learning_goals)):
    return await goals.list(user_id)


@router.post("/goals", response_model=GoalOut, status_code=201)
async def create_goal(data: GoalIn, user_id: int = Depends(current_user_id), goals: LearningGoals = Depends(learning_goals)):
    return await goals.create(user_id, data)


@router.put("/goals/{goal_id}", response_model=GoalOut)
async def update_goal(goal_id: int, data: GoalIn, user_id: int = Depends(current_user_id), goals: LearningGoals = Depends(learning_goals)):
    return await goals.update(user_id, goal_id, data)


@router.put("/goals/{goal_id}/status", response_model=GoalOut)
async def set_goal_status(goal_id: int, data: GoalStatusIn, user_id: int = Depends(current_user_id), goals: LearningGoals = Depends(learning_goals)):
    return await goals.set_status(user_id, goal_id, data.status)


@router.delete("/goals/{goal_id}", status_code=204)
async def delete_goal(goal_id: int, user_id: int = Depends(current_user_id), goals: LearningGoals = Depends(learning_goals)) -> Response:
    await goals.delete(user_id, goal_id)
    return Response(status_code=204)
