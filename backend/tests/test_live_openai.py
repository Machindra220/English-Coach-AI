"""Optional tests against the real OpenAI API.

Run:  OPENAI_API_KEY=sk-... pytest -m live
These create a short-lived client secret but do not start a conversation.
"""

import os

import pytest

from app.ai_providers.base import InvalidApiKey, RealtimeSessionConfig
from app.ai_providers.openai.provider import OPENAI_INFO, OpenAIRealtimeProvider

pytestmark = pytest.mark.live

KEY = os.environ.get("OPENAI_API_KEY")


@pytest.fixture
def provider():
    if not KEY:
        pytest.skip("OPENAI_API_KEY not set")
    return OpenAIRealtimeProvider(api_base="https://api.openai.com/v1", timeout_seconds=20, max_retries=1)


async def test_live_validate_key(provider):
    result = await provider.validate_key(KEY, OPENAI_INFO.default_realtime_model)
    assert result.ok


async def test_live_mint_client_secret(provider):
    creds = await provider.create_realtime_credentials(
        KEY,
        RealtimeSessionConfig(
            model=OPENAI_INFO.default_realtime_model,
            instructions="Say hello.",
            voice=OPENAI_INFO.default_voice,
            transcription_model=OPENAI_INFO.default_transcription_model,
            ttl_seconds=30,
        ),
    )
    assert creds.client_secret.startswith("ek_")


async def test_live_invalid_key_rejected(provider):
    with pytest.raises(InvalidApiKey):
        await provider.validate_key("sk-invalid-" + "x" * 40, OPENAI_INFO.default_realtime_model)
