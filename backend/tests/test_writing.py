"""Phase 4: writing practice and provider comparison."""

import json

import pytest
import respx
from httpx import Response

from tests.conftest import signed_in, OPENAI
from tests.test_analysis import analysis_payload, responses_body, run_session, wait_report
from tests.test_gemini import GEMINI, GKEY, gen_response, token_response

TEXT = "Hi team, I want to informed you that the report will send tomorrow. Please let me know if any question."


def writing_payload(**overrides):
    data = {
        "summary": "Clear message. Watch verb forms after 'to' and passive voice.",
        "corrected": "Hi team, I want to inform you that the report will be sent tomorrow. Please let me know if you have any questions.",
        "natural": "Hi team, just a heads-up: the report will go out tomorrow. Let me know if you have any questions.",
        "professional": "Hi team,\n\nPlease note that the report will be sent tomorrow. Let me know if you have any questions.",
        "changes": [
            {"original": "to informed", "improved": "to inform", "explanation": "Use the base verb after 'to'.", "category": "verb_form", "is_mistake": True},
            {"original": "will send", "improved": "will be sent", "explanation": "The report doesn't send itself: use the passive.", "category": "verb_form", "is_mistake": True},
            {"original": "if any question", "improved": "if you have any questions", "explanation": "This needs a subject and verb.", "category": "sentence_structure", "is_mistake": True},
            {"original": "Hi team", "improved": "Hi team", "explanation": "Unchanged", "category": "other", "is_mistake": False},
        ],
        "vocabulary": [{"original": "I want to inform you", "suggestion": "Please note", "why": "Shorter and more professional."}],
        "exercises": [
            {"instruction": "Fix the verb after 'to'.", "sentence": "I need to finished the slides.", "model_answer": "I need to finish the slides."},
            {"instruction": "Use the passive.", "sentence": "The invoice will pay on Friday.", "model_answer": "The invoice will be paid on Friday."},
            {"instruction": "Add a subject and verb.", "sentence": "Tell me if any problem.", "model_answer": "Tell me if you have any problems."},
        ],
    }
    data.update(overrides)
    return data


@pytest.fixture
def submitted(configured_client, openai_mock):
    route = openai_mock.post("/responses").mock(return_value=Response(200, json=responses_body(writing_payload())))
    r = configured_client.post("/api/writing", json={"kind": "email", "context": "Update to my team", "text": TEXT})
    assert r.status_code == 201, r.text
    return r.json(), route


def test_submit_returns_side_by_side_versions(configured_client, submitted):
    data, route = submitted
    sent = json.loads(route.calls[0].request.content)
    assert sent["model"] == "gpt-6.1-terra" and sent["text"]["format"]["name"] == "writing_feedback"
    prompt = json.dumps(sent["input"])
    assert "work email" in prompt and "Update to my team" in prompt and "to informed" in prompt
    assert data["original_text"] == TEXT
    assert data["corrected_text"].startswith("Hi team, I want to inform you")
    assert data["natural_text"] and data["professional_text"].startswith("Hi team,\n\nPlease note")
    # The unchanged "change" is dropped.
    assert [c["original"] for c in data["changes"]] == ["to informed", "will send", "if any question"]
    assert data["mistake_count"] == 3 and data["changes"][0]["category_label"]
    assert [e["index"] for e in data["exercises"]] == [0, 1, 2] and data["exercises"][0]["attempts"] == 0
    assert data["provider"] == "openai" and data["estimated_cost_usd"] > 0
    assert configured_client.get(f"/api/writing/{data['id']}").json() == data


def test_validation(configured_client):
    assert configured_client.post("/api/writing", json={"text": "  "}).status_code == 422
    assert configured_client.post("/api/writing", json={"text": "x" * 4001}).status_code == 422
    assert configured_client.post("/api/writing", json={"text": "hello there", "kind": "poem"}).status_code == 422


def test_requires_a_key(client):
    r = client.post("/api/writing", json={"text": "I has a question about it."})
    assert r.status_code >= 400 and r.json()["error"]["code"] in ("api_key_missing", "not_configured", "missing_api_key")


def test_exact_answer_is_checked_without_ai(configured_client, submitted, openai_mock):
    data, route = submitted
    r = configured_client.post(f"/api/writing/{data['id']}/exercises/0/attempts", json={"answer": "i need to finish the slides"})
    assert r.status_code == 200 and r.json()["is_correct"] is True
    assert route.call_count == 1  # only the original submission
    ex = r.json()["exercise"]
    assert ex["attempts"] == 1 and ex["solved"] is True


def test_unchanged_sentence_is_rejected_without_ai(configured_client, submitted):
    data, route = submitted
    r = configured_client.post(f"/api/writing/{data['id']}/exercises/1/attempts", json={"answer": "The invoice will pay on Friday."})
    assert r.json()["is_correct"] is False and "unchanged" in r.json()["feedback"]
    assert route.call_count == 1


def test_other_answers_are_judged_by_ai(configured_client, submitted, openai_mock):
    data, _ = submitted
    check = openai_mock.post("/responses").mock(
        return_value=Response(200, json=responses_body({"is_correct": False, "feedback": "Use 'be paid', not 'paid'.", "suggestion": "The invoice will be paid on Friday."}))
    )
    r = configured_client.post(f"/api/writing/{data['id']}/exercises/1/attempts", json={"answer": "The invoice will paid on Friday."})
    out = r.json()
    assert out["is_correct"] is False and "be paid" in out["feedback"] and out["suggestion"]
    assert out["model_answer"] == "The invoice will be paid on Friday."
    sent = json.loads(check.calls.last.request.content)
    assert sent["model"] == "gpt-6-luna"  # the provider's cheap feedback model
    assert "will paid" in json.dumps(sent["input"])
    assert out["exercise"]["attempts"] == 1 and out["exercise"]["solved"] is False


