"""Gemini text generation (structured JSON), short-recording transcription and TTS."""

import base64
import json
import logging
import struct

import httpx

from app.ai_providers.base import ProviderBadRequest, ProviderUnavailable, StructuredResult, TextAIProvider
from app.ai_providers.gemini.provider import BUILTIN_TRANSCRIPTION, GEMINI_INFO, PROVIDER_ID, gemini_client, raise_for_status, send

log = logging.getLogger("app.providers.gemini.text")

FILE_TRANSCRIPTION_MODEL = "gemini-3.5-flash-lite"
SPEECH_MODEL = GEMINI_INFO.speech_model


class GeminiTextProvider(TextAIProvider):
    speech_media_type = "audio/wav"

    def __init__(
        self,
        *,
        api_base: str,
        timeout_seconds: float,
        max_retries: int,
        analysis_timeout_seconds: float = 120.0,
        transport: httpx.AsyncBaseTransport | None = None,
    ):
        self._api_base = api_base.rstrip("/")
        self._timeout = httpx.Timeout(timeout_seconds, connect=min(10.0, timeout_seconds))
        self._analysis_timeout = httpx.Timeout(analysis_timeout_seconds, connect=10.0)
        self._max_retries = max_retries
        self._transport = transport

    def _client(self, api_key: str, timeout: httpx.Timeout | None = None) -> httpx.AsyncClient:
        return gemini_client(self._api_base, api_key, timeout or self._timeout, self._transport)

    async def generate_json(
        self, api_key: str, *, model: str, system: str, user: str, schema_name: str, schema: dict, max_output_tokens: int = 8000
    ) -> StructuredResult:
        body = {
            "systemInstruction": {"parts": [{"text": system}]},
            "contents": [{"role": "user", "parts": [{"text": user}]}],
            "generationConfig": {
                "responseMimeType": "application/json",
                "responseJsonSchema": schema,
                "maxOutputTokens": max_output_tokens,
                "temperature": 0.2,
            },
        }
        async with self._client(api_key, self._analysis_timeout) as client:
            response = await send(client, "POST", f"/models/{model}:generateContent", max_retries=self._max_retries, json=body)
            raise_for_status(response, context=f"running {schema_name.replace('_', ' ')}")
        data = response.json()
        text, finish = _candidate_text(data)
        if finish in ("SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "RECITATION") or (data.get("promptFeedback") or {}).get("blockReason"):
            raise ProviderBadRequest("Gemini declined to process this text.", provider=PROVIDER_ID)
        if finish == "MAX_TOKENS":
            raise ProviderUnavailable("The response was cut short (max_output_tokens). Please try again.", provider=PROVIDER_ID)
        try:
            parsed = json.loads(text)
        except (TypeError, ValueError) as exc:
            raise ProviderUnavailable("Gemini's response was not valid JSON. Please try again.", provider=PROVIDER_ID) from exc
        usage = data.get("usageMetadata") or {}
        return StructuredResult(
            data=parsed,
            model=data.get("modelVersion", model),
            input_tokens=int(usage.get("promptTokenCount") or 0),
            cached_input_tokens=int(usage.get("cachedContentTokenCount") or 0),
            # Thinking tokens are billed as output.
            output_tokens=int(usage.get("candidatesTokenCount") or 0) + int(usage.get("thoughtsTokenCount") or 0),
        )

    async def transcribe(
        self, api_key: str, *, audio: bytes, filename: str, content_type: str, model: str, language: str = "en", prompt: str | None = None
    ) -> str:
        use_model = FILE_TRANSCRIPTION_MODEL if model in ("", BUILTIN_TRANSCRIPTION) else model
        instruction = (
            "Transcribe this English speech exactly as spoken, word for word. Keep grammar mistakes, repeated words and "
            "fillers. Do not correct, translate or add anything. Reply with the transcript only. "
            "If nothing intelligible is said, reply with an empty string."
        )
        if prompt:
            instruction += f" Context: {prompt}"
        body = {
            "contents": [
                {
                    "role": "user",
                    "parts": [
                        {"text": instruction},
                        {"inlineData": {"mimeType": content_type, "data": base64.b64encode(audio).decode()}},
                    ],
                }
            ],
            "generationConfig": {"temperature": 0, "maxOutputTokens": 400},
        }
        async with self._client(api_key) as client:
            response = await send(client, "POST", f"/models/{use_model}:generateContent", max_retries=self._max_retries, json=body)
            raise_for_status(response, context="transcribing your recording")
        text, _ = _candidate_text(response.json())
        return text.strip().strip('"').strip()

    async def synthesize_speech(self, api_key: str, *, text: str, voice: str, instructions: str | None = None) -> bytes:
        part: dict = {"text": text}
        if instructions:
            part["speech_metadata"] = {"style": instructions[:200]}
        body = {
            "contents": [{"role": "user", "parts": [part]}],
            "generationConfig": {"responseModalities": ["AUDIO"], "speechConfig": {"voiceConfig": {"voice": voice}}},
        }
        async with self._client(api_key) as client:
            response = await send(client, "POST", f"/models/{SPEECH_MODEL}:generateContent", max_retries=self._max_retries, json=body)
            if response.status_code == 400:
                # Older request shape (prebuiltVoiceConfig, style in the prompt).
                legacy = {
                    "contents": [{"role": "user", "parts": [{"text": f"{instructions}: {text}" if instructions else text}]}],
                    "generationConfig": {
                        "responseModalities": ["AUDIO"],
                        "speechConfig": {"voiceConfig": {"prebuiltVoiceConfig": {"voiceName": voice}}},
                    },
                }
                response = await send(client, "POST", f"/models/{SPEECH_MODEL}:generateContent", max_retries=self._max_retries, json=legacy)
            raise_for_status(response, context="creating the audio")
        data = response.json()
        for cand in data.get("candidates") or []:
            for p in (cand.get("content") or {}).get("parts") or []:
                inline = p.get("inlineData") or p.get("inline_data")
                if inline and inline.get("data"):
                    raw = base64.b64decode(inline["data"])
                    return raw if raw[:4] == b"RIFF" else pcm16_to_wav(raw, 24000)
        raise ProviderUnavailable("Gemini returned no audio.", provider=PROVIDER_ID)


def _candidate_text(data: dict) -> tuple[str, str | None]:
    candidates = data.get("candidates") or []
    if not candidates:
        return "", None
    cand = candidates[0]
    parts = (cand.get("content") or {}).get("parts") or []
    text = "".join(p.get("text", "") for p in parts if not p.get("thought"))
    return text, cand.get("finishReason")


def pcm16_to_wav(pcm: bytes, rate: int, channels: int = 1) -> bytes:
    header = b"RIFF" + struct.pack("<I", 36 + len(pcm)) + b"WAVE"
    header += b"fmt " + struct.pack("<IHHIIHH", 16, 1, channels, rate, rate * channels * 2, channels * 2, 16)
    header += b"data" + struct.pack("<I", len(pcm))
    return header + pcm
