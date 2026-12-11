"""Account page: change your name and your password."""

from fastapi.testclient import TestClient

from app.main import create_app
from tests.conftest import TEST_EMAIL, TEST_PASSWORD, create_account, login

NEW_PASSWORD = "a brand new sentence for testing"


def test_update_name(client):
    r = client.patch("/api/auth/me", json={"name": "  Asha   Rao "})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["name"] == "Asha Rao"
    assert body["email"] == TEST_EMAIL
    assert body["csrf_token"]
    assert client.get("/api/auth/me").json()["name"] == "Asha Rao"


def test_update_name_rejects_blank_and_extra_fields(client):
    assert client.patch("/api/auth/me", json={"name": "   "}).status_code == 422
    # Email and other fields can't be changed through this endpoint.
    r = client.patch("/api/auth/me", json={"name": "Ok", "email": "other@example.com"})
    assert r.status_code == 422
    r = client.patch("/api/auth/me", json={"name": "Ok", "is_active": False})
    assert r.status_code == 422
    assert client.get("/api/auth/me").json()["email"] == TEST_EMAIL


def test_account_changes_need_login_and_csrf(anon_client, client):
    assert anon_client.patch("/api/auth/me", json={"name": "X"}).status_code == 401
    assert anon_client.post("/api/auth/password", json={"current_password": "x", "new_password": NEW_PASSWORD}).status_code == 401
    token = client.headers.pop("X-CSRF-Token")
    assert client.patch("/api/auth/me", json={"name": "X"}).status_code == 403
    assert client.post("/api/auth/password", json={"current_password": TEST_PASSWORD, "new_password": NEW_PASSWORD}).status_code == 403
    client.headers["X-CSRF-Token"] = token


def test_change_password_signs_out_other_devices_and_keeps_this_one(settings):
    app = create_app(settings)
    with TestClient(app) as phone, TestClient(app) as laptop:
        create_account(laptop)
        login(laptop)
        login(phone)
        old_cookie = laptop.cookies.get("ec_session")
        r = laptop.post("/api/auth/password", json={"current_password": TEST_PASSWORD, "new_password": NEW_PASSWORD})
        assert r.status_code == 200, r.text
        assert "HttpOnly" in r.headers["set-cookie"]
        # This browser got a fresh session token and CSRF token and stays signed in.
        assert laptop.cookies.get("ec_session") != old_cookie
        laptop.headers["X-CSRF-Token"] = r.json()["csrf_token"]
        assert laptop.get("/api/auth/me").status_code == 200
        assert laptop.patch("/api/auth/me", json={"name": "Still here"}).status_code == 200
        # The other device is signed out.
        assert phone.get("/api/auth/me").status_code == 401
        # The old password no longer works; the new one does.
        assert phone.post("/api/auth/login", json={"email": TEST_EMAIL, "password": TEST_PASSWORD}).status_code == 401
        login(phone, password=NEW_PASSWORD)


def test_change_password_requires_correct_current_password(client):
    r = client.post("/api/auth/password", json={"current_password": "wrong password here", "new_password": NEW_PASSWORD})
    assert r.status_code == 400
    assert r.json()["error"]["code"] == "wrong_password"
    assert client.get("/api/auth/me").status_code == 200  # still signed in


def test_change_password_applies_password_rules(client):
    for weak in ["short", "password123", TEST_PASSWORD]:
        r = client.post("/api/auth/password", json={"current_password": TEST_PASSWORD, "new_password": weak})
        assert r.status_code == 422, weak
    # Nothing changed: the old password still works.
    login(client)


def test_change_password_is_rate_limited(client):
    codes = [
        client.post("/api/auth/password", json={"current_password": "wrong password here", "new_password": NEW_PASSWORD}).status_code
        for _ in range(6)
    ]
    assert codes[:5] == [400] * 5
    assert codes[5] == 429


def test_password_never_echoed(client):
    secret = "my-secret-current-pw"
    r = client.post("/api/auth/password", json={"current_password": secret, "new_password": "x"})
    assert secret not in r.text
