"""Google Gemini Live API integration (Phase 4).

The browser talks to Gemini Live over a WebSocket. The user's permanent key stays on
the server, which only:
  * validates the key (GET /models), and
  * mints a single-use ephemeral token (POST /auth_tokens) with the model, voice,
    coach instructions and transcription settings locked in (liveConnectConstraints).
"""

import logging
from datetime import datetime, timedelta, timezone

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
from app.core.time import utcnow

log = logging.getLogger("app.providers.gemini")

PROVIDER_ID = "gemini"
BUILTIN_TRANSCRIPTION = "gemini-live-builtin"
LIVE_WS_URL = (
    "wss://generativelanguage.googleapis.com/ws/"
    "google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained"
)

GEMINI_INFO = ProviderInfo(
    id=PROVIDER_ID,
    name="Google Gemini",
    capabilities=ProviderCapabilities(realtime_voice=True, input_transcription=True, pronunciation_assessment=False),
    realtime_models=[
        ModelOption("gemini-4-live", "Gemini 4 Live", "Newest real-time voice model (recommended)"),
        ModelOption("gemini-3.8-live", "Gemini 3.8 Live (previous)", "Older real-time model, same price"),
    ],
    transcription_models=[
        ModelOption(BUILTIN_TRANSCRIPTION, "Gemini built-in transcription", "Gemini Live transcribes your speech itself"),
    ],
    voices=[
        ModelOption(v, v, d)
        for v, d in (
            ("Kore", "Firm, clear"),
            ("Puck", "Upbeat"),
            ("Aoede", "Breezy"),
            ("Charon", "Informative"),
            ("Leda", "Youthful"),
            ("Orus", "Firm"),
            ("Zephyr", "Bright"),
            ("Achird", "Friendly"),
            ("Sulafat", "Warm"),
            ("Iapetus", "Clear"),
        )
    ],
    default_realtime_model="gemini-4-live",
    default_transcription_model=BUILTIN_TRANSCRIPTION,
    default_voice="Kore",
    key_help_url="https://aistudio.google.com/app/apikey",
    analysis_models=[
        ModelOption("gemini-3.5-flash-lite", "Gemini 3.5 Flash-Lite", "Low cost, good for reports (recommended)"),
        ModelOption("gemini-2.5-flash-lite", "Gemini 2.5 Flash-Lite", "Cheapest; feedback may be less detailed"),
        ModelOption("gemini-3.8-flash", "Gemini 3.8 Flash", "More thorough; price rises on 1 Jan 2027"),
    ],
    default_analysis_model="gemini-3.5-flash-lite",
    feedback_model="gemini-2.5-flash-lite",
    speech_model="gemini-3.8-flash-lite-tts",
    embedding_model="gemini-embedding-001",
)


class GeminiLiveProvider(RealtimeVoiceProvider):
    def __init__(
        self,
        *,
        api_base: str,
        timeout_seconds: float,
        max_retries: int,
        transport: httpx.AsyncBaseTransport | None = None,
        live_ws_url: str | None = None,
    ):
        self._api_base = api_base.rstrip("/")
        self._live_ws_url = live_ws_url or LIVE_WS_URL
        self._timeout = httpx.Timeout(timeout_seconds, connect=min(10.0, timeout_seconds))
        self._max_retries = max_retries
        self._transport = transport

    @property
    def info(self) -> ProviderInfo:
        return GEMINI_INFO

    def _client(self, api_key: str, timeout: httpx.Timeout | None = None) -> httpx.AsyncClient:
        return gemini_client(self._api_base, api_key, timeout or self._timeout, self._transport)

    async def validate_key(self, api_key: str, realtime_model: str) -> KeyValidationResult:
        async with self._client(api_key) as client:
            response = await send(client, "GET", "/models", max_retries=self._max_retries, params={"pageSize": 50})
            raise_for_status(response, context="validating the API key")
            # Minting a token proves the key may use the Live API, without starting a session.
            response = await send(
                client, "POST", "/auth_tokens", max_retries=self._max_retries, json=_token_body(realtime_model, None, minutes=1)
            )
            raise_for_status(response, context=f"checking Live API access for {realtime_model}")
        return KeyValidationResult(ok=True, message=f"Key is valid and can use {realtime_model}.")

    async def create_realtime_credentials(self, api_key: str, config: RealtimeSessionConfig) -> RealtimeCredentials:
        setup = build_live_setup(config)
        minutes = max(1, round(config.ttl_seconds / 60))
        async with self._client(api_key) as client:
            response = await send(
                client, "POST", "/auth_tokens", max_retries=self._max_retries, json=_token_body(config.model, setup, minutes=minutes)
            )
            raise_for_status(response, context="starting the voice session")
        data = response.json()
        token = data.get("name")
        if not token:
            raise ProviderUnavailable("Gemini returned no session token.", provider=PROVIDER_ID)
        expires = _parse_time(data.get("newSessionExpireTime")) or (utcnow() + timedelta(minutes=minutes))
        return RealtimeCredentials(
            provider=PROVIDER_ID,
            transport="gemini-live-ws",
            client_secret=token,
            expires_at=expires,
            connect_url=self._live_ws_url,
            model=config.model,
            transcription_model=BUILTIN_TRANSCRIPTION,
            setup=setup,
        )


