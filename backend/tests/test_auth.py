"""Login, logout, registration, sessions and the protections around them."""

import re
import sqlite3
from datetime import timedelta

import pytest
from fastapi.testclient import TestClient

from app.core.time import utcnow
from app.main import create_app
from tests.conftest import TEST_EMAIL, TEST_PASSWORD, create_account, login, make_settings

PUBLIC = {"/api/health", "/api/auth/config", "/api/auth/login", "/api/auth/register", "/api/auth/logout"}


def run_db(client, fn):
    async def go():
        async with client.app.state.db.sessionmaker() as db:
            result = await fn(db)
            await db.commit()
            return result

    return client.portal.call(go)


def session_cookie(client):
    return client.cookies.get("ec_session")


def set_cookie_header(response) -> str:
    return response.headers.get("set-cookie", "")


# ---- every API route needs a login ----------------------------------------------------

def test_every_protected_route_rejects_anonymous_requests(anon_client):
    paths = anon_client.app.openapi()["paths"]
    checked = 0
    for path, ops in paths.items():
        if path in PUBLIC:
            continue
        url = re.sub(r"\{[^}]+\}", "1", path)
        for method in ops:
            r = anon_client.request(method.upper(), url, json={})
            assert r.status_code == 401, f"{method.upper()} {path} -> {r.status_code}"
            assert r.json()["error"]["code"] == "not_authenticated"
            checked += 1
    assert checked >= 30


def test_health_and_auth_config_are_public(anon_client):
    assert anon_client.get("/api/health").status_code == 200
    cfg = anon_client.get("/api/auth/config").json()
    assert cfg == {"registration_mode": "invite", "needs_setup": True}
    assert anon_client.get("/api/auth/me").status_code == 401


def test_fresh_install_creates_no_default_user(anon_client):
    count = run_db(anon_client, lambda db: _count_users(db))
    assert count == 0


async def _count_users(db):
    from sqlalchemy import func, select

    from app.models import User

    return (await db.execute(select(func.count()).select_from(User))).scalar_one()


# ---- login / logout -------------------------------------------------------------------

def test_login_sets_httponly_cookie_and_me_works(anon_client):
    create_account(anon_client)
    r = login(anon_client)
    assert r.json()["email"] == TEST_EMAIL and r.json()["name"] == "Learner"
    header = set_cookie_header(r).lower()
    assert "ec_session=" in header and "httponly" in header and "samesite=lax" in header and "path=/" in header
    assert "secure" not in header  # plain http://testserver: no Secure flag in dev
    assert "max-age" not in header  # no "Remember me": browser-session cookie
    assert anon_client.get("/api/auth/me").json()["email"] == TEST_EMAIL
    assert anon_client.get("/api/settings").status_code == 200
    assert anon_client.get("/api/auth/config").json()["needs_setup"] is False


def test_email_is_case_insensitive(anon_client):
    create_account(anon_client)
    login(anon_client, email="  Learner@Example.COM ")


def test_remember_me_sets_a_persistent_cookie(anon_client):
    create_account(anon_client)
    r = login(anon_client, remember=True)
    assert f"max-age={30 * 86400}" in set_cookie_header(r).lower()


def test_wrong_password_and_unknown_email_get_the_same_answer(anon_client):
    create_account(anon_client)
    a = anon_client.post("/api/auth/login", json={"email": TEST_EMAIL, "password": "wrong password!!"})
    b = anon_client.post("/api/auth/login", json={"email": "nobody@example.com", "password": "wrong password!!"})
    assert a.status_code == b.status_code == 401
    assert a.json() == b.json() == {"error": {"code": "invalid_credentials", "message": "Email or password is incorrect."}}
    assert "set-cookie" not in a.headers


def test_login_rejects_unknown_fields(anon_client):
    create_account(anon_client)
    r = anon_client.post("/api/auth/login", json={"email": TEST_EMAIL, "password": TEST_PASSWORD, "user_id": 99})
    assert r.status_code == 422


