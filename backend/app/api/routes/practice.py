from fastapi import APIRouter, Depends, Query, Request, Response

from app.api.audio import read_recording
from app.api.deps import current_user_id, practice_service
from app.schemas.coaching import AttemptOut, CorrectionOut, PracticeListOut, StatusIn, Variant
from app.services.practice_service import PracticeService

router = APIRouter(prefix="/practice", tags=["practice"])


@router.get("/items", response_model=PracticeListOut)
async def list_items(
    status: str = Query("to_practice", pattern="^(to_practice|learned|all)$"),
    session_id: int | None = None,
    category: str | None = Query(None, max_length=40),
    q: str | None = Query(None, max_length=200),
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
    user_id: int = Depends(current_user_id),
    svc: PracticeService = Depends(practice_service),
):
    return await svc.list(user_id, status=status, session_id=session_id, category=category, q=q, limit=limit, offset=offset)


@router.put("/items/{item_id}/status", response_model=CorrectionOut)
async def set_status(item_id: int, data: StatusIn, user_id: int = Depends(current_user_id), svc: PracticeService = Depends(practice_service)):
    return await svc.set_status(user_id, item_id, data.status)


@router.get("/items/{item_id}/speech")
async def speech(
    item_id: int,
    variant: Variant = "corrected",
    user_id: int = Depends(current_user_id),
    svc: PracticeService = Depends(practice_service),
) -> Response:
    audio, media_type = await svc.speech(user_id, item_id, variant)
    return Response(content=audio, media_type=media_type, headers={"Cache-Control": "private, max-age=86400"})


@router.post("/items/{item_id}/attempts", response_model=AttemptOut)
async def attempt(
    item_id: int,
    request: Request,
    variant: Variant = "corrected",
    user_id: int = Depends(current_user_id),
    svc: PracticeService = Depends(practice_service),
):
    """Body: the raw recording (e.g. audio/webm from MediaRecorder). The audio is
    transcribed and discarded; only the transcript is stored."""
    audio, content_type, extension = await read_recording(request, too_long="Recording is too long. Keep it under about 30 seconds.")
    limiter = request.app.state.practice_limiter
    limiter.check(f"practice:{user_id}")
    return await svc.attempt(
        user_id, item_id, audio=audio, filename=f"attempt.{extension}", content_type=content_type, variant=variant
    )
