"""Recordings from the browser, read with a size limit. They stay in memory only."""

from fastapi import Request

from app.core.errors import AppError

ALLOWED_AUDIO = {
    "audio/webm": "webm", "audio/wave": "wav", "audio/ogg": "ogg", "audio/mp4": "mp4", "audio/mpeg": "mp3", "audio/wav": "wav", "audio/x-wav": "wav", "audio/m4a": "m4a",
    "audio/x-m4a": "m4a",
}


async def read_recording(request: Request, *, too_long: str) -> tuple[bytes, str, str]:
    """(audio, content type, file extension)"""
    content_type = (request.headers.get("content-type") or "").split(";")[0].strip().lower()
    if content_type not in ALLOWED_AUDIO:
        raise AppError("Unsupported recording format.", code="unsupported_audio", status_code=415)
    limit = request.app.state.settings.max_practice_audio_bytes
    audio = bytearray()
    async for chunk in request.stream():
        audio.extend(chunk)
        if len(audio) > limit:
            raise AppError(too_long, code="audio_too_large", status_code=413)
    if len(audio) < 1000:
        raise AppError("The recording is empty. Please try again.", code="empty_recording", status_code=422)
    return bytes(audio), content_type, ALLOWED_AUDIO[content_type]
