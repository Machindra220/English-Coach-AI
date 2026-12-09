"""Phase 4: Google Gemini provider (Live voice tokens, text, transcription, TTS) and provider switching."""

import base64
import json

import pytest
import respx
from httpx import Response

from app.ai_providers.base import InsufficientPermissions, InvalidApiKey, ProviderRateLimited, ProviderUnavailable, QuotaExceeded
from app.ai_providers.gemini.provider import LIVE_WS_URL, raise_for_status
from tests.conftest import OPENAI
from tests.test_analysis import COACH, LEARNER, analysis_payload, run_session, wait_report

GEMINI = "https://generativelanguage.googleapis.com/v1beta"
GKEY = "AIza" + "x" * 35


def token_response(request):
    return Response(200, json={"name": "auth_tokens/tok_" + "c" * 20, "expireTime": "2026-12-08T12:30:00Z", "newSessionExpireTime": "2026-12-08T12:10:00Z"})


def gen_response(obj, finish="STOP", usage=None):
    return {
        "candidates": [{"content": {"role": "model", "parts": [{"text": json.dumps(obj) if not isinstance(obj, str) else obj}]}, "finishReason": finish}],
        "usageMetadata": usage or {"promptTokenCount": 1000, "candidatesTokenCount": 800, "thoughtsTokenCount": 200},
        "modelVersion": "gemini-3.5-flash-lite",
    }


@pytest.fixture
def mock():
    with respx.mock(assert_all_called=False) as m:
        yield m


@pytest.fixture
def gemini_client(client, mock):
    mock.get(f"{GEMINI}/models").mock(return_value=Response(200, json={"models": []}))
    mock.post(f"{GEMINI}/auth_tokens").mock(side_effect=token_response)
    r = client.put("/api/providers/gemini/key", json={"api_key": GKEY})
    assert r.status_code == 200, r.text
    r = client.put("/api/settings", json={"preferred_provider": "gemini"})
    assert r.status_code == 200, r.text
    return client


def test_catalog_lists_gemini(client):
    providers = {p["id"]: p for p in client.get("/api/catalog").json()["providers"]}
    g = providers["gemini"]
    assert g["default_realtime_model"] == "gemini-4-live" and g["default_voice"] == "Kore"
    assert "gemini-3.5-flash-lite" in [m["id"] for m in g["analysis_models"]]
    assert "gemini-4-live" in client.get("/api/catalog").json()["pricing"]["realtime"]


def test_key_is_validated_before_saving_and_sent_only_in_header(client, mock):
    models = mock.get(f"{GEMINI}/models").mock(return_value=Response(200, json={"models": []}))
    tokens = mock.post(f"{GEMINI}/auth_tokens").mock(side_effect=token_response)
    r = client.put("/api/providers/gemini/key", json={"api_key": GKEY})
    assert r.status_code == 200 and r.json()["status"] == "valid"
    assert GKEY not in r.text
    req = models.calls[0].request
    assert req.headers["x-goog-api-key"] == GKEY and GKEY not in str(req.url)
    body = json.loads(tokens.calls[0].request.content)
    assert body["uses"] == 1 and body["liveConnectConstraints"]["model"] == "models/gemini-4-live"


def test_invalid_key_is_not_saved(client, mock):
    mock.get(f"{GEMINI}/models").mock(
        return_value=Response(400, json={"error": {"code": 400, "message": "API key not valid. Please pass a valid API key.", "status": "INVALID_ARGUMENT"}})
    )
    r = client.put("/api/providers/gemini/key", json={"api_key": GKEY})
    assert r.status_code == 400 and r.json()["error"]["code"] == "invalid_api_key"
    status = {p["provider"]: p for p in client.get("/api/providers").json()}["gemini"]
    assert status["status"] == "not_configured"


def test_key_without_live_access_is_rejected(client, mock):
    mock.get(f"{GEMINI}/models").mock(return_value=Response(200, json={"models": []}))
    mock.post(f"{GEMINI}/auth_tokens").mock(return_value=Response(403, json={"error": {"message": "Permission denied", "status": "PERMISSION_DENIED"}}))
    r = client.put("/api/providers/gemini/key", json={"api_key": GKEY})
    assert r.status_code >= 400 and r.json()["error"]["code"] == "insufficient_permissions"
    assert {p["provider"]: p for p in client.get("/api/providers").json()}["gemini"]["status"] == "not_configured"


