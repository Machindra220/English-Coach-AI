"""Provider-independent interfaces for AI integrations.

The rest of the application depends only on these types. Adding a provider
(e.g. Gemini Live in Phase 4) means implementing these interfaces and
registering the implementation in `registry.py`.
"""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from datetime import datetime
from typing import Literal


class ProviderError(Exception):
    """Normalized provider failure. `code` is stable and shown to the UI."""

    code = "provider_error"
    http_status = 502

    def __init__(self, message: str, *, provider: str, detail: str | None = None):
        super().__init__(message)
        self.message = message
        self.provider = provider
        self.detail = detail
        # Tokens the provider reported for a call that failed after it ran (e.g. a cut-off answer).
        self.usage: StructuredResult | None = None


class InvalidApiKey(ProviderError):
    code = "invalid_api_key"
    http_status = 400


class InsufficientPermissions(ProviderError):
    code = "insufficient_permissions"
    http_status = 400


class QuotaExceeded(ProviderError):
    code = "quota_exceeded"
    http_status = 402


class ProviderRateLimited(ProviderError):
    code = "provider_rate_limited"
    http_status = 429


class ProviderUnavailable(ProviderError):
    code = "provider_unavailable"
    http_status = 503


class ProviderBadRequest(ProviderError):
    code = "provider_bad_request"
    http_status = 400


@dataclass(frozen=True)
class ModelOption:
    id: str
    label: str
    description: str = ""


@dataclass(frozen=True)
class ProviderCapabilities:
    realtime_voice: bool
    input_transcription: bool
    pronunciation_assessment: bool = False


@dataclass(frozen=True)
class ProviderInfo:
    id: str
    name: str
    capabilities: ProviderCapabilities
    realtime_models: list[ModelOption]
    transcription_models: list[ModelOption]
    voices: list[ModelOption]
    default_realtime_model: str
    default_transcription_model: str
    default_voice: str
    key_help_url: str
    # Text models for session analysis and practice feedback (Phase 2).
    analysis_models: list[ModelOption] = field(default_factory=list)
    default_analysis_model: str = ""
    feedback_model: str = ""
    # Text-to-speech. Empty: the provider has none and the browser reads aloud.
    speech_model: str = ""
    # AI Learning Studio: model that turns text into search vectors.
    embedding_model: str = ""
    # AI Learning Studio: whether search_web works and its results may be saved in this app.
    web_search: bool = False


@dataclass(frozen=True)
class RealtimeSessionConfig:
    model: str
    instructions: str
    voice: str
    transcription_model: str
    speech_speed: float = 1.0
    language: str = "en"
    # Free-text context for the transcription model (where supported).
    transcription_prompt: str | None = None
    # "near_field" (headset), "far_field" (laptop/desk mic) or None (off).
    noise_reduction: str | None = "far_field"
    ttl_seconds: int = 600
    # The older half of the conversation is dropped once it is longer than this.
    context_tokens: int = 12_000
    safety_identifier: str | None = None
    # False = the coach doesn't reply automatically when the learner pauses (presentation mode);
    # the browser asks for a reply explicitly. Providers without this control ignore it.
    auto_respond: bool = True


@dataclass(frozen=True)
class RealtimeCredentials:
    """Short-lived credentials the browser uses to open a voice connection."""

    provider: str
    transport: str  # e.g. "openai-webrtc"
    client_secret: str = field(repr=False)
    expires_at: datetime
    connect_url: str
    model: str
    provider_session_id: str | None = None
    # The transcription model actually in use (may differ if a fallback was needed).
    transcription_model: str | None = None
    # Message the browser must send first (Gemini Live "setup"); None for OpenAI WebRTC.
    setup: dict | None = None


@dataclass(frozen=True)
class KeyValidationResult:
    ok: bool
    message: str


