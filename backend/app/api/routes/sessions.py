import json

from fastapi import APIRouter, Depends, Query, Request, Response
from pydantic import ValidationError

from app.api.deps import analysis_service, current_user_id, get_runner, learning_voice, presentation_plan_service, session_service
from app.schemas.coaching import ReportOut
from app.services.analysis_service import AnalysisService
from app.core.errors import AppError
from app.schemas.sessions import (
    MessagesBatchIn,
    RealtimeConnectionOut,
    SessionCreate,
    SessionDetailOut,
    SessionEndIn,
    SessionListOut,
    SessionReconnect,
    SessionStartOut,
    UsageIn,
)
from app.services.learning_voice import LearningVoice
from app.services.presentation_plan_service import PresentationPlanService
from app.services.session_service import SessionService

router = APIRouter(prefix="/sessions", tags=["sessions"])


@router.post("", response_model=SessionStartOut, status_code=201)
async def start_session(
    data: SessionCreate,
    response: Response,
    user_id: int = Depends(current_user_id),
    svc: SessionService = Depends(session_service),
    voice: LearningVoice = Depends(learning_voice),
):
    # The response carries a short-lived credential: never cache it.
    response.headers["Cache-Control"] = "no-store"
    if data.learning is None:
        return await svc.start(user_id, data)
    started = await svc.start(user_id, data, await voice.live_brief(user_id, data.learning.voice_session_id))
    await voice.link_live(user_id, data.learning.voice_session_id, started.session.id)
    return started


@router.post("/{session_id}/reconnect", response_model=RealtimeConnectionOut)
async def reconnect_session(
    session_id: int,
    data: SessionReconnect,
    response: Response,
    user_id: int = Depends(current_user_id),
    svc: SessionService = Depends(session_service),
    voice: LearningVoice = Depends(learning_voice),
):
    """A new voice connection for a running session, after the old one was lost."""
    response.headers["Cache-Control"] = "no-store"
    brief = await voice.live_brief(user_id, data.learning.voice_session_id) if data.learning else None
    return await svc.reconnect(user_id, session_id, data, brief)


@router.get("", response_model=SessionListOut)
async def list_sessions(
    limit: int = Query(20, ge=1, le=100),
    offset: int = Query(0, ge=0),
    topic_key: str | None = Query(None, max_length=60),
    user_id: int = Depends(current_user_id),
    svc: SessionService = Depends(session_service),
):
    items, total = await svc.list(user_id, limit=limit, offset=offset, topic_key=topic_key)
    return SessionListOut(items=items, total=total)


@router.get("/{session_id}", response_model=SessionDetailOut)
async def get_session(session_id: int, user_id: int = Depends(current_user_id), svc: SessionService = Depends(session_service)):
    return await svc.detail(user_id, session_id)


@router.post("/{session_id}/messages")
async def add_messages(
    session_id: int,
    data: MessagesBatchIn,
    user_id: int = Depends(current_user_id),
    svc: SessionService = Depends(session_service),
) -> dict:
    return {"saved": await svc.add_messages(user_id, session_id, data)}


@router.post("/{session_id}/usage", status_code=204)
async def add_usage(
    session_id: int, data: UsageIn, user_id: int = Depends(current_user_id), svc: SessionService = Depends(session_service)
) -> Response:
    await svc.add_usage(user_id, session_id, data)
    return Response(status_code=204)


@router.post("/{session_id}/heartbeat", status_code=204)
async def heartbeat(session_id: int, user_id: int = Depends(current_user_id), svc: SessionService = Depends(session_service)) -> Response:
    await svc.heartbeat(user_id, session_id)
    return Response(status_code=204)


@router.post("/{session_id}/end", response_model=SessionDetailOut)
async def end_session(
    session_id: int,
    request: Request,
    user_id: int = Depends(current_user_id),
    svc: SessionService = Depends(session_service),
    analysis: AnalysisService = Depends(analysis_service),
    plans: PresentationPlanService = Depends(presentation_plan_service),
    runner=Depends(get_runner),
):
    # Accepts JSON from fetch() and text/plain from navigator.sendBeacon() on tab close.
    body = await request.body()
    try:
        data = SessionEndIn.model_validate(json.loads(body) if body else {})
    except (ValueError, ValidationError) as exc:
        raise AppError("Invalid end-session request.", code="invalid_request", status_code=422) from exc
    detail = await svc.end(user_id, session_id, data)
    if detail.user_message_count > 0:
        try:
            report = await analysis.auto_request(user_id, session_id)
        except AppError:
            report = None
        if report is not None and report.status == "pending":
            runner.enqueue(report.id)
    # A Presentation Coach practice saved before its voice conversation closed can continue now.
    reports, plan_ids = await plans.on_voice_end(session_id)
    for report_id in reports:
        runner.enqueue(report_id)
    for pres_id in plan_ids:
        runner.enqueue_plan(pres_id)
    return detail


@router.get("/{session_id}/report", response_model=ReportOut | None)
async def get_report(
    session_id: int, user_id: int = Depends(current_user_id), analysis: AnalysisService = Depends(analysis_service)
):
    return await analysis.get(user_id, session_id)


@router.post("/{session_id}/report", response_model=ReportOut, status_code=202)
async def request_report(
    session_id: int,
    request: Request,
    force: bool = Query(False, description="Re-run analysis even if a report exists"),
    user_id: int = Depends(current_user_id),
    analysis: AnalysisService = Depends(analysis_service),
    runner=Depends(get_runner),
):
    request.app.state.writing_limiter.check(f"report:{user_id}")
    report = await analysis.request(user_id, session_id, force=force)
    if report.status == "pending":
        runner.enqueue(report.id)
    return await analysis.to_out(report)