def test_repeated_failures_are_throttled_temporarily(anon_client):
    create_account(anon_client)
    for _ in range(5):
        assert anon_client.post("/api/auth/login", json={"email": TEST_EMAIL, "password": "nope nope nope"}).status_code == 401
    r = anon_client.post("/api/auth/login", json={"email": TEST_EMAIL, "password": TEST_PASSWORD})
    assert r.status_code == 429 and r.json()["error"]["code"] == "login_throttled"

    # Throttling is temporary: once the failures are older than the window, sign-in works again.
    async def age(db):
        from sqlalchemy import update

        from app.models import LoginAttempt

        await db.execute(update(LoginAttempt).values(created_at=utcnow() - timedelta(minutes=16)))

    run_db(anon_client, age)
    login(anon_client)


def test_guesses_sent_at_the_same_moment_are_throttled_too(anon_client):
    from concurrent.futures import ThreadPoolExecutor

    create_account(anon_client)
    guess = {"email": TEST_EMAIL, "password": "nope nope nope"}
    with ThreadPoolExecutor(12) as pool:
        codes = list(pool.map(lambda _: anon_client.post("/api/auth/login", json=guess).status_code, range(12)))
    assert codes.count(401) == 5 and codes.count(429) == 7


def test_successful_login_clears_failures(anon_client):
    create_account(anon_client)
    for _ in range(4):
        anon_client.post("/api/auth/login", json={"email": TEST_EMAIL, "password": "nope nope nope"})
    login(anon_client)
    for _ in range(4):
        anon_client.post("/api/auth/login", json={"email": TEST_EMAIL, "password": "nope nope nope"})
    login(anon_client)


def test_logout_revokes_the_session_on_the_server(anon_client):
    create_account(anon_client)
    login(anon_client)
    token = session_cookie(anon_client)
    r = anon_client.post("/api/auth/logout")
    assert r.status_code == 204
    assert 'ec_session=""' in set_cookie_header(r) or "max-age=0" in set_cookie_header(r).lower()
    assert anon_client.get("/api/settings").status_code == 401
    # Replaying the old cookie (e.g. a copy kept by an attacker) no longer works.
    anon_client.cookies.set("ec_session", token)
    assert anon_client.get("/api/settings").status_code == 401


def test_each_login_gets_a_new_token_and_replaces_the_old_one(anon_client):
    create_account(anon_client)
    login(anon_client)
    first = session_cookie(anon_client)
    login(anon_client)
    second = session_cookie(anon_client)
    assert first != second
    anon_client.cookies.set("ec_session", first)
    assert anon_client.get("/api/auth/me").status_code == 401


def test_tokens_are_stored_only_as_fingerprints(anon_client, settings):
    create_account(anon_client)
    login(anon_client)
    token = session_cookie(anon_client)
    db = sqlite3.connect(settings.database_url.split(":///", 1)[1])
    hashes = [r[0] for r in db.execute("select token_hash from auth_sessions")]
    assert token not in hashes and all(len(h) == 64 for h in hashes)
    password_hash = db.execute("select password_hash from users").fetchone()[0]
    assert password_hash.startswith("$argon2id$") and TEST_PASSWORD not in password_hash


@pytest.mark.parametrize("field", ["expires_at", "last_seen_at"])
def test_expired_and_idle_sessions_are_rejected(anon_client, field):
    create_account(anon_client)
    login(anon_client)

    async def expire(db):
        from sqlalchemy import update

        from app.models import AuthSession

        when = utcnow() - timedelta(days=8)
        await db.execute(update(AuthSession).values(**{field: when}))

    run_db(anon_client, expire)
    r = anon_client.get("/api/settings")
    assert r.status_code == 401 and r.json()["error"]["code"] == "not_authenticated"


def test_deactivated_user_is_signed_out(anon_client):
    create_account(anon_client)
    login(anon_client)

    async def deactivate(db):
        from sqlalchemy import update

        from app.models import User

        await db.execute(update(User).values(is_active=False))

    run_db(anon_client, deactivate)
    assert anon_client.get("/api/settings").status_code == 401


# ---- HTTPS / tunnel / production cookies ----------------------------------------------

