from fastapi import APIRouter, Depends, Query, Request, Response

from app.api.deps import current_user_id, practice_service
from app.core.errors import AppError
from app.schemas.coaching import AttemptOut, CorrectionOut, PracticeListOut, StatusIn, Variant
from app.services.practice_service import PracticeService

router = APIRouter(prefix="/practice", tags=["practice"])

ALLOWED_AUDIO = {"audio/webm": "webm", "audio/wave": "wav", "audio/ogg": "ogg", "audio/mp4": "mp4", "audio/mpeg": "mp3", "audio/wav": "wav", "audio/x-wav": "wav", "audio/m4a": "m4a", "audio/x-m4a": "m4a"}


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
    content_type = (request.headers.get("content-type") or "").split(";")[0].strip().lower()
    if content_type not in ALLOWED_AUDIO:
        raise AppError("Unsupported recording format.", code="unsupported_audio", status_code=415)
    limit = request.app.state.settings.max_practice_audio_bytes
    audio = bytearray()
    async for chunk in request.stream():
        audio.extend(chunk)
        if len(audio) > limit:
            raise AppError("Recording is too long. Keep it under about 30 seconds.", code="audio_too_large", status_code=413)
    if len(audio) < 1000:
        raise AppError("The recording is empty. Please try again.", code="empty_recording", status_code=422)
    limiter = request.app.state.practice_limiter
    limiter.check(f"practice:{user_id}")
    return await svc.attempt(
        user_id, item_id, audio=bytes(audio), filename=f"attempt.{ALLOWED_AUDIO[content_type]}", content_type=content_type, variant=variant
    )