@pytest.mark.parametrize(
    "status,payload,exc",
    [
        (401, {"error": {"message": "unauthenticated"}}, InvalidApiKey),
        (403, {"error": {"message": "denied"}}, InsufficientPermissions),
        (429, {"error": {"message": "You exceeded your current quota", "status": "RESOURCE_EXHAUSTED"}}, QuotaExceeded),
        (429, {"error": {"message": "Too many requests", "status": "RESOURCE_EXHAUSTED"}}, ProviderRateLimited),
        (404, {"error": {"message": "models/gemini-x is not found"}}, InsufficientPermissions),
        (503, {"error": {"message": "overloaded"}}, ProviderUnavailable),
    ],
)
def test_error_mapping(status, payload, exc):
    with pytest.raises(exc):
        raise_for_status(Response(status, json=payload), context="testing")


def test_switching_provider_resets_models_to_gemini_defaults(gemini_client):
    s = gemini_client.get("/api/settings").json()
    assert (s["preferred_provider"], s["realtime_model"], s["voice"], s["analysis_model"]) == (
        "gemini",
        "gemini-4-live",
        "Kore",
        "gemini-3.5-flash-lite",
    )
    assert gemini_client.put("/api/settings", json={"voice": "Puck"}).json()["voice"] == "Puck"
    assert gemini_client.put("/api/settings", json={"voice": "marin"}).status_code == 422


def test_session_start_returns_locked_ephemeral_token_and_setup(gemini_client, mock):
    tokens = mock.post(f"{GEMINI}/auth_tokens").mock(side_effect=token_response)
    r = gemini_client.post("/api/sessions", json={"topic_key": "office", "level": "intermediate", "duration_min": 10})
    assert r.status_code == 201, r.text
    data = r.json()
    conn = data["connection"]
    assert conn["transport"] == "gemini-live-ws" and conn["connect_url"] == LIVE_WS_URL
    assert conn["client_secret"].startswith("auth_tokens/") and GKEY not in r.text
    setup = conn["setup"]
    assert setup["model"] == "models/gemini-4-live"
    assert setup["generationConfig"]["speechConfig"]["voiceConfig"]["prebuiltVoiceConfig"]["voiceName"] == "Kore"
    assert "inputAudioTranscription" in setup and "outputAudioTranscription" in setup
    assert setup["systemInstruction"]["parts"][0]["text"]
    sent = json.loads(tokens.calls.last.request.content)
    # The token only works for this exact configuration, once.
    assert sent["uses"] == 1
    assert sent["liveConnectConstraints"]["config"] == {k: v for k, v in setup.items() if k != "model"}
    assert data["session"]["provider"] == "gemini"


def test_live_usage_is_priced_with_gemini_prices(gemini_client, mock):
    sid = gemini_client.post("/api/sessions", json={"topic_key": "office", "level": "intermediate", "duration_min": 10}).json()["session"]["id"]
    r = gemini_client.post(
        f"/api/sessions/{sid}/usage",
        json={"provider_response_id": "turn-1", "input_audio_tokens": 1_000_000, "output_audio_tokens": 100_000, "input_text_tokens": 0, "output_text_tokens": 0},
    )
    assert r.status_code == 204, r.text
    detail = gemini_client.get(f"/api/sessions/{sid}").json()
    assert detail["usage"]["estimated_cost_usd"] == pytest.approx(3.0 + 1.2)


def test_analysis_runs_on_gemini_for_gemini_sessions(gemini_client, mock):
    gen = mock.post(f"{GEMINI}/models/gemini-3.5-flash-lite:generateContent").mock(return_value=Response(200, json=gen_response(analysis_payload())))
    sid = run_session(gemini_client, LEARNER, COACH)
    report = wait_report(gemini_client, sid)
    assert report["status"] == "completed", report
    body = json.loads(gen.calls[0].request.content)
    assert body["generationConfig"]["responseMimeType"] == "application/json" and "responseJsonSchema" in body["generationConfig"]
    assert report["estimated_cost_usd"] == pytest.approx((1000 * 0.30 + 1000 * 2.50) / 1e6)