def test_cookie_is_secure_when_the_browser_uses_https(anon_client):
    create_account(anon_client)
    # Through the Cloudflare tunnel the browser's Origin is https://… and Host matches it.
    host = "abc.trycloudflare.com"
    r = anon_client.post(
        "/api/auth/login",
        json={"email": TEST_EMAIL, "password": TEST_PASSWORD},
        headers={"origin": f"https://{host}", "host": host},
    )
    assert r.status_code == 200, r.text
    assert "secure" in set_cookie_header(r).lower()


def test_production_uses_host_prefixed_secure_cookie(tmp_path):
    with TestClient(create_app(make_settings(tmp_path, app_env="production"))) as c:
        create_account(c)
        r = c.post("/api/auth/login", json={"email": TEST_EMAIL, "password": TEST_PASSWORD})
        header = set_cookie_header(r)
        assert header.startswith("__Host-ec_session=") and "secure" in header.lower() and "domain" not in header.lower()


def test_production_refuses_insecure_cookie_setting(tmp_path):
    with pytest.raises(ValueError):
        make_settings(tmp_path, app_env="production", cookie_secure="false")


# ---- cross-site protection and caching ------------------------------------------------

def test_cross_site_writes_are_blocked(client):
    r = client.put("/api/settings", json={"voice": "cedar"}, headers={"origin": "https://evil.example"})
    assert r.status_code == 403 and r.json()["error"]["code"] == "cross_site_blocked"
    r = client.post("/api/auth/logout", headers={"sec-fetch-site": "cross-site"})
    assert r.status_code == 403
    assert client.get("/api/auth/me").status_code == 200  # still signed in


def test_same_origin_writes_are_allowed(client):
    ok = client.put("/api/settings", json={"voice": "cedar"}, headers={"origin": "http://testserver", "sec-fetch-site": "same-origin"})
    assert ok.status_code == 200
    ok = client.put("/api/settings", json={"voice": "marin"}, headers={"origin": "http://localhost:5173"})
    assert ok.status_code == 200  # listed in CORS_ORIGINS


def test_api_responses_are_not_cached(client):
    assert client.get("/api/settings").headers["cache-control"] == "no-store"


# ---- registration ---------------------------------------------------------------------

def make_invite(client, days=7):
    from app.services.auth_service import AuthService

    async def go(db):
        code, _ = await AuthService(db, client.app.state.settings).create_invite(days=days)
        return code

    return run_db(client, go)


def register(client, **overrides):
    body = {"name": "Priya Shah", "email": "priya@example.com", "password": "a long and unusual phrase"}
    body.update(overrides)
    return client.post("/api/auth/register", json=body)


def test_invite_mode_requires_a_valid_code(anon_client):
    assert register(anon_client).json()["error"]["code"] == "invalid_invite"
    assert register(anon_client, invite_code="AAAAA-BBBBB-CCCCC-DDDDD").status_code == 400
    code = make_invite(anon_client)
    r = register(anon_client, invite_code=code.lower())  # codes are not case-sensitive
    assert r.status_code == 201, r.text
    assert r.json()["email"] == "priya@example.com"
    assert anon_client.get("/api/settings").json()["preferred_provider"] == "openai"  # signed in, defaults created
    # Single use.
    anon_client.post("/api/auth/logout")
    assert register(anon_client, email="other@example.com", invite_code=code).json()["error"]["code"] == "invalid_invite"


def test_nobody_without_a_code_can_find_out_who_has_an_account(anon_client):
    create_account(anon_client)
    assert register(anon_client, email=TEST_EMAIL).json()["error"]["code"] == "invalid_invite"
    code = make_invite(anon_client)
    assert register(anon_client, email=TEST_EMAIL, invite_code=code).json()["error"]["code"] == "email_taken"


def test_expired_invite_is_rejected(anon_client):
    code = make_invite(anon_client)

    async def expire(db):
        from sqlalchemy import update

        from app.models import Invite

        await db.execute(update(Invite).values(expires_at=utcnow() - timedelta(minutes=1)))

    run_db(anon_client, expire)
    assert register(anon_client, invite_code=code).status_code == 400


def test_invite_is_not_used_up_by_a_failed_registration(anon_client):
    code = make_invite(anon_client)
    assert register(anon_client, invite_code=code, password="password123").status_code == 422
    assert register(anon_client, invite_code=code).status_code == 201


