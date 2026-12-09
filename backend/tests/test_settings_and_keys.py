from httpx import Response

from tests.conftest import TEST_KEY, mock_valid_key


def test_health(client):
    assert client.get("/api/health").json() == {"status": "ok", "database": "ok"}


def test_catalog_lists_topics_levels_and_models(client):
    data = client.get("/api/catalog").json()
    assert len(data["topics"]) == 10
    assert [lv["key"] for lv in data["levels"]] == ["beginner", "intermediate", "advanced"]
    openai = data["providers"][0]
    assert openai["id"] == "openai" and openai["realtime_voice"] is True
    assert openai["default_realtime_model"] in [m["id"] for m in openai["realtime_models"]]
    assert "Estimates only" in data["pricing"]["note"]


def test_default_settings_created(client):
    s = client.get("/api/settings").json()
    assert s["preferred_provider"] == "openai"
    assert s["realtime_model"] == "gpt-realtime-2.1-mini"
    assert s["store_audio"] is False
    assert s["transcription_model"] == "gpt-transcribe" and s["mic_type"] == "laptop"


def test_update_settings_validates_choices(client):
    r = client.put("/api/settings", json={"voice": "cedar", "default_duration_min": 15, "default_level": "advanced"})
    assert r.status_code == 200 and r.json()["voice"] == "cedar"
    assert client.put("/api/settings", json={"voice": "robot"}).status_code == 422
    assert client.put("/api/settings", json={"realtime_model": "gpt-unknown"}).status_code == 422
    assert client.put("/api/settings", json={"default_duration_min": 500}).status_code == 422
    assert client.put("/api/settings", json={"preferred_provider": "nope"}).status_code == 400


def test_provider_status_not_configured(client):
    providers = client.get("/api/providers").json()
    assert providers[0]["status"] == "not_configured" and providers[0]["key_hint"] is None


def test_save_valid_key_stores_encrypted_and_never_returns_it(client, openai_mock):
    mock_valid_key(openai_mock)
    r = client.put("/api/providers/openai/key", json={"api_key": TEST_KEY})
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "valid" and body["key_hint"] == "…" + TEST_KEY[-4:]
    assert TEST_KEY not in r.text
    assert TEST_KEY not in client.get("/api/providers").text
    # Validation sent the key to OpenAI, and checked realtime access with a 10s secret.
    assert openai_mock.calls[0].request.headers["authorization"] == f"Bearer {TEST_KEY}"


def test_key_is_encrypted_in_database(client, openai_mock, settings):
    import sqlite3

    mock_valid_key(openai_mock)
    client.put("/api/providers/openai/key", json={"api_key": TEST_KEY})
    path = settings.database_url.split(":///", 1)[1]
    row = sqlite3.connect(path).execute("select encrypted_api_key from ai_provider_configs").fetchone()
    assert row and TEST_KEY not in row[0] and row[0].startswith("v1:")


def test_invalid_key_rejected_and_not_saved(client, openai_mock):
    openai_mock.get("/models").mock(return_value=Response(401, json={"error": {"message": "Incorrect API key"}}))
    r = client.put("/api/providers/openai/key", json={"api_key": TEST_KEY})
    assert r.status_code == 400 and r.json()["error"]["code"] == "invalid_api_key"
    assert client.get("/api/providers").json()[0]["status"] == "not_configured"


def test_key_without_realtime_permission(client, openai_mock):
    openai_mock.get("/models").mock(return_value=Response(200, json={"data": []}))
    openai_mock.post("/realtime/client_secrets").mock(
        return_value=Response(403, json={"error": {"message": "You have insufficient permissions"}})
    )
    r = client.put("/api/providers/openai/key", json={"api_key": TEST_KEY})
    assert r.json()["error"]["code"] == "insufficient_permissions"


def test_quota_exceeded(client, openai_mock):
    openai_mock.get("/models").mock(
        return_value=Response(429, json={"error": {"code": "insufficient_quota", "message": "quota"}})
    )
    r = client.put("/api/providers/openai/key", json={"api_key": TEST_KEY})
    assert r.status_code == 402 and r.json()["error"]["code"] == "quota_exceeded"


def test_provider_down(client, openai_mock):
    openai_mock.get("/models").mock(return_value=Response(503))
    r = client.put("/api/providers/openai/key", json={"api_key": TEST_KEY})
    assert r.status_code == 503 and r.json()["error"]["code"] == "provider_unavailable"


def test_network_timeout(client, openai_mock):
    import httpx

    openai_mock.get("/models").mock(side_effect=httpx.ConnectTimeout("timeout"))
    r = client.put("/api/providers/openai/key", json={"api_key": TEST_KEY})
    assert r.status_code == 503 and "did not respond" in r.json()["error"]["message"]


def test_too_short_key_rejected(client):
    assert client.put("/api/providers/openai/key", json={"api_key": "abc"}).status_code == 422


def test_test_and_delete_key(configured_client, openai_mock):
    assert configured_client.post("/api/providers/openai/test").json()["status"] == "valid"
    # Key revoked later: test marks it invalid.
    openai_mock.get("/models").mock(return_value=Response(401, json={"error": {"message": "revoked"}}))
    assert configured_client.post("/api/providers/openai/test").status_code == 400
    assert configured_client.get("/api/providers").json()[0]["status"] == "invalid"
    r = configured_client.delete("/api/providers/openai/key")
    assert r.json()["status"] == "not_configured"
    assert configured_client.post("/api/providers/openai/test").status_code == 404


def test_unknown_provider(client):
    r = client.put("/api/providers/acme/key", json={"api_key": TEST_KEY})
    assert r.status_code == 400 and r.json()["error"]["code"] == "unknown_provider"


def test_mic_type_validated(client):
    assert client.put("/api/settings", json={"mic_type": "headset"}).json()["mic_type"] == "headset"
    assert client.put("/api/settings", json={"mic_type": "telepathy"}).status_code == 422


def test_migration_moves_users_off_retiring_transcription_model(tmp_path):
    import sqlite3

    from alembic import command

    from app.db.migrate import alembic_config

    url = f"sqlite+aiosqlite:///{(tmp_path / 'm.db').as_posix()}"
    cfg = alembic_config(url)
    command.upgrade(cfg, "0001")
    db = sqlite3.connect(tmp_path / "m.db")
    db.execute("insert into users (id, display_name, english_level) values (1, 'x', 'beginner')")
    db.execute(
        "insert into user_settings (user_id, preferred_provider, realtime_model, transcription_model, voice, default_level, default_duration_min, store_audio)"
        " values (1, 'openai', 'gpt-realtime-2.1-mini', 'gpt-4o-mini-transcribe', 'marin', 'beginner', 10, 0)"
    )
    db.commit()
    command.upgrade(cfg, "head")
    row = db.execute("select transcription_model, mic_type from user_settings").fetchone()
    assert row == ("gpt-transcribe", "laptop")
