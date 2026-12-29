import json
from datetime import timedelta

import pytest
from httpx import Response

from app.core.time import utcnow


def start(client, **kw):
    body = {"topic_key": "office", "level": "intermediate", "duration_min": 10, **kw}
    return client.post("/api/sessions", json=body)


def test_start_requires_api_key(client):
    r = start(client)
    assert r.status_code == 400 and r.json()["error"]["code"] == "api_key_missing"


def test_start_session_mints_ephemeral_secret(configured_client, openai_mock):
    r = start(configured_client, level="beginner")
    assert r.status_code == 201, r.text
    data = r.json()
    assert data["connection"]["client_secret"].startswith("ek_")
    assert data["connection"]["connect_url"] == "https://api.openai.com/v1/realtime/calls"
    assert data["session"]["status"] == "active" and data["session"]["topic_title"] == "Office Communication"
    assert r.headers["cache-control"] == "no-store"
    assert "sk-test" not in r.text

    sent = json.loads(openai_mock.calls[-1].request.content)
    session = sent["session"]
    assert session["model"] == "gpt-realtime-2.1-mini"
    assert "Office Communication" in session["instructions"] and "Beginner" in session["instructions"]
    transcription = session["audio"]["input"]["transcription"]
    assert transcription["model"] == "gpt-transcribe"
    assert transcription["languages"] == ["en"] and "language" not in transcription
    assert "word for word" in transcription["prompt"] and "office communication" in transcription["prompt"]
    assert session["audio"]["input"]["noise_reduction"] == {"type": "far_field"}
    assert data["session"]["model"] == "gpt-realtime-2.1-mini"
    assert session["audio"]["output"]["speed"] == 0.9
    assert sent["expires_after"]["seconds"] == 600
    assert "OpenAI-Safety-Identifier" in openai_mock.calls[-1].request.headers


def test_start_validates_input(configured_client):
    assert start(configured_client, topic_key="nope").status_code == 422
    assert start(configured_client, level="expert").status_code == 422
    assert start(configured_client, duration_min=0).status_code == 422


def test_start_with_revoked_key_marks_key_invalid(configured_client, openai_mock):
    openai_mock.post("/realtime/client_secrets").mock(return_value=Response(401, json={"error": {"message": "bad"}}))
    r = start(configured_client)
    assert r.json()["error"]["code"] == "invalid_api_key"
    assert configured_client.get("/api/providers").json()[0]["status"] == "invalid"
    assert configured_client.get("/api/sessions").json()["total"] == 0
    assert start(configured_client).json()["error"]["code"] == "api_key_invalid"


def test_provider_rate_limit_surfaces(configured_client, openai_mock):
    openai_mock.post("/realtime/client_secrets").mock(return_value=Response(429, json={"error": {"message": "slow down"}}))
    r = start(configured_client)
    assert r.status_code == 429 and r.json()["error"]["code"] == "provider_rate_limited"


def test_session_rate_limit(tmp_path, openai_mock):
    from fastapi.testclient import TestClient

    from app.main import create_app
    from tests.conftest import signed_in, TEST_KEY, make_settings, mock_valid_key

    mock_valid_key(openai_mock)
    with signed_in(create_app(make_settings(tmp_path, session_create_limit_per_minute=2))) as c:
        c.put("/api/providers/openai/key", json={"api_key": TEST_KEY})
        assert start(c).status_code == 201
        assert start(c).status_code == 201
        r = start(c)
        assert r.status_code == 429 and r.json()["error"]["code"] == "rate_limited"


def test_transcript_is_saved_in_order_and_idempotent(configured_client):
    sid = start(configured_client).json()["session"]["id"]
    batch = {
        "messages": [
            {"provider_item_id": "item_a1", "role": "assistant", "text": "Hi! How is work today?", "sequence": 1},
            # The user's transcript arrives late but keeps its place in the conversation.
            {"provider_item_id": "item_a2", "role": "assistant", "text": "That sounds busy!", "sequence": 3},
            {"provider_item_id": "item_u1", "role": "user", "text": "Today I am going office and I have many work.", "sequence": 2},
        ]
    }
    assert configured_client.post(f"/api/sessions/{sid}/messages", json=batch).json()["saved"] == 3
    # Retry of the same batch saves nothing new.
    assert configured_client.post(f"/api/sessions/{sid}/messages", json=batch).json()["saved"] == 0
    detail = configured_client.get(f"/api/sessions/{sid}").json()
    assert [m["role"] for m in detail["messages"]] == ["assistant", "user", "assistant"]
    # The user's original words are stored verbatim.
    assert detail["messages"][1]["text"] == "Today I am going office and I have many work."
    assert detail["user_message_count"] == 1