def test_registration_validation(tmp_path):
    with TestClient(create_app(make_settings(tmp_path, registration_mode="open"))) as c:
        assert register(c, email="not-an-email").status_code == 422
        assert register(c, name="   ").status_code == 422
        r = register(c, password="short")
        assert r.status_code == 422 and "at least 10" in r.json()["error"]["message"]
        assert register(c, password="qwertyuiop").json()["error"]["code"] == "weak_password"
        assert register(c, password="priya-was-here-2026").json()["error"]["code"] == "weak_password"  # contains the email name
        assert register(c, is_admin=True).status_code == 422  # unknown fields rejected
        assert register(c).status_code == 201
        c.post("/api/auth/logout")
        r = register(c, email="PRIYA@example.com")
        assert r.status_code == 409 and r.json()["error"]["code"] == "email_taken"


def test_closed_registration(tmp_path):
    with TestClient(create_app(make_settings(tmp_path, registration_mode="closed"))) as c:
        r = register(c)
        assert r.status_code == 403 and r.json()["error"]["code"] == "registration_closed"


def test_registration_is_rate_limited(tmp_path):
    with TestClient(create_app(make_settings(tmp_path, registration_mode="open", register_limit_per_hour=2))) as c:
        register(c, email="a1@example.com")
        register(c, email="a2@example.com")
        assert register(c, email="a3@example.com").status_code == 429


# ---- admin commands -------------------------------------------------------------------

def prompts(*answers):
    it = iter(answers)
    return lambda _msg: next(it)


def test_claim_existing_user_keeps_all_data(tmp_path, openai_mock):
    """Simulates the upgrade: data created before login existed becomes the claimed account's."""
    from scripts import create_user
    from tests.conftest import TEST_KEY, mock_valid_key

    settings = make_settings(tmp_path)
    mock_valid_key(openai_mock)
    with TestClient(create_app(settings)) as c:
        # A pre-login database: one user with no email, its settings, a saved key and a practice summary.
        async def legacy(db):
            from app.models import User
            from app.services.provider_service import ProviderService
            from app.services.settings_service import create_default_settings

            user = User(display_name="Learner", english_level="advanced")
            db.add(user)
            await db.flush()
            await create_default_settings(db, c.app.state.registry, user.id)
            await db.commit()
            await ProviderService(db, c.app.state.registry, c.app.state.box).save_key(user.id, "openai", TEST_KEY)
            return user.id

        legacy_id = run_db(c, legacy)
        assert c.post("/api/auth/login", json={"email": TEST_EMAIL, "password": TEST_PASSWORD}).status_code == 401

    assert create_user.main(["--email", "Me@Example.com", "--claim-existing"], settings=settings, prompt=prompts(TEST_PASSWORD, TEST_PASSWORD)) == 0

    with TestClient(create_app(settings)) as c:
        r = login(c, email="me@example.com")
        assert r.json()["id"] == legacy_id and r.json()["name"] == "Learner"
        providers = c.get("/api/providers").json()
        assert providers[0]["status"] == "valid"  # the encrypted key still decrypts for the same user id
        assert c.get("/api/auth/config").json()["needs_setup"] is False

    # Only one pre-login user can be claimed.
    assert create_user.main(["--email", "x@example.com", "--claim-existing"], settings=settings, prompt=prompts()) == 1


def test_create_user_command_rejects_weak_or_mismatched_passwords(tmp_path, capsys):
    from scripts import create_user

    settings = make_settings(tmp_path)
    answers = prompts("short", "a fine long phrase", "different phrase!", "a fine long phrase", "a fine long phrase")
    assert create_user.main(["--email", "me@example.com", "--name", "Me"], settings=settings, prompt=answers) == 0
    out = capsys.readouterr().out
    assert "at least 10" in out and "don't match" in out and "a fine long phrase" not in out
    assert create_user.main(["--email", "me@example.com", "--name", "Me"], settings=settings, prompt=prompts()) == 1


