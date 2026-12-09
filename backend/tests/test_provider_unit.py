import httpx
import pytest
import respx
from httpx import Response

from app.ai_providers.base import ProviderUnavailable, RealtimeSessionConfig
from app.ai_providers.openai.provider import OpenAIRealtimeProvider, build_session_payload
from app.core.http import request_with_retry
from app.prompts.catalog import LEVELS_BY_KEY, TOPICS_BY_KEY
from app.prompts.coach import build_coach_instructions

BASE = "https://api.openai.com/v1"


@pytest.fixture(autouse=True)
def no_sleep(monkeypatch):
    async def _fast(_):
        return None

    monkeypatch.setattr("app.core.http.asyncio.sleep", _fast)


async def test_retries_transient_5xx_then_succeeds():
    with respx.mock(base_url=BASE) as mock:
        route = mock.get("/models").mock(side_effect=[Response(502), Response(503), Response(200, json={})])
        async with httpx.AsyncClient(base_url=BASE) as c:
            r = await request_with_retry(c, "GET", "/models", max_retries=2)
        assert r.status_code == 200 and route.call_count == 3


async def test_does_not_retry_quota_errors():
    with respx.mock(base_url=BASE) as mock:
        route = mock.get("/models").mock(return_value=Response(429, json={"error": {"code": "insufficient_quota"}}))
        async with httpx.AsyncClient(base_url=BASE) as c:
            r = await request_with_retry(c, "GET", "/models", max_retries=3)
        assert r.status_code == 429 and route.call_count == 1


async def test_network_error_after_retries_is_provider_unavailable():
    provider = OpenAIRealtimeProvider(api_base=BASE, timeout_seconds=1, max_retries=1)
    with respx.mock(base_url=BASE) as mock:
        mock.get("/models").mock(side_effect=httpx.ConnectError("down"))
        with pytest.raises(ProviderUnavailable):
            await provider.validate_key("sk-test-xxxxxxxxxxxxxxxxxxxx", "gpt-realtime-2.1-mini")


async def test_missing_secret_in_response():
    provider = OpenAIRealtimeProvider(api_base=BASE, timeout_seconds=1, max_retries=0)
    cfg = RealtimeSessionConfig(model="m", instructions="i", voice="marin", transcription_model="t")
    with respx.mock(base_url=BASE) as mock:
        mock.post("/realtime/client_secrets").mock(return_value=Response(200, json={}))
        with pytest.raises(ProviderUnavailable):
            await provider.create_realtime_credentials("sk-test-xxxxxxxxxxxxxxxxxxxx", cfg)


def test_session_payload_shape():
    cfg = RealtimeSessionConfig(model="gpt-realtime-2.1-mini", instructions="be nice", voice="cedar", transcription_model="gpt-4o-mini-transcribe", speech_speed=0.9)
    p = build_session_payload(cfg)
    assert p["type"] == "realtime" and p["output_modalities"] == ["audio"]
    assert p["audio"]["input"]["turn_detection"]["type"] == "semantic_vad"
    assert p["audio"]["input"]["transcription"]["language"] == "en"  # gpt-4o-mini-transcribe: single language
    assert p["audio"]["output"] == {"voice": "cedar", "speed": 0.9}


@pytest.mark.parametrize("topic", list(TOPICS_BY_KEY))
@pytest.mark.parametrize("level", list(LEVELS_BY_KEY))
def test_coach_instructions_for_every_topic_and_level(topic, level):
    text = build_coach_instructions(TOPICS_BY_KEY[topic], LEVELS_BY_KEY[level], 10)
    assert TOPICS_BY_KEY[topic].title in text and LEVELS_BY_KEY[level].title in text
    assert "Do NOT correct every small mistake" in text
    assert "Start the conversation yourself" in text


def test_transcription_prompt_keeps_mistakes():
    from app.prompts.coach import build_transcription_prompt

    text = build_transcription_prompt(TOPICS_BY_KEY["interview"])
    assert "Do not correct" in text and "interview preparation" in text


def test_minimal_transcription_config():
    cfg = RealtimeSessionConfig(model="m", instructions="i", voice="marin", transcription_model="gpt-transcribe", transcription_prompt="ctx")
    assert build_session_payload(cfg, minimal_transcription=True)["audio"]["input"]["transcription"] == {"model": "gpt-transcribe"}
    assert build_session_payload(cfg)["audio"]["input"]["transcription"]["prompt"] == "ctx"