def test_incomplete_response_then_completed(configured_client):
    sid = start(configured_client).json()["session"]["id"]
    url = f"/api/sessions/{sid}/messages"
    configured_client.post(url, json={"messages": [{"provider_item_id": "x", "role": "assistant", "text": "Let me", "is_complete": False}]})
    configured_client.post(url, json={"messages": [{"provider_item_id": "x", "role": "assistant", "text": "Let me think.", "is_complete": True}]})
    msgs = configured_client.get(f"/api/sessions/{sid}").json()["messages"]
    assert len(msgs) == 1 and msgs[0]["text"] == "Let me think." and msgs[0]["is_complete"]


def test_empty_transcripts_ignored(configured_client):
    sid = start(configured_client).json()["session"]["id"]
    r = configured_client.post(f"/api/sessions/{sid}/messages", json={"messages": [{"provider_item_id": "e", "role": "user", "text": "   "}]})
    assert r.json()["saved"] == 0
    end = configured_client.post(f"/api/sessions/{sid}/end", json={"reason": "user_ended"}).json()
    assert end["status"] == "completed" and end["messages"] == []


def test_end_session_and_idempotency(configured_client):
    sid = start(configured_client).json()["session"]["id"]
    r = configured_client.post(f"/api/sessions/{sid}/end", json={"reason": "user_ended"})
    assert r.status_code == 200
    first = r.json()
    assert first["status"] == "completed" and first["duration_seconds"] >= 0 and first["ended_at"]
    second = configured_client.post(f"/api/sessions/{sid}/end", json={"reason": "connection_lost"}).json()
    assert second["status"] == "completed" and second["end_reason"] == "user_ended"


def test_end_via_beacon_text_body(configured_client):
    sid = start(configured_client).json()["session"]["id"]
    r = configured_client.post(
        f"/api/sessions/{sid}/end", content=json.dumps({"reason": "page_closed"}), headers={"content-type": "text/plain"}
    )
    assert r.json()["status"] == "interrupted"
    bad = configured_client.post(f"/api/sessions/{sid}/end", content="{bad", headers={"content-type": "text/plain"})
    assert bad.status_code == 422


@pytest.mark.parametrize("reason,status", [("time_limit", "completed"), ("connection_lost", "interrupted"), ("error", "failed")])
def test_end_reason_maps_to_status(configured_client, reason, status):
    sid = start(configured_client).json()["session"]["id"]
    assert configured_client.post(f"/api/sessions/{sid}/end", json={"reason": reason}).json()["status"] == status


def test_late_flush_allowed_shortly_after_end(configured_client):
    sid = start(configured_client).json()["session"]["id"]
    configured_client.post(f"/api/sessions/{sid}/end", json={})
    r = configured_client.post(f"/api/sessions/{sid}/messages", json={"messages": [{"provider_item_id": "late", "role": "user", "text": "Bye!"}]})
    assert r.json()["saved"] == 1


def test_heartbeat(configured_client):
    sid = start(configured_client).json()["session"]["id"]
    assert configured_client.post(f"/api/sessions/{sid}/heartbeat").status_code == 204
    configured_client.post(f"/api/sessions/{sid}/end", json={})
    assert configured_client.post(f"/api/sessions/{sid}/heartbeat").status_code == 409


def test_new_session_supersedes_abandoned_one(configured_client):
    first = start(configured_client).json()["session"]["id"]
    start(configured_client)
    old = configured_client.get(f"/api/sessions/{first}").json()
    assert old["status"] == "interrupted" and old["end_reason"] == "superseded"


def test_stale_sessions_recovered(configured_client):
    import asyncio

    from sqlalchemy import update

    from app.models import PracticeSession

    sid = start(configured_client).json()["session"]["id"]
    app = configured_client.app

    async def age():
        async with app.state.db.sessionmaker() as db:
            old = utcnow() - timedelta(minutes=30)
            await db.execute(update(PracticeSession).values(started_at=old - timedelta(minutes=3), last_activity_at=old))
            await db.commit()

    configured_client.portal.call(age) if hasattr(configured_client, "portal") and configured_client.portal else asyncio.run(age())
    item = configured_client.get("/api/sessions").json()["items"][0]
    assert item["id"] == sid and item["status"] == "interrupted" and item["end_reason"] == "stale"
    assert item["duration_seconds"] == 180


