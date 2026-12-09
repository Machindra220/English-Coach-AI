from app.ai_providers.base import ProviderInfo, RealtimeVoiceProvider, TextAIProvider
from app.core.config import Settings
from app.core.errors import ConfigurationError


class ProviderRegistry:
    def __init__(self, providers: dict[str, RealtimeVoiceProvider], text_providers: dict[str, TextAIProvider] | None = None):
        self._providers = providers
        self._text = text_providers or {}

    def get(self, provider_id: str) -> RealtimeVoiceProvider:
        try:
            return self._providers[provider_id]
        except KeyError:
            raise ConfigurationError(f"Unknown or unsupported AI provider: {provider_id}", code="unknown_provider") from None

    def text(self, provider_id: str) -> TextAIProvider:
        try:
            return self._text[provider_id]
        except KeyError:
            raise ConfigurationError(f"Provider {provider_id} does not support session analysis yet.", code="unknown_provider") from None

    def all_info(self) -> list[ProviderInfo]:
        return [p.info for p in self._providers.values()]

    def ids(self) -> list[str]:
        return list(self._providers)


def build_registry(settings: Settings) -> ProviderRegistry:
    from app.ai_providers.gemini.provider import GeminiLiveProvider
    from app.ai_providers.gemini.text import GeminiTextProvider
    from app.ai_providers.openai.provider import OpenAIRealtimeProvider
    from app.ai_providers.openai.text import OpenAITextProvider

    kwargs = dict(
        api_base=settings.openai_api_base,
        timeout_seconds=settings.provider_timeout_seconds,
        max_retries=settings.provider_max_retries,
    )
    gkwargs = dict(kwargs, api_base=settings.gemini_api_base)
    return ProviderRegistry(
        {"openai": OpenAIRealtimeProvider(**kwargs), "gemini": GeminiLiveProvider(**gkwargs, live_ws_url=settings.gemini_live_ws_url)},
        {
            "openai": OpenAITextProvider(**kwargs, analysis_timeout_seconds=settings.analysis_timeout_seconds),
            "gemini": GeminiTextProvider(**gkwargs, analysis_timeout_seconds=settings.analysis_timeout_seconds),
        },
    )
