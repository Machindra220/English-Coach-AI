import json
from typing import Literal

from fastapi import APIRouter, Depends, Query, Request, Response
from fastapi.exceptions import RequestValidationError
from pydantic import ValidationError

from app.api.deps import current_user_id, get_runner, presentation_plan_service, presentation_service
from app.schemas.presentation import PresentationProgressOut, PresentationSessionIn, PresentationSessionListOut, PresentationSessionOut
from app.services.presentation_plan_service import PresentationPlanService
from app.services.presentation_service import PresentationService

router = APIRouter(prefix="/presentation", tags=["presentation"])


@router.post("/sessions", response_model=PresentationSessionOut, status_code=201)
async def create_session(
    request: Request,
    user_id: int = Depends(current_user_id),
    svc: PresentationService = Depends(presentation_service),
    plans: PresentationPlanService = Depends(presentation_plan_service),
    runner=Depends(get_runner),
):
    """Save the numeric summary of a camera practice session (no images or video).

    Accepts JSON from fetch() and text/plain JSON from navigator.sendBeacon() when the tab closes.
    """
    request.app.state.practice_limiter.check(f"presentation:{user_id}")
    try:
        data = PresentationSessionIn.model_validate(json.loads(await request.body() or b"null"))
    except ValidationError as exc:
        raise RequestValidationError(exc.errors(include_url=False, include_context=False)) from exc
    except ValueError as exc:
        raise RequestValidationError([{"type": "json_invalid", "loc": ("body",), "msg": "Invalid JSON", "input": None}]) from exc
    row = await svc.create(user_id, data)
    if row.practice_session_id is not None:
        report_id, ready = await plans.prepare(row)
        if report_id is not None:
            runner.enqueue(report_id)
        if ready:
            runner.enqueue_plan(row.id)
    return await svc.to_out(row)


@router.get("/sessions", response_model=PresentationSessionListOut)
async def list_sessions(
    limit: int = Query(20, ge=1, le=100),
    offset: int = Query(0, ge=0),
    user_id: int = Depends(current_user_id),
    svc: PresentationService = Depends(presentation_service),
):
    return await svc.list(user_id, limit=limit, offset=offset)


@router.get("/progress", response_model=PresentationProgressOut)
async def progress(
    mode: Literal["camera_only", "interview", "presentation", "meeting"] | None = None,
    days: int | None = Query(None, ge=1, le=3650),
    user_id: int = Depends(current_user_id),
    svc: PresentationService = Depends(presentation_service),
):
    """Body-language trends over time from the stored session numbers (no AI calls)."""
    return await svc.progress(user_id, mode=mode, days=days)


@router.get("/sessions/{session_id}", response_model=PresentationSessionOut)
async def get_session(session_id: int, user_id: int = Depends(current_user_id), svc: PresentationService = Depends(presentation_service)):
    return await svc.get(user_id, session_id)


@router.delete("/sessions/{session_id}", status_code=204)
async def delete_session(session_id: int, user_id: int = Depends(current_user_id), svc: PresentationService = Depends(presentation_service)) -> Response:
    await svc.delete(user_id, session_id)
    return Response(status_code=204)


@router.post("/sessions/{session_id}/plan", response_model=PresentationSessionOut, status_code=202)
async def retry_plan(
    session_id: int,
    user_id: int = Depends(current_user_id),
    svc: PresentationService = Depends(presentation_service),
    plans: PresentationPlanService = Depends(presentation_plan_service),
    runner=Depends(get_runner),
):
    """Write the AI improvement plan again (voice modes only)."""
    row, report_id, ready = await plans.retry(user_id, session_id)
    if report_id is not None:
        runner.enqueue(report_id)
    if ready:
        runner.enqueue_plan(row.id)
    return await svc.to_out(row)
