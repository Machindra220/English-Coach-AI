"""OpenAI text, file transcription and text-to-speech (Phase 2 coaching features).

Uses the Responses API with strict structured outputs so analysis results are
always valid JSON matching our schema.
"""

import json
import logging

import httpx

from app.ai_providers.base import (
    ProviderBadRequest,
    ProviderUnavailable,
    StructuredResult,
    TextAIProvider,
)
from app.ai_providers.openai.provider import PROVIDER_ID, OpenAIRealtimeProvider
from app.core.http import request_with_retry

log = logging.getLogger("app.providers.openai.text")

SPEECH_MODEL = "gpt-4o-mini-tts"
FALLBACK_FILE_TRANSCRIPTION_MODEL = "gpt-4o-transcribe"


class OpenAITextProvider(TextAIProvider):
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
        return httpx.AsyncClient(
            base_url=self._api_base,
            timeout=timeout or self._timeout,
            headers={"Authorization": f"Bearer {api_key}"},
            transport=self._transport,
        )

    async def _send(self, client: httpx.AsyncClient, method: str, url: str, **kwargs) -> httpx.Response:
        try:
            return await request_with_retry(client, method, url, max_retries=self._max_retries, **kwargs)
        except httpx.TimeoutException as exc:
            raise ProviderUnavailable("OpenAI did not respond in time. Please try again.", provider=PROVIDER_ID) from exc
        except httpx.HTTPError as exc:
            raise ProviderUnavailable("Could not reach OpenAI. Check your internet connection.", provider=PROVIDER_ID) from exc

    # ---- structured analysis -------------------------------------------
    async def generate_json(
        self,
        api_key: str,
        *,
        model: str,
        system: str,
        user: str,
        schema_name: str,
        schema: dict,
        max_output_tokens: int = 8000,
    ) -> StructuredResult:
        body = {
            "model": model,
            "input": [
                {"role": "system", "content": system},
                {"role": "user", "content": user},
            ],
            "text": {"format": {"type": "json_schema", "name": schema_name, "schema": schema, "strict": True}},
            "max_output_tokens": max_output_tokens,
            "reasoning": {"effort": "low"},
            "store": False,
        }
        async with self._client(api_key, self._analysis_timeout) as client:
            response = await self._send(client, "POST", "/responses", json=body)
            if response.status_code == 400 and "reasoning" in response.text.lower():
                # Some models don't accept reasoning settings; retry without.
                body.pop("reasoning")
                response = await self._send(client, "POST", "/responses", json=body)
            OpenAIRealtimeProvider._raise_for_status(response, context="analysing the session")
        data = response.json()
        text, refusal = _extract_output_text(data)
        if refusal:
            raise ProviderBadRequest(f"The model declined to analyse this session: {refusal[:200]}", provider=PROVIDER_ID)
        if data.get("status") == "incomplete":
            reason = (data.get("incomplete_details") or {}).get("reason", "unknown")
            raise ProviderUnavailable(f"The analysis was cut short ({reason}). Please try again.", provider=PROVIDER_ID)
        try:
            parsed = json.loads(text)
        except (TypeError, ValueError) as exc:
            raise ProviderUnavailable("The analysis response was not valid JSON. Please try again.", provider=PROVIDER_ID) from exc
        usage = data.get("usage") or {}
        return StructuredResult(
            data=parsed,
            model=data.get("model", model),
            input_tokens=int(usage.get("input_tokens") or 0),
            cached_input_tokens=int((usage.get("input_tokens_details") or {}).get("cached_tokens") or 0),
            output_tokens=int(usage.get("output_tokens") or 0),
        )

    # ---- short recordings -> text --------------------------------------
    async def transcribe(
        self, api_key: str, *, audio: bytes, filename: str, content_type: str, model: str, language: str = "en", prompt: str | None = None
    ) -> str:
        async with self._client(api_key) as client:
            for attempt_model in (model, FALLBACK_FILE_TRANSCRIPTION_MODEL):
                data = {"model": attempt_model, "language": language, "response_format": "json"}
                if prompt:
                    data["prompt"] = prompt
                response = await self._send(
                    client, "POST", "/audio/transcriptions", data=data, files={"file": (filename, audio, content_type)}
                )
                if response.status_code == 400 and attempt_model != FALLBACK_FILE_TRANSCRIPTION_MODEL:
                    log.warning("transcription model rejected, falling back", extra={"model": attempt_model})
                    continue
                OpenAIRealtimeProvider._raise_for_status(response, context="transcribing your recording")
                break
        return str(response.json().get("text", "")).strip()

    # ---- text -> speech ------------------------------------------------
    async def synthesize_speech(self, api_key: str, *, text: str, voice: str, instructions: str | None = None) -> bytes:
        body = {"model": SPEECH_MODEL, "input": text, "voice": voice, "response_format": "mp3"}
        if instructions:
            body["instructions"] = instructions
        async with self._client(api_key) as client:
            response = await self._send(client, "POST", "/audio/speech", json=body)
            OpenAIRealtimeProvider._raise_for_status(response, context="creating the audio")
        return response.content


def _extract_output_text(data: dict) -> tuple[str, str | None]:
    if isinstance(data.get("output_text"), str):
        return data["output_text"], None
    parts: list[str] = []
    refusal = None
    for item in data.get("output") or []:
        if item.get("type") != "message":
            continue
        for content in item.get("content") or []:
            if content.get("type") == "output_text":
                parts.append(content.get("text", ""))
            elif content.get("type") == "refusal":
                refusal = content.get("refusal", "refused")
    return "".join(parts), refusal
