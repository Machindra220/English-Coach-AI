"""Learning by voice. Every route needs a login (router-level) and works only on the user's own records."""

from fastapi import APIRouter, Depends, Query, Request, Response

from app.api.audio import read_recording
from app.api.deps import current_user_id, learning_voice
from app.schemas.journal import EntryOut
from app.schemas.learning_voice import (
    ClipOut,
    ExplanationIn,
    ModelAnswerOut,
    ReadIn,
    TeachbackListOut,
    TeachbackOut,
    VoiceConsentIn,
    VoiceOverviewOut,
    VoiceSessionIn,
    VoiceSessionOut,
    VoiceSessionUpdate,
    VoiceStatusOut,
)
from app.services.learning_voice import LearningVoice

router = APIRouter(prefix="/learning", tags=["learning by voice"])


@router.get("/voice", response_model=VoiceOverviewOut)
async def overview(user_id: int = Depends(current_user_id), svc: LearningVoice = Depends(learning_voice)):
    """Unfinished sessions and the last explanations."""
    return await svc.overview(user_id)


@router.get("/voice/status", response_model=VoiceStatusOut)
async def status(user_id: int = Depends(current_user_id), svc: LearningVoice = Depends(learning_voice)):
    return await svc.status(user_id)


@router.put("/voice/consent", response_model=VoiceStatusOut)
async def consent(data: VoiceConsentIn, user_id: int = Depends(current_user_id), svc: LearningVoice = Depends(learning_voice)):
    """Allow, or stop, sending recordings to the selected provider so they can be written down."""
    return await svc.consent(user_id, data.allow)


@router.post("/voice/sessions", response_model=VoiceSessionOut)
async def start_session(data: VoiceSessionIn, user_id: int = Depends(current_user_id), svc: LearningVoice = Depends(learning_voice)):
    """Start, or continue where the learner stopped. No AI."""
    return await svc.start(user_id, data)


@router.put("/voice/sessions/{voice_session_id}", response_model=VoiceSessionOut)
async def update_session(voice_session_id: int, data: VoiceSessionUpdate, user_id: int = Depends(current_user_id), svc: LearningVoice = Depends(learning_voice)):
    return await svc.update(user_id, voice_session_id, data)


@router.delete("/voice/sessions/{voice_session_id}", status_code=204)
async def delete_session(voice_session_id: int, user_id: int = Depends(current_user_id), svc: LearningVoice = Depends(learning_voice)) -> Response:
    await svc.delete_session(user_id, voice_session_id)
    return Response(status_code=204)


@router.post("/voice/sessions/{voice_session_id}/clips", response_model=ClipOut)
async def add_clip(
    voice_session_id: int,
    request: Request,
    clip_id: str = Query(min_length=8, max_length=64, pattern=r"^[A-Za-z0-9-]+$"),
    seconds: float = Query(gt=0, le=900, description="Length of the recording as measured by the browser"),
    user_id: int = Depends(current_user_id),
    svc: LearningVoice = Depends(learning_voice),
):
    """Body: one raw recording. It is written down and then discarded; only the text is stored."""
    audio, content_type, extension = await read_recording(request, too_long="This recording is too long. Stop earlier and record the rest as a second part.")
    request.app.state.practice_limiter.check(f"practice:{user_id}")
    return await svc.add_clip(user_id, voice_session_id, clip_id=clip_id, audio=audio, filename=f"recording.{extension}", content_type=content_type, seconds=seconds)


@router.post("/voice/sessions/{voice_session_id}/check", response_model=TeachbackOut)
async def check_explanation(
    voice_session_id: int, data: ExplanationIn, request: Request, user_id: int = Depends(current_user_id), svc: LearningVoice = Depends(learning_voice)
):
    """Compare the explanation with the topic in one AI call."""
    request.app.state.learning_ask_limiter.check(f"ask:{user_id}")
    return await svc.check(user_id, voice_session_id, data.transcript)


@router.get("/topics/{topic_id}/teachbacks", response_model=TeachbackListOut)
async def history(topic_id: int, user_id: int = Depends(current_user_id), svc: LearningVoice = Depends(learning_voice)):
    return TeachbackListOut(items=await svc.history(user_id, topic_id))


@router.post("/teachbacks/{teachback_id}/answer", response_model=ModelAnswerOut)
async def model_answer(teachback_id: int, user_id: int = Depends(current_user_id), svc: LearningVoice = Depends(learning_voice)):
    """A complete explanation from the saved lesson. No AI."""
    return await svc.model_answer(user_id, teachback_id)


@router.post("/teachbacks/{teachback_id}/journal", response_model=EntryOut)
async def to_journal(teachback_id: int, user_id: int = Depends(current_user_id), svc: LearningVoice = Depends(learning_voice)):
    """Prepare a journal entry as a draft. No AI."""
    return await svc.to_journal(user_id, teachback_id)


@router.delete("/teachbacks/{teachback_id}/transcript", status_code=204)
async def forget_transcript(teachback_id: int, user_id: int = Depends(current_user_id), svc: LearningVoice = Depends(learning_voice)) -> Response:
    await svc.forget_transcript(user_id, teachback_id)
    return Response(status_code=204)


@router.post("/voice/speech")
async def speech(data: ReadIn, request: Request, user_id: int = Depends(current_user_id), svc: LearningVoice = Depends(learning_voice)) -> Response:
    """A section of a lesson in the provider's natural voice (paid, kept on this computer)."""
    request.app.state.practice_limiter.check(f"practice:{user_id}")
    audio, media_type = await svc.read(user_id, data.topic_id, data.text)
    return Response(content=audio, media_type=media_type)
