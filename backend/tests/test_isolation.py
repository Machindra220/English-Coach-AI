"""User A's records are invisible and untouchable for user B, whatever ids B sends."""

from httpx import Response

from tests.conftest import TEST_KEY, create_account, login, mock_valid_key
from tests.test_analysis import analysis_payload, responses_body, run_session, wait_report
from tests.test_presentation import payload as presentation_payload
from tests.test_writing import TEXT, writing_payload

B_EMAIL = "b@example.com"
B_PASSWORD = "another long passphrase"


def test_user_b_cannot_read_change_or_delete_user_a_records(client, openai_mock):
    # ---- user A (already signed in) creates one of everything ----
    mock_valid_key(openai_mock)
    assert client.put("/api/providers/openai/key", json={"api_key": TEST_KEY}).status_code == 200
    client.put("/api/settings", json={"voice": "cedar", "auto_analyze": True})
    openai_mock.post("/responses").mock(return_value=Response(200, json=responses_body(analysis_payload())))
    sid = run_session(client)
    assert wait_report(client, sid)["status"] == "completed"
    correction_id = client.get("/api/practice/items").json()["items"][0]["id"]
    vocab_id = client.get("/api/vocabulary").json()["items"][0]["id"]

    openai_mock.post("/responses").mock(return_value=Response(200, json=responses_body(writing_payload())))
    writing = client.post("/api/writing", json={"kind": "email", "context": "Update", "text": TEXT})
    assert writing.status_code == 201, writing.text
    writing_id = writing.json()["id"]
    pres_id = client.post("/api/presentation/sessions", json=presentation_payload()).json()["id"]
    a_stats = client.get("/api/stats/summary").json()
    assert a_stats["total_sessions"] == 1

    # ---- switch to user B ----
    client.post("/api/auth/logout")
    create_account(client, B_EMAIL, B_PASSWORD, name="Bea")
    login(client, B_EMAIL, B_PASSWORD)
    assert client.get("/api/auth/me").json()["email"] == B_EMAIL

    reads = [
        f"/api/sessions/{sid}",
        f"/api/sessions/{sid}/report",
        f"/api/writing/{writing_id}",
        f"/api/presentation/sessions/{pres_id}",
        f"/api/practice/items/{correction_id}/speech",
        f"/api/vocabulary/{vocab_id}/speech",
    ]
    for url in reads:
        r = client.get(url)
        assert r.status_code == 404, f"GET {url} -> {r.status_code} {r.text[:200]}"

    writes = [
        ("POST", f"/api/sessions/{sid}/messages", {"messages": [{"provider_item_id": "x", "role": "user", "text": "hi", "sequence": 99}]}),
        ("POST", f"/api/sessions/{sid}/usage", {"input_text_tokens": 1}),
        ("POST", f"/api/sessions/{sid}/heartbeat", None),
        ("POST", f"/api/sessions/{sid}/end", {"reason": "user_ended"}),
        ("POST", f"/api/sessions/{sid}/report", None),
        ("POST", f"/api/sessions/{sid}/reconnect", {}),
        ("PUT", f"/api/practice/items/{correction_id}/status", {"status": "learned"}),
        ("PUT", f"/api/vocabulary/{vocab_id}/status", {"status": "learned"}),
        ("POST", f"/api/writing/{writing_id}/exercises/{0}/attempts", {"answer": "I need to finish the slides."}),
        ("DELETE", f"/api/writing/{writing_id}", None),
        ("DELETE", f"/api/presentation/sessions/{pres_id}", None),
        ("POST", f"/api/presentation/sessions/{pres_id}/plan", None),
    ]
    for method, url, body in writes:
        r = client.request(method, url, json=body)
        assert r.status_code in (400, 404, 422), f"{method} {url} -> {r.status_code} {r.text[:200]}"
        assert r.status_code != 200

    recording = client.post(f"/api/practice/items/{correction_id}/attempts", content=b"x" * 2000, headers={"Content-Type": "audio/webm"})
    assert recording.status_code == 404

    # Lists and summaries only show B's (empty) data.
    assert client.get("/api/sessions").json()["total"] == 0
    assert client.get("/api/practice/items").json()["total"] == 0
    assert client.get("/api/vocabulary").json()["total"] == 0
    assert client.get("/api/writing").json()["total"] == 0
    assert client.get("/api/presentation/sessions").json()["total"] == 0
    assert client.get("/api/stats/summary").json()["total_sessions"] == 0
    assert client.get("/api/usage").json()["areas"] == []
    analytics = client.get("/api/analytics").json()
    assert analytics["total_sessions"] == 0 and analytics["vocabulary_total"] == 0
    # B has their own settings and no saved key; A's key is never visible.
    assert client.get("/api/settings").json()["voice"] != "cedar"
    providers = client.get("/api/providers")
    assert providers.json()[0]["status"] == "not_configured" and TEST_KEY[-4:] not in providers.text
    # Starting a session as B can't use A's key.
    r = client.post("/api/sessions", json={"topic_key": "office", "level": "intermediate", "duration_min": 10})
    assert r.status_code == 400 and r.json()["error"]["code"] == "api_key_missing"
    # B removing "their" key doesn't touch A's.
    client.delete("/api/providers/openai/key")

    # ---- back to A: nothing changed ----
    client.post("/api/auth/logout")
    login(client)
    assert client.get(f"/api/sessions/{sid}").status_code == 200
    assert client.get(f"/api/writing/{writing_id}").status_code == 200
    assert client.get(f"/api/presentation/sessions/{pres_id}").status_code == 200
    assert client.get("/api/practice/items").json()["items"][0]["status"] != "learned"
    assert client.get("/api/vocabulary").json()["items"][0]["status"] != "learned"
    assert client.get("/api/providers").json()[0]["status"] == "valid"
    assert client.get("/api/settings").json()["voice"] == "cedar"


def test_every_route_with_an_id_is_covered_by_the_isolation_tests(client):
    """A new route that takes an id must be added to the test above or to test_learning_security.py."""
    import re
    from pathlib import Path

    here = Path(__file__).parent
    tested = "".join((here / name).read_text(encoding="utf-8") for name in ("test_isolation.py", "test_learning_security.py"))
    tested = re.sub(r"\{[^{}]*\}", "{}", tested.replace("{base}", "/api/learning"))
    paths = client.app.openapi()["paths"]
    own = [p for p in paths if re.search(r"_id\}", p)]
    assert len(own) > 30
    # The upload is sent with the upload() helper.
    missing = [p for p in own if re.sub(r"\{[^}]*\}", "{}", p) not in tested and not p.endswith("/files")]
    assert missing == []
