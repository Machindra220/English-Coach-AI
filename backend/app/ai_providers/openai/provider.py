"""OpenAI Realtime API integration.

Voice audio flows directly between the browser and OpenAI over WebRTC. This
class only uses the user's permanent key server-side to:
  * validate the key (GET /models) and its realtime access, and
  * mint a short-lived client secret (POST /realtime/client_secrets) with the
    coach instructions, voice and transcription settings locked in.
"""

import logging
from datetime import datetime, timezone

import httpx

from app.ai_providers.base import (
    InsufficientPermissions,
    InvalidApiKey,
    KeyValidationResult,
    ModelOption,
    ProviderBadRequest,
    ProviderCapabilities,
    ProviderError,
    ProviderInfo,
    ProviderRateLimited,
    ProviderUnavailable,
    QuotaExceeded,
    RealtimeCredentials,
    RealtimeSessionConfig,
    RealtimeVoiceProvider,
)
from app.core.http import request_with_retry

log = logging.getLogger("app.providers.openai")

PROVIDER_ID = "openai"
FALLBACK_TRANSCRIPTION_MODEL = "gpt-4o-transcribe"
# Newer transcription models take a list of languages; older ones take a single language.
_MULTI_LANGUAGE_MODELS = {"gpt-transcribe", "gpt-live-transcribe"}
_PROMPT_MODELS = {"gpt-transcribe", "gpt-live-transcribe", "gpt-4o-transcribe", "gpt-4o-mini-transcribe", "gpt-4o-mini-transcribe-2025-12-15"}
WEBRTC_CALLS_URL = "https://api.openai.com/v1/realtime/calls"

OPENAI_INFO = ProviderInfo(
    id=PROVIDER_ID,
    name="OpenAI",
    capabilities=ProviderCapabilities(realtime_voice=True, input_transcription=True, pronunciation_assessment=False),
    realtime_models=[
        ModelOption("gpt-realtime-2.1-mini", "GPT Realtime 2.1 mini", "Lower cost, good for daily practice"),
        ModelOption("gpt-realtime-2.1", "GPT Realtime 2.1", "Most natural voice and reasoning, higher cost"),
        ModelOption("gpt-realtime-mini", "GPT Realtime mini (previous)", "Older low-cost model"),
        ModelOption("gpt-realtime", "GPT Realtime (previous)", "Older flagship model"),
    ],
    transcription_models=[
        ModelOption("gpt-transcribe", "GPT Transcribe", "Newest model, better with accents and noise, low cost (recommended)"),
        ModelOption("gpt-live-transcribe", "GPT Live Transcribe", "Newest low-latency model, about 4x the cost of GPT Transcribe"),
        ModelOption("gpt-4o-transcribe", "GPT-4o Transcribe (older)", "Older model, retiring Feb 2027"),
        ModelOption("gpt-4o-mini-transcribe", "GPT-4o mini Transcribe (older)", "Older low-cost model, retiring Feb 2027"),
    ],
    voices=[ModelOption(v, v.capitalize()) for v in ("marin", "cedar", "alloy", "ash", "ballad", "coral", "echo", "sage", "shimmer", "verse")],
    default_realtime_model="gpt-realtime-2.1-mini",
    default_transcription_model="gpt-transcribe",
    default_voice="marin",
    key_help_url="https://platform.openai.com/api-keys",
    analysis_models=[
        ModelOption("gpt-6.1-terra", "GPT-6.1 Terra", "Good balance of quality and cost (recommended)"),
        ModelOption("gpt-6-luna", "GPT-6 Luna", "Cheapest; feedback may be less detailed"),
        ModelOption("gpt-6.2-sol", "GPT-6.2 Sol", "Most thorough analysis, about 4x the cost of Terra"),
    ],
    default_analysis_model="gpt-6.1-terra",
    feedback_model="gpt-6-luna",
    speech_model="gpt-4o-mini-tts",
)


