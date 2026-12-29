"""Phase 2 hardening: CSRF tokens, security headers, size and rate limits, safe errors."""

import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from tests.conftest import TEST_EMAIL, TEST_PASSWORD, create_account, login, make_settings


# ---- CSRF tokens ----------------------------------------------------------------------

def test_changes_need_the_csrf_token(client):
    token = client.headers.pop("X-CSRF-Token")
    r = client.put("/api/settings", json={"voice": "cedar"})
    assert r.status_code == 403 and r.json()["error"]["code"] == "csrf_failed"
    r = client.put("/api/settings", json={"voice": "cedar"}, headers={"X-CSRF-Token": token[:-2] + "xx"})
    assert r.status_code == 403
    r = client.put("/api/settings", json={"voice": "cedar"}, headers={"X-CSRF-Token": token})
    assert r.status_code == 200
    # Reads don't need it.
    assert client.get("/api/settings").status_code == 200


def test_logout_needs_the_token_too(client):
    token = client.headers.pop("X-CSRF-Token")
    assert client.post("/api/auth/logout").status_code == 403
    assert client.get("/api/auth/me").status_code == 200
    assert client.post("/api/auth/logout", headers={"X-CSRF-Token": token}).status_code == 204


def test_me_returns_the_same_token_and_each_session_gets_its_own(anon_client):
    create_account(anon_client)
    first = login(anon_client).json()["csrf_token"]
    assert anon_client.get("/api/auth/me").json()["csrf_token"] == first
    second = login(anon_client).json()["csrf_token"]
    assert second != first and len(second) >= 40
    # The old session's token doesn't work for the new session.
    r = anon_client.put("/api/settings", json={"voice": "cedar"}, headers={"X-CSRF-Token": first})
    assert r.status_code == 403


def test_sign_in_works_without_a_token_even_with_an_old_cookie(anon_client):
    create_account(anon_client)
    login(anon_client)
    anon_client.headers.pop("X-CSRF-Token")
    # Logging in again from a page that lost its token (e.g. after a reload) must still work.
    r = anon_client.post("/api/auth/login", json={"email": TEST_EMAIL, "password": TEST_PASSWORD})
    assert r.status_code == 200


def test_tab_close_save_with_token(client):
    """The tab-close save (fetch keepalive) sends the token header like any other request."""
    from tests.test_presentation import payload

    import json

    r = client.post("/api/presentation/sessions", content=json.dumps(payload()), headers={"Content-Type": "text/plain"})
    assert r.status_code == 201
    token = client.headers.pop("X-CSRF-Token")
    r = client.post("/api/presentation/sessions", content=json.dumps(payload()), headers={"Content-Type": "text/plain"})
    assert r.status_code == 403
    client.headers["X-CSRF-Token"] = token


# ---- headers --------------------------------------------------------------------------

def test_security_headers_on_api_responses(client):
    r = client.get("/api/settings")
    h = r.headers
    assert h["x-content-type-options"] == "nosniff"
    assert h["x-frame-options"] == "DENY"
    assert h["referrer-policy"] == "no-referrer"
    assert "default-src 'none'" in h["content-security-policy"] and "frame-ancestors 'none'" in h["content-security-policy"]
    assert h["cache-control"] == "no-store"
    assert "strict-transport-security" not in h  # development
    assert "server" not in h


def test_hsts_only_in_production_over_https(tmp_path):
    with TestClient(create_app(make_settings(tmp_path, app_env="production")), base_url="https://testserver") as c:
        assert "max-age=31536000" in c.get("/api/health").headers["strict-transport-security"]
    with TestClient(create_app(make_settings(tmp_path, app_env="production"))) as c:
        assert "strict-transport-security" not in c.get("/api/health").headers


def test_api_docs_only_in_development(tmp_path, anon_client):
    assert anon_client.get("/docs").status_code == 200
    with TestClient(create_app(make_settings(tmp_path, app_env="production"))) as c:
        for path in ("/docs", "/redoc", "/openapi.json"):
            assert c.get(path).status_code == 404


# ---- limits ---------------------------------------------------------------------------

def test_large_json_bodies_are_rejected(client):
    big = {"voice": "x" * 1_100_000}
    r = client.put("/api/settings", json=big)
    assert r.status_code == 413 and r.json()["error"]["code"] == "payload_too_large"


def test_streamed_large_body_is_rejected(client):
    def chunks():
        for _ in range(20):
            yield b"x" * 100_000

    r = client.put("/api/settings", content=chunks(), headers={"Content-Type": "application/json"})
    assert r.status_code == 413


def test_practice_recordings_may_be_larger(client):
    # 2 MB is over the JSON limit but within the recording limit: it reaches the route (404: no such item).
    r = client.post("/api/practice/items/999/attempts", content=b"\x00" * 2_000_000, headers={"Content-Type": "audio/webm"})
    assert r.status_code != 413


def test_write_rate_limit(tmp_path):
    from tests.conftest import signed_in

    with signed_in(create_app(make_settings(tmp_path, write_limit_per_minute=5))) as c:
        codes = [c.put("/api/settings", json={"voice": "cedar"}).status_code for _ in range(6)]
        # The sign-in counted as one change.
        assert codes[:4] == [200] * 4 and codes[-1] == 429


# ---- errors ---------------------------------------------------------------------------

def test_validation_errors_never_echo_submitted_values(anon_client):
    secret = "my-secret-password-" * 20
    r = anon_client.post("/api/auth/login", json={"email": "a@b.co", "password": secret})
    assert r.status_code == 422
    body = r.json()
    assert body["error"]["code"] == "validation_error" and secret not in r.text and "input" not in r.text
    assert body["error"]["fields"][0]["field"] == "password"


def test_absurd_ids_are_not_found(client):
    for url in ("/api/sessions/99999999999999999999", "/api/learning/collections/99999999999999999999", "/api/writing/-1"):
        assert client.get(url).status_code == 404, url


def test_unknown_routes_use_the_standard_error_shape(client):
    r = client.get("/api/nope")
    assert r.status_code == 404 and r.json() == {"error": {"code": "not_found", "message": "Not found."}}
    r = client.patch("/api/settings", json={})
    assert r.status_code == 405 and r.json()["error"]["code"] == "method_not_allowed"


def test_wildcard_cors_is_refused(tmp_path):
    with pytest.raises(ValueError):
        make_settings(tmp_path, cors_origins="*")