def build_live_setup(config: RealtimeSessionConfig) -> dict:
    """The BidiGenerateContentSetup message (also locked into the ephemeral token)."""
    return {
        "model": f"models/{config.model}",
        "generationConfig": {
            "responseModalities": ["AUDIO"],
            "speechConfig": {"voiceConfig": {"prebuiltVoiceConfig": {"voiceName": config.voice}}, "languageCode": "en-US"},
        },
        "systemInstruction": {"parts": [{"text": config.instructions}]},
        "inputAudioTranscription": {},
        "outputAudioTranscription": {},
        "realtimeInputConfig": {
            "automaticActivityDetection": {
                # Learners pause to think; don't end their turn too eagerly.
                "endOfSpeechSensitivity": "END_SENSITIVITY_LOW",
                "silenceDurationMs": 900,
                "prefixPaddingMs": 300,
            },
            "activityHandling": "START_OF_ACTIVITY_INTERRUPTS",
        },
        # A Live connection lasts about 10 minutes and audio context about 15. Compression keeps long
        # practice sessions going, and resumption lets the browser reconnect when Google asks it to.
        # Google charges the whole context again on every turn, so a small window also keeps the price of a turn flat.
        "contextWindowCompression": {"triggerTokens": config.context_tokens, "slidingWindow": {"targetTokens": config.context_tokens // 2}},
        "sessionResumption": {},
    }


def _token_body(model: str, setup: dict | None, *, minutes: int) -> dict:
    now = datetime.now(timezone.utc)
    body: dict = {
        "uses": 1,
        # The session must start within `minutes`; the token then stays usable for reconnects
        # (session resumption) for up to 75 minutes, longer than the 60-minute maximum session.
        "expireTime": _fmt(now + timedelta(minutes=75 if setup else minutes)),
        "newSessionExpireTime": _fmt(now + timedelta(minutes=min(minutes, 10))),
    }
    constraints: dict = {"model": f"models/{model}"}
    if setup:
        constraints["config"] = {k: v for k, v in setup.items() if k != "model"}
    body["liveConnectConstraints"] = constraints
    return body


def _fmt(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _parse_time(value: str | None) -> datetime | None:
    if not value:
        return None
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None


# ---- shared HTTP helpers for all Gemini calls ------------------------------

def gemini_client(api_base: str, api_key: str, timeout: httpx.Timeout, transport=None) -> httpx.AsyncClient:
    # The key goes in a header (never the URL), so it can't end up in access logs.
    return httpx.AsyncClient(base_url=api_base, timeout=timeout, headers={"x-goog-api-key": api_key}, transport=transport)


async def send(client: httpx.AsyncClient, method: str, url: str, *, max_retries: int, **kwargs) -> httpx.Response:
    try:
        return await request_with_retry(client, method, url, max_retries=max_retries, **kwargs)
    except httpx.TimeoutException as exc:
        raise ProviderUnavailable("Gemini did not respond in time. Please try again.", provider=PROVIDER_ID) from exc
    except httpx.HTTPError as exc:
        raise ProviderUnavailable("Could not reach Google Gemini. Check your internet connection.", provider=PROVIDER_ID) from exc


def raise_for_status(response: httpx.Response, *, context: str) -> None:
    if response.is_success:
        return
    status = response.status_code
    try:
        err = response.json().get("error") or {}
    except Exception:
        err = {}
    reason = str(err.get("status") or "")
    detail = str(err.get("message") or "")[:300]
    lowered = detail.lower()
    if status == 400 and ("api key not valid" in lowered or "api_key_invalid" in lowered):
        raise InvalidApiKey("Google rejected the API key. Check that it is correct and active.", provider=PROVIDER_ID, detail=detail)
    if status in (401,):
        raise InvalidApiKey("Google rejected the API key. Check that it is correct and active.", provider=PROVIDER_ID, detail=detail)
    if status == 403:
        raise InsufficientPermissions(
            f"The API key doesn't have permission for this request ({context}). "
            "Check that the Generative Language API is enabled for the key's project.",
            provider=PROVIDER_ID,
            detail=detail,
        )
    if status == 429 and ("quota" in lowered or reason == "RESOURCE_EXHAUSTED" and "billing" in lowered):
        raise QuotaExceeded(
            "Your Gemini quota is used up (free-tier limit or billing). Check usage at aistudio.google.com.",
            provider=PROVIDER_ID,
            detail=detail,
        )
    if status == 429:
        raise ProviderRateLimited("Gemini rate limit reached. Wait a moment and try again.", provider=PROVIDER_ID, detail=detail)
    if status == 404 and "model" in lowered:
        raise InsufficientPermissions(
            f"This Gemini model isn't available to your key ({context}). Choose another model in Settings.",
            provider=PROVIDER_ID,
            detail=detail,
        )
    if status in (400, 404, 422):
        raise ProviderBadRequest(f"Gemini rejected the request while {context}: {detail or status}", provider=PROVIDER_ID, detail=detail)
    if status >= 500:
        raise ProviderUnavailable("Google Gemini is temporarily unavailable. Please try again shortly.", provider=PROVIDER_ID, detail=detail)
    raise ProviderError(f"Unexpected Gemini response ({status}) while {context}.", provider=PROVIDER_ID, detail=detail)