class RealtimeVoiceProvider(ABC):
    """A provider able to run browser-based real-time voice conversations."""

    @property
    @abstractmethod
    def info(self) -> ProviderInfo: ...

    @abstractmethod
    async def validate_key(self, api_key: str, realtime_model: str) -> KeyValidationResult:
        """Check the key works and can use the realtime model. Raises ProviderError on failure."""

    @abstractmethod
    async def create_realtime_credentials(self, api_key: str, config: RealtimeSessionConfig) -> RealtimeCredentials:
        """Mint short-lived browser credentials with the session config locked in server-side."""


@dataclass(frozen=True)
class StructuredResult:
    data: dict
    model: str
    input_tokens: int = 0
    cached_input_tokens: int = 0
    output_tokens: int = 0
    # Part of input_tokens that was stored in the provider's prompt cache (OpenAI charges 25% extra for it).
    cache_write_tokens: int = 0
    web_searches: int = 0
    # Addresses the provider's web search really returned or opened (search_web only).
    web_urls: tuple[str, ...] = ()


@dataclass(frozen=True)
class EmbeddingResult:
    vectors: list[list[float]]
    model: str
    # None when the provider doesn't report usage.
    input_tokens: int | None = None


Effort = Literal["none", "low"]


@dataclass(frozen=True)
class Transcription:
    """Spoken words as text, with whatever the provider reported about the size of the work. None: not reported."""

    text: str
    model: str
    seconds: float | None = None
    audio_tokens: int | None = None
    # Text tokens only; audio tokens are kept apart because they have another price.
    input_tokens: int | None = None
    output_tokens: int | None = None


@dataclass(frozen=True)
class SpokenText:
    audio: bytes
    media_type: str
    model: str
    # What the voice really said, if the provider tells. None: a speech model that only reads.
    transcript: str | None = None
    input_tokens: int | None = None
    output_tokens: int | None = None
    audio_tokens: int | None = None


class TextAIProvider(ABC):
    """Text and file-based speech operations: analysis, transcription of short recordings,
    and text-to-speech. Separate from real-time voice so each can use a different provider."""

    @abstractmethod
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
        context: str = "analysing the session",
        effort: Effort = "low",
    ) -> StructuredResult:
        """Return JSON matching `schema` (strict structured output).

        `context` is used in error messages. `effort` "none" is for small, simple jobs: no reasoning tokens
        are paid for. A call that is answered too slowly is never sent again: the first one may still be billed."""

    async def embed(self, api_key: str, *, model: str, texts: list[str], dimensions: int, purpose: str = "document") -> EmbeddingResult:
        """Search vectors for `texts`, in order. purpose: "document" (being indexed) or "query"."""
        raise NotImplementedError

    async def search_web(
        self, api_key: str, *, model: str, system: str, user: str, schema_name: str, schema: dict, max_output_tokens: int = 4000, context: str = "searching the web"
    ) -> StructuredResult:
        """Like generate_json, but the model may search the web (at most a few times). Never sent twice."""
        raise NotImplementedError

    @abstractmethod
    async def transcribe(
        self, api_key: str, *, audio: bytes, filename: str, content_type: str, model: str, language: str = "en", prompt: str | None = None,
        keywords: tuple[str, ...] = (), max_output_tokens: int = 400,
    ) -> Transcription:
        """`keywords`: names and terms that may be spoken. `max_output_tokens`: room for the text, where the provider needs a limit."""

    # MIME type of the audio synthesize_speech returns.
    speech_media_type: str = "audio/mpeg"

    async def synthesize_speech(self, api_key: str, *, text: str, voice: str, instructions: str | None = None) -> bytes:
        """Return audio (of `speech_media_type`) for `text`. Only for providers with a speech_model."""
        raise NotImplementedError

    async def read_aloud(self, api_key: str, *, text: str, voice: str, instructions: str) -> SpokenText:
        """Natural voice for a longer text, such as a section of a lesson."""
        raise NotImplementedError
