"""Reads a text with OpenAI's natural voice.

OpenAI has no speech model after 6 January 2027, only voices that answer in a live connection. So the backend opens a short
connection, asks the voice to read one text, and closes it. A live voice can change words: the transcript goes back to the
caller, who compares it with the text.
"""

import asyncio
import base64
import json
import logging

import websockets
from websockets.exceptions import InvalidStatus, WebSocketException

from app.ai_providers.base import InsufficientPermissions, InvalidApiKey, ProviderBadRequest, ProviderError, ProviderRateLimited, ProviderUnavailable, SpokenText
from app.ai_providers.wav import pcm16_to_wav

log = logging.getLogger("app.providers.openai.reader")

RATE = 24_000
# A text of one section takes at most about two minutes to say; the audio arrives faster than that.
TIMEOUT_SECONDS = 90


async def read_with_realtime(api_base: str, api_key: str, *, model: str, text: str, voice: str, instructions: str, provider: str) -> SpokenText:
    url = f"{api_base.replace('http', 'ws', 1)}/realtime?model={model}"
    try:
        async with asyncio.timeout(TIMEOUT_SECONDS):
            async with websockets.connect(url, additional_headers={"Authorization": f"Bearer {api_key}"}, max_size=8_000_000, open_timeout=15) as ws:
                return await _read(ws, model, text, voice, instructions, provider)
    except InvalidStatus as exc:
        status = exc.response.status_code
        if status == 401:
            raise InvalidApiKey("OpenAI rejected the API key. Check that it is correct and active.", provider=provider) from exc
        if status in (403, 404):
            raise InsufficientPermissions("The API key doesn't have permission for the natural voice.", provider=provider) from exc
        if status == 429:
            raise ProviderRateLimited("OpenAI rate limit reached. Wait a moment and try again.", provider=provider) from exc
        raise ProviderUnavailable("OpenAI's voice is not available right now.", provider=provider) from exc
    except (TimeoutError, OSError, WebSocketException) as exc:
        raise ProviderUnavailable("Could not get the natural voice from OpenAI.", provider=provider) from exc


async def _read(ws, model: str, text: str, voice: str, instructions: str, provider: str) -> SpokenText:
    await ws.send(
        json.dumps(
            {
                "type": "session.update",
                "session": {
                    "type": "realtime", "output_modalities": ["audio"], "instructions": instructions,
                    "audio": {"input": {"turn_detection": None}, "output": {"format": {"type": "audio/pcm", "rate": RATE}, "voice": voice}},
                },
            }
        )
    )
    await ws.send(json.dumps({"type": "conversation.item.create", "item": {"type": "message", "role": "user", "content": [{"type": "input_text", "text": text}]}}))
    await ws.send(json.dumps({"type": "response.create"}))
    audio, said = bytearray(), ""
    async for message in ws:
        event = json.loads(message)
        kind = event.get("type")
        if kind == "response.output_audio.delta":
            audio += base64.b64decode(event.get("delta") or "")
        elif kind == "response.output_audio_transcript.done":
            said += event.get("transcript") or ""
        elif kind == "error":
            detail = str((event.get("error") or {}).get("message") or "")[:300]
            raise ProviderBadRequest("OpenAI could not read this text.", provider=provider, detail=detail)
        elif kind == "response.done":
            response = event.get("response") or {}
            if response.get("status") != "completed" or not audio:
                raise ProviderError("OpenAI's voice stopped before the end of the text.", provider=provider)
            usage = response.get("usage") or {}
            out = usage.get("output_token_details") or {}
            return SpokenText(
                pcm16_to_wav(bytes(audio), RATE), "audio/wav", model, transcript=said, input_tokens=usage.get("input_tokens"), output_tokens=out.get("text_tokens"),
                audio_tokens=out.get("audio_tokens"),
            )
    raise ProviderUnavailable("The connection to OpenAI's voice was lost.", provider=provider)