def test_unknown_session_404(configured_client):
    assert configured_client.get("/api/sessions/999").status_code == 404
    assert configured_client.post("/api/sessions/999/end", json={}).status_code == 404


def test_usage_estimate(configured_client):
    sid = start(configured_client).json()["session"]["id"]
    usage = {
        "provider_response_id": "resp_1",
        "input_text_tokens": 1000,
        "input_audio_tokens": 2000,
        "input_cached_tokens": 500,
        "output_text_tokens": 100,
        "output_audio_tokens": 1000,
    }
    assert configured_client.post(f"/api/sessions/{sid}/usage", json=usage).status_code == 204
    configured_client.post(f"/api/sessions/{sid}/usage", json=usage)  # duplicate ignored
    configured_client.post(
        f"/api/sessions/{sid}/usage",
        json={"provider_response_id": "tr_1", "kind": "transcription", "input_audio_tokens": 50, "output_text_tokens": 10},
    )
    u = configured_client.get(f"/api/sessions/{sid}").json()["usage"]
    assert u["responses"] == 1
    # mini: 1500*10 + 500*0.30 + 1000*0.60 + 100*2.40 + 1000*20 = 35,990 per 1M => $0.03599
    assert u["estimated_cost_usd"] == pytest.approx(0.036, abs=1e-4)
    assert u["cost_complete"] is False  # transcription price for this model is not in the table


def test_history_and_stats(configured_client):
    sid = start(configured_client).json()["session"]["id"]
    configured_client.post(f"/api/sessions/{sid}/messages", json={"messages": [{"provider_item_id": "u", "role": "user", "text": "Hello"}]})
    configured_client.post(f"/api/sessions/{sid}/end", json={})
    lst = configured_client.get("/api/sessions?limit=10").json()
    assert lst["total"] == 1 and lst["items"][0]["message_count"] == 1
    stats = configured_client.get("/api/stats/summary").json()
    assert stats["total_sessions"] == 1 and stats["completed_sessions"] == 1
    assert stats["total_user_messages"] == 1 and len(stats["recent_sessions"]) == 1


def test_empty_stats_are_zero_not_fake(client):
    stats = client.get("/api/stats/summary").json()
    assert stats["total_sessions"] == 0 and stats["total_speaking_minutes"] == 0 and stats["recent_sessions"] == []


@pytest.mark.parametrize("mic,expected", [("headset", {"type": "near_field"}), ("laptop", {"type": "far_field"}), ("off", None)])
def test_mic_type_controls_noise_reduction(configured_client, openai_mock, mic, expected):
    assert configured_client.put("/api/settings", json={"mic_type": mic}).status_code == 200
    start(configured_client)
    sent = json.loads(openai_mock.calls[-1].request.content)
    assert sent["session"]["audio"]["input"]["noise_reduction"] == expected


def test_retiring_transcription_models_are_gone(configured_client, openai_mock):
    assert configured_client.put("/api/settings", json={"transcription_model": "gpt-4o-transcribe"}).status_code == 422
    configured_client.put("/api/settings", json={"transcription_model": "gpt-live-transcribe"})
    start(configured_client)
    t = json.loads(openai_mock.calls[-1].request.content)["session"]["audio"]["input"]["transcription"]
    assert t["languages"] == ["en"] and "language" not in t and "prompt" in t


def test_rejected_transcription_options_fall_back(configured_client, openai_mock):
    from tests.conftest import client_secret_response

    seen = []

    def handler(request):
        body = json.loads(request.content)
        t = body["session"]["audio"]["input"]["transcription"]
        seen.append(t)
        if t["model"] == "gpt-transcribe":
            return Response(400, json={"error": {"message": "Unsupported transcription option"}})
        return client_secret_response(request)

    openai_mock.post("/realtime/client_secrets").mock(side_effect=handler)
    r = start(configured_client)
    assert r.status_code == 201, r.text
    # full config -> minimal config -> the other current model
    assert [t["model"] for t in seen] == ["gpt-transcribe", "gpt-transcribe", "gpt-live-transcribe"]
    assert seen[1] == {"model": "gpt-transcribe"}
    sid = r.json()["session"]["id"]
    assert configured_client.get(f"/api/sessions/{sid}").status_code == 200


def test_persistent_bad_request_is_reported(configured_client, openai_mock):
    openai_mock.post("/realtime/client_secrets").mock(return_value=Response(400, json={"error": {"message": "bad model"}}))
    r = start(configured_client)
    assert r.status_code == 400 and r.json()["error"]["code"] == "provider_bad_request"
    assert openai_mock.calls.call_count >= 3