def test_bad_exercise_index_and_other_users_data(configured_client, submitted):
    data, _ = submitted
    assert configured_client.post(f"/api/writing/{data['id']}/exercises/7/attempts", json={"answer": "x"}).status_code == 404
    assert configured_client.get("/api/writing/9999").status_code == 404


def test_history_and_repeated_mistakes(configured_client, submitted, openai_mock):
    openai_mock.post("/responses").mock(
        return_value=Response(
            200,
            json=responses_body(
                writing_payload(
                    changes=[{"original": "to went", "improved": "to go", "explanation": "Base verb after 'to'.", "category": "verb_form", "is_mistake": True}]
                )
            ),
        )
    )
    assert configured_client.post("/api/writing", json={"kind": "sentence", "text": "I want to went home."}).status_code == 201
    listing = configured_client.get("/api/writing").json()
    assert listing["total"] == 2 and listing["items"][0]["preview"] == "I want to went home."
    # Verb form mistakes appear in both pieces of writing; sentence structure only once.
    assert [(r["key"], r["count"], r["submissions"]) for r in listing["repeated_mistakes"]] == [("verb_form", 3, 2)]
    assert configured_client.get("/api/writing?limit=1&offset=1").json()["items"][0]["kind"] == "email"


def test_delete(configured_client, submitted):
    data, _ = submitted
    configured_client.post(f"/api/writing/{data['id']}/exercises/0/attempts", json={"answer": "I need to finish the slides."})
    assert configured_client.delete(f"/api/writing/{data['id']}").status_code == 204
    assert configured_client.get(f"/api/writing/{data['id']}").status_code == 404
    assert configured_client.get("/api/writing").json()["total"] == 0


def test_writing_uses_the_preferred_provider(tmp_path):
    from fastapi.testclient import TestClient

    from app.main import create_app
    from tests.conftest import make_settings

    with respx.mock(assert_all_called=False) as mock, signed_in(create_app(make_settings(tmp_path))) as client:
        mock.get(f"{GEMINI}/models").mock(return_value=Response(200, json={"models": []}))
        mock.post(f"{GEMINI}/auth_tokens").mock(side_effect=token_response)
        client.put("/api/providers/gemini/key", json={"api_key": GKEY})
        client.put("/api/settings", json={"preferred_provider": "gemini", "analysis_model": "gemini-3.8-flash"})
        gen = mock.post(f"{GEMINI}/models/gemini-3.8-flash:generateContent").mock(return_value=Response(200, json=gen_response(writing_payload())))
        r = client.post("/api/writing", json={"text": TEXT})
        assert r.status_code == 201, r.text
        assert r.json()["provider"] == "gemini" and gen.call_count == 1
        body = json.loads(gen.calls[0].request.content)
        assert body["generationConfig"]["responseJsonSchema"]["required"][0] == "summary"


def test_provider_comparison_shows_real_usage(tmp_path):
    from fastapi.testclient import TestClient

    from app.main import create_app
    from tests.conftest import TEST_KEY, client_secret_response, make_settings

    with respx.mock(assert_all_called=False) as mock, signed_in(create_app(make_settings(tmp_path))) as client:
        mock.get(f"{OPENAI}/models").mock(return_value=Response(200, json={"data": []}))
        mock.post(f"{OPENAI}/realtime/client_secrets").mock(side_effect=client_secret_response)
        mock.post(f"{OPENAI}/responses").mock(return_value=Response(200, json=responses_body(analysis_payload())))
        mock.get(f"{GEMINI}/models").mock(return_value=Response(200, json={"models": []}))
        mock.post(f"{GEMINI}/auth_tokens").mock(side_effect=token_response)

        empty = {p["id"]: p for p in client.get("/api/providers/compare").json()["providers"]}
        assert empty["openai"]["key_status"] == "not_configured" and empty["openai"]["usage"]["sessions"] == 0
        assert empty["gemini"]["audio_in_per_million"] == 3.0 and empty["gemini"]["built_in_transcription"] is True
        assert empty["openai"]["is_preferred"] is True

        client.put("/api/providers/openai/key", json={"api_key": TEST_KEY})
        sid = run_session(client)
        assert wait_report(client, sid)["status"] == "completed"
        client.put("/api/providers/gemini/key", json={"api_key": GKEY})
        client.put("/api/settings", json={"preferred_provider": "gemini"})
        gsid = client.post("/api/sessions", json={"topic_key": "office", "level": "intermediate", "duration_min": 10}).json()["session"]["id"]
        client.post(f"/api/sessions/{gsid}/usage", json={"provider_response_id": "t1", "input_audio_tokens": 100_000})

        data = {p["id"]: p for p in client.get("/api/providers/compare").json()["providers"]}
        o, g = data["openai"]["usage"], data["gemini"]["usage"]
        assert data["gemini"]["is_preferred"] and data["gemini"]["key_status"] == "valid"
        assert o["sessions"] == 1 and o["reports"] == 1 and o["average_overall_score"] is not None
        assert o["estimated_cost_usd"] > 0
        assert g["sessions"] == 1 and g["reports"] == 0 and g["estimated_cost_usd"] == pytest.approx(0.3)
        assert GKEY not in json.dumps(data) and TEST_KEY not in json.dumps(data)
