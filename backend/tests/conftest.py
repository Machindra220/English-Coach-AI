import base64
import os
import time

import pytest
import respx
from fastapi.testclient import TestClient
from httpx import Response

from app.core.config import Settings
from app.main import create_app

OPENAI = "https://api.openai.com/v1"
TEST_KEY = "sk-test-" + "a" * 40


def make_settings(tmp_path, **overrides) -> Settings:
    values = dict(
        master_key=base64.urlsafe_b64encode(os.urandom(32)).decode(),
        database_url=f"sqlite+aiosqlite:///{(tmp_path / 'test.db').as_posix()}",
        provider_max_retries=0,
        session_create_limit_per_minute=100,
        log_level="WARNING",
    )
    values.update(overrides)
    return Settings(_env_file=None, **values)


@pytest.fixture
def settings(tmp_path):
    return make_settings(tmp_path)


@pytest.fixture
def client(settings):
    with TestClient(create_app(settings)) as c:
        yield c


@pytest.fixture
def openai_mock():
    with respx.mock(base_url=OPENAI, assert_all_called=False) as mock:
        yield mock


def mock_valid_key(mock):
    mock.get("/models").mock(return_value=Response(200, json={"data": []}))
    mock.post("/realtime/client_secrets").mock(side_effect=client_secret_response)


def client_secret_response(request):
    import json

    body = json.loads(request.content)
    session = body.get("session", {})
    return Response(
        200,
        json={
            "value": "ek_test_" + "b" * 30,
            "expires_at": int(time.time()) + body.get("expires_after", {}).get("seconds", 600),
            "session": {"id": "sess_123", "object": "realtime.session", "type": "realtime", "model": session.get("model")},
        },
    )


@pytest.fixture
def configured_client(client, openai_mock):
    mock_valid_key(openai_mock)
    r = client.put("/api/providers/openai/key", json={"api_key": TEST_KEY})
    assert r.status_code == 200, r.text
    return client