def test_reset_password_command_signs_out_everywhere(tmp_path):
    from scripts import reset_password

    settings = make_settings(tmp_path)
    with TestClient(create_app(settings)) as c:
        create_account(c)
        login(c)
        token = session_cookie(c)
    assert reset_password.main(["--email", TEST_EMAIL], settings=settings, prompt=prompts("brand new passphrase", "brand new passphrase")) == 0
    with TestClient(create_app(settings)) as c:
        c.cookies.set("ec_session", token)
        assert c.get("/api/auth/me").status_code == 401
        assert c.post("/api/auth/login", json={"email": TEST_EMAIL, "password": TEST_PASSWORD}).status_code == 401
        login(c, password="brand new passphrase")


def test_invite_command(tmp_path, capsys):
    from scripts import invite

    settings = make_settings(tmp_path)
    assert invite.main(["--days", "2", "--note", "Priya"], settings=settings) == 0
    code = re.search(r"[A-Z2-9]{5}(-[A-Z2-9]{5}){3}", capsys.readouterr().out).group(0)
    assert invite.main(["--list"], settings=settings) == 0
    assert "open" in capsys.readouterr().out
    with TestClient(create_app(settings)) as c:
        assert register(c, invite_code=code).status_code == 201
    assert invite.main(["--days", "99"], settings=settings) == 2


# ---- migration and backup -------------------------------------------------------------

def test_migration_0008_keeps_existing_rows_and_backs_up(tmp_path):
    from alembic import command

    from app.db.migrate import alembic_config, upgrade_to_head

    path = tmp_path / "m.db"
    url = f"sqlite+aiosqlite:///{path.as_posix()}"
    cfg = alembic_config(url)
    command.upgrade(cfg, "0007")
    db = sqlite3.connect(path)
    db.execute("insert into users (id, display_name, english_level) values (1, 'Learner', 'advanced')")
    db.execute(
        "insert into user_settings (user_id, preferred_provider, realtime_model, transcription_model, voice, default_level, default_duration_min, store_audio)"
        " values (1, 'openai', 'm', 't', 'marin', 'advanced', 10, 0)"
    )
    db.commit()
    db.close()

    upgrade_to_head(url)
    backups = list((tmp_path / "backups").glob("m-before-*.db"))
    assert len(backups) == 1
    assert sqlite3.connect(backups[0]).execute("select version_num from alembic_version").fetchone()[0] == "0007"

    db = sqlite3.connect(path)
    assert db.execute("select id, display_name, email, password_hash, is_active from users").fetchall() == [(1, "Learner", None, None, 1)]
    assert db.execute("select count(*) from user_settings").fetchone()[0] == 1
    db.close()

    upgrade_to_head(url)  # nothing to migrate: no new backup
    assert len(list((tmp_path / "backups").glob("m-before-*.db"))) == 1

    command.downgrade(cfg, "0007")
    db = sqlite3.connect(path)
    assert db.execute("select id, display_name from users").fetchall() == [(1, "Learner")]
    assert "email" not in [r[1] for r in db.execute("pragma table_info(users)")]


# ---- logging --------------------------------------------------------------------------

def test_passwords_and_tokens_are_redacted_in_logs():
    import json
    import logging

    from app.core.logging import JsonFormatter

    record = logging.LogRecord("t", logging.INFO, "", 0, "x", (), None)
    record.password = "hunter2hunter2"
    record.cookie = "ec_session=abc"
    record.token = "tok"
    out = json.loads(JsonFormatter().format(record))
    assert out["password"] == out["cookie"] == out["token"] == "[REDACTED]"


def test_password_hashing_unit():
    from app.core.passwords import check_password_rules, hash_password, needs_rehash, verify_password, PasswordPolicyError

    h = hash_password("a long and unusual phrase")
    assert h.startswith("$argon2id$") and verify_password(h, "a long and unusual phrase")
    assert not verify_password(h, "a long and unusual phrasE")
    assert not verify_password("not-a-hash", "x")
    assert not needs_rehash(h)
    for bad in ["short", "x" * 129, "Password123", "abcabcabcabc", "aaaaabbbbb"]:
        with pytest.raises(PasswordPolicyError):
            check_password_rules(bad)
    check_password_rules("my cat sleeps all day")