def test_gemini_truncated_or_blocked_output_fails_cleanly(gemini_client, mock):
    mock.post(f"{GEMINI}/models/gemini-3.5-flash-lite:generateContent").mock(return_value=Response(200, json=gen_response("{", finish="MAX_TOKENS")))
    sid = run_session(gemini_client)
    report = wait_report(gemini_client, sid)
    assert report["status"] == "failed" and "cut short" in report["error_message"]


def _wav(seconds=1.0):
    from app.ai_providers.gemini.text import pcm16_to_wav

    return pcm16_to_wav(b"\x00\x01" * int(16000 * seconds), 16000)


def test_practice_on_gemini_session_uses_gemini_for_tts_and_transcription(gemini_client, mock, tmp_path, monkeypatch):
    import app.services.practice_service as ps

    monkeypatch.setattr(ps, "TTS_CACHE_DIR", tmp_path / "tts")
    mock.post(f"{GEMINI}/models/gemini-3.5-flash-lite:generateContent").mock(
        side_effect=[
            Response(200, json=gen_response(analysis_payload())),
            Response(200, json=gen_response("I did not go to the meeting.")),
        ]
    )
    sid = run_session(gemini_client)
    wait_report(gemini_client, sid)
    items = gemini_client.get("/api/practice/items").json()["items"]
    item = next(i for i in items if i["category"] == "verb_form")

    pcm = b"\x01\x02" * 2400
    tts = mock.post(f"{GEMINI}/models/gemini-3.8-flash-lite-tts:generateContent").mock(
        return_value=Response(200, json={"candidates": [{"content": {"parts": [{"inlineData": {"mimeType": "audio/L16;codec=pcm;rate=24000", "data": base64.b64encode(pcm).decode()}}]}}]})
    )
    r = gemini_client.get(f"/api/practice/items/{item['id']}/speech")
    assert r.status_code == 200 and r.headers["content-type"] == "audio/wav"
    assert r.content[:4] == b"RIFF" and r.content[44:] == pcm
    assert json.loads(tts.calls[0].request.content)["generationConfig"]["speechConfig"]["voiceConfig"]["voice"] == "Kore"

    r = gemini_client.post(f"/api/practice/items/{item['id']}/attempts", content=_wav(), headers={"content-type": "audio/wav"})
    assert r.status_code == 200, r.text
    assert r.json()["is_correct"] is True
    sent = json.loads(mock.calls.last.request.content)
    inline = sent["contents"][0]["parts"][1]["inlineData"]
    assert inline["mimeType"] == "audio/wav"


def test_tts_falls_back_to_legacy_voice_config(gemini_client, mock, tmp_path, monkeypatch):
    import app.services.practice_service as ps

    monkeypatch.setattr(ps, "TTS_CACHE_DIR", tmp_path / "tts")
    mock.post(f"{GEMINI}/models/gemini-3.5-flash-lite:generateContent").mock(return_value=Response(200, json=gen_response(analysis_payload())))
    sid = run_session(gemini_client)
    wait_report(gemini_client, sid)
    item = gemini_client.get("/api/practice/items").json()["items"][0]
    wav = _wav(0.1)
    tts = mock.post(f"{GEMINI}/models/gemini-3.8-flash-lite-tts:generateContent").mock(
        side_effect=[
            Response(400, json={"error": {"message": "Unknown name \"voice\""}}),
            Response(200, json={"candidates": [{"content": {"parts": [{"inlineData": {"mimeType": "audio/wav", "data": base64.b64encode(wav).decode()}}]}}]}),
        ]
    )
    r = gemini_client.get(f"/api/practice/items/{item['id']}/speech")
    assert r.status_code == 200 and r.content == wav
    legacy = json.loads(tts.calls[1].request.content)
    assert legacy["generationConfig"]["speechConfig"]["voiceConfig"]["prebuiltVoiceConfig"]["voiceName"] == "Kore"