class OpenAIRealtimeProvider(RealtimeVoiceProvider):
    def __init__(self, *, api_base: str, timeout_seconds: float, max_retries: int, transport: httpx.AsyncBaseTransport | None = None):
        self._api_base = api_base.rstrip("/")
        self._timeout = httpx.Timeout(timeout_seconds, connect=min(10.0, timeout_seconds))
        self._max_retries = max_retries
        self._transport = transport

    @property
    def info(self) -> ProviderInfo:
        return OPENAI_INFO

    def _client(self, api_key: str) -> httpx.AsyncClient:
        return httpx.AsyncClient(
            base_url=self._api_base,
            timeout=self._timeout,
            headers={"Authorization": f"Bearer {api_key}"},
            transport=self._transport,
        )

    async def validate_key(self, api_key: str, realtime_model: str) -> KeyValidationResult:
        async with self._client(api_key) as client:
            response = await self._send(client, "GET", "/models")
            self._raise_for_status(response, context="validating the API key")
            # Confirm realtime access by minting a minimal, very short-lived secret.
            # No conversation starts, so this does not incur realtime usage.
            response = await self._send(
                client,
                "POST",
                "/realtime/client_secrets",
                json={
                    "expires_after": {"anchor": "created_at", "seconds": 10},
                    "session": {"type": "realtime", "model": realtime_model},
                },
            )
            self._raise_for_status(response, context=f"checking Realtime access for {realtime_model}")
        return KeyValidationResult(ok=True, message=f"Key is valid and can use {realtime_model}.")

    async def create_realtime_credentials(self, api_key: str, config: RealtimeSessionConfig) -> RealtimeCredentials:
        headers = {"OpenAI-Safety-Identifier": config.safety_identifier} if config.safety_identifier else None
        # Transcription options differ between models and evolve quickly. If OpenAI rejects
        # the richer config, retry with a minimal one, then with a long-standing model, so a
        # transcription option never stops the learner from practising.
        attempts = [
            (config.transcription_model, False),
            (config.transcription_model, True),
            (FALLBACK_TRANSCRIPTION_MODEL, True),
        ]
        async with self._client(api_key) as client:
            for index, (transcription_model, minimal) in enumerate(attempts):
                payload = {
                    "expires_after": {"anchor": "created_at", "seconds": config.ttl_seconds},
                    "session": build_session_payload(config, transcription_model=transcription_model, minimal_transcription=minimal),
                }
                response = await self._send(client, "POST", "/realtime/client_secrets", json=payload, headers=headers)
                try:
                    self._raise_for_status(response, context="starting the voice session")
                    break
                except ProviderBadRequest as exc:
                    if index == len(attempts) - 1:
                        raise
                    log.warning(
                        "transcription config rejected, retrying simpler config",
                        extra={"transcription_model": transcription_model, "minimal": minimal, "detail": exc.detail},
                    )
        data = response.json()
        secret = data.get("value")
        if not secret:
            raise ProviderUnavailable("OpenAI returned no client secret.", provider=PROVIDER_ID)
        expires_at = datetime.fromtimestamp(int(data.get("expires_at", 0)), tz=timezone.utc)
        return RealtimeCredentials(
            provider=PROVIDER_ID,
            transport="openai-webrtc",
            client_secret=secret,
            expires_at=expires_at,
            connect_url=WEBRTC_CALLS_URL,
            model=(data.get("session") or {}).get("model", config.model),
            provider_session_id=(data.get("session") or {}).get("id"),
            transcription_model=transcription_model,
        )

    async def _send(self, client: httpx.AsyncClient, method: str, url: str, **kwargs) -> httpx.Response:
        try:
            return await request_with_retry(client, method, url, max_retries=self._max_retries, **kwargs)
        except httpx.TimeoutException as exc:
            raise ProviderUnavailable("OpenAI did not respond in time. Please try again.", provider=PROVIDER_ID) from exc
        except httpx.HTTPError as exc:
            raise ProviderUnavailable(
                "Could not reach OpenAI. Check your internet connection.", provider=PROVIDER_ID
            ) from exc

    @staticmethod
    def _raise_for_status(response: httpx.Response, *, context: str) -> None:
        if response.is_success:
            return
        status = response.status_code
        try:
            err = response.json().get("error") or {}
        except Exception:
            err = {}
        code = err.get("code") or ""
        detail = (err.get("message") or "")[:300]
        if status == 401:
            raise InvalidApiKey("OpenAI rejected the API key. Check that it is correct and active.", provider=PROVIDER_ID, detail=detail)
        if status == 403 or (status == 404 and "model" in detail.lower()):
            raise InsufficientPermissions(
                f"The API key doesn't have permission for this request ({context}). "
                "Check the key's project permissions and model access.",
                provider=PROVIDER_ID,
                detail=detail,
            )
        if status == 429 and code == "insufficient_quota":
            raise QuotaExceeded(
                "Your OpenAI account has no remaining credit or quota. Add billing credit at platform.openai.com.",
                provider=PROVIDER_ID,
                detail=detail,
            )
        if status == 429:
            raise ProviderRateLimited("OpenAI rate limit reached. Wait a moment and try again.", provider=PROVIDER_ID, detail=detail)
        if status in (400, 404, 422):
            raise ProviderBadRequest(f"OpenAI rejected the request while {context}: {detail or status}", provider=PROVIDER_ID, detail=detail)
        if status >= 500:
            raise ProviderUnavailable("OpenAI is temporarily unavailable. Please try again shortly.", provider=PROVIDER_ID, detail=detail)
        raise ProviderError(f"Unexpected OpenAI response ({status}) while {context}.", provider=PROVIDER_ID, detail=detail)


def build_transcription_config(config: RealtimeSessionConfig, model: str, *, minimal: bool = False) -> dict:
    transcription: dict = {"model": model}
    if minimal:
        return transcription
    if model in _MULTI_LANGUAGE_MODELS:
        transcription["languages"] = [config.language]
    else:
        transcription["language"] = config.language
    if config.transcription_prompt and model in _PROMPT_MODELS:
        transcription["prompt"] = config.transcription_prompt
    return transcription


def build_session_payload(
    config: RealtimeSessionConfig, *, transcription_model: str | None = None, minimal_transcription: bool = False
) -> dict:
    audio_input: dict = {
        "transcription": build_transcription_config(
            config, transcription_model or config.transcription_model, minimal=minimal_transcription
        ),
        # Low eagerness gives learners time to think mid-sentence (up to ~8 s) before the coach replies.
        "turn_detection": {"type": "semantic_vad", "eagerness": "low"},
    }
    if not config.auto_respond:
        # Presentation mode: keep transcribing, but let the learner talk without the coach replying
        # or being cut off; the browser sends response.create when they ask for questions.
        audio_input["turn_detection"] |= {"create_response": False, "interrupt_response": False}
    audio_input["noise_reduction"] = {"type": config.noise_reduction} if config.noise_reduction else None
    return {
        "type": "realtime",
        "model": config.model,
        "instructions": config.instructions,
        "output_modalities": ["audio"],
        "audio": {
            "input": audio_input,
            "output": {"voice": config.voice, "speed": config.speech_speed},
        },
    }
