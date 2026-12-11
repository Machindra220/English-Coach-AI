import json
import time

import pytest
from httpx import Response

from app.analysis.compare import compare, normalize
from app.analysis.fluency import compute_metrics, fluency_score

LEARNER = [
    "Today I am going office and I have many work.",
    "I am working in this company since four years and I like it very much.",
    "Yesterday I didn't went to the meeting because I have a big problem in my project.",
    "Um, I will check and tell you, uh, the status tomorrow.",
]
COACH = [
    "Hi! How is your day going?",
    "Sounds busy! How long have you worked there?",
    "Nice. What happened yesterday?",
    "I see. When can you share an update?",
]


def analysis_payload(**overrides):
    data = {
        "summary": "You kept the conversation going well. Focus on tenses.",
        "strengths": ["You answered every question", "Good workplace vocabulary"],
        "corrections": [
            {
                "turn": 1,
                "original": "Today I am going office and I have many work.",
                "corrected": "Today I am going to the office and I have a lot of work.",
                "natural": "I'm heading to the office today and I've got a lot of work.",
                "professional": "I'm in the office today with a full workload.",
                "explanation": "Use 'to the' before office, and 'work' is uncountable so say 'a lot of work'.",
                "category": "preposition",
                "severity": "important",
                "is_grammar_error": True,
            },
            {
                "turn": 2,
                "original": "I am working in this company since four years",
                "corrected": "I have been working in this company for four years",
                "natural": "I've been with this company for four years",
                "professional": "I have been with this company for four years",
                "explanation": "For something that started in the past and continues now, use 'have been' + -ing, with 'for' a period.",
                "category": "tense",
                "severity": "important",
                "is_grammar_error": True,
            },
            {
                "turn": 3,
                "original": "I didn't went to the meeting",
                "corrected": "I didn't go to the meeting",
                "natural": "I didn't go to the meeting",
                "professional": "I wasn't able to attend the meeting",
                "explanation": "After 'didn't' use the base verb.",
                "category": "verb_form",
                "severity": "important",
                "is_grammar_error": True,
            },
            # Not a real correction: should be dropped.
            {
                "turn": 4,
                "original": "the status tomorrow",
                "corrected": "the status tomorrow.",
                "natural": "",
                "professional": "",
                "explanation": "",
                "category": "other",
                "severity": "minor",
                "is_grammar_error": False,
            },
            {
                "turn": 4,
                "original": "I will check and tell you",
                "corrected": "I will check and let you know",
                "natural": "Let me check and get back to you",
                "professional": "I'll review this and share an update with you",
                "explanation": "'Let you know' sounds more natural than 'tell you' here.",
                "category": "naturalness",
                "severity": "minor",
                "is_grammar_error": False,
            },
        ],
        "vocabulary": [
            {
                "turn": 3,
                "original_phrase": "a big problem",
                "suggestion": "a significant challenge",
                "meaning": "More precise and professional than 'big problem'.",
                "example": "I'm facing a significant challenge in my project.",
                "when_to_use": "Meetings and status updates",
            }
        ],
        "grammar_counts": {"sentences_total": 5, "sentences_with_errors": 3},
        "vocabulary_level": {"score": 55, "cefr": "B1", "rationale": "Everyday vocabulary with some repetition."},
        "fluency_observations": ["Answers were complete sentences."],
        "improvement_areas": [{"title": "Present perfect", "detail": "Use it for ongoing situations."}],
        "repeated_mistakes": [{"pattern": "Missing 'to' after go", "count": 2, "examples": ["going office"]}, {"pattern": "once", "count": 1, "examples": []}],
        "exercises": [{"title": "Tense drill", "instructions": "Say 5 sentences with 'I have been'.", "example": "I have been learning English for two years."}] * 3,
        "vocabulary_to_practice": ["significant", "let you know"],
        "next_topic": {"topic_key": "meetings", "reason": "Practise giving updates."},
    }
    data.update(overrides)
    return data


def responses_body(data, status="completed"):
    return {
        "id": "resp_1",
        "status": status,
        "model": "gpt-6.1-terra",
        "output": [{"type": "message", "role": "assistant", "content": [{"type": "output_text", "text": json.dumps(data)}]}],
        "usage": {"input_tokens": 2000, "input_tokens_details": {"cached_tokens": 0}, "output_tokens": 1500},
    }


def run_session(client, learner=LEARNER, coach=COACH, end=True):
    sid = client.post("/api/sessions", json={"topic_key": "office", "level": "intermediate", "duration_min": 10}).json()["session"]["id"]
    messages = []
    seq = 1
    for i, (c, u) in enumerate(zip(coach, learner)):
        messages.append({"provider_item_id": f"a{i}", "role": "assistant", "text": c, "sequence": seq})
        messages.append({"provider_item_id": f"u{i}", "role": "user", "text": u, "sequence": seq + 1, "speech_ms": 4000})
        seq += 2
    client.post(f"/api/sessions/{sid}/messages", json={"messages": messages})
    if end:
        client.post(f"/api/sessions/{sid}/end", json={"reason": "user_ended"})
    return sid


def wait_report(client, sid, timeout=5.0):
    deadline = time.time() + timeout
    while time.time() < deadline:
        r = client.get(f"/api/sessions/{sid}/report").json()
        if r and r["status"] not in ("pending", "running"):
            return r
        time.sleep(0.05)
    raise AssertionError(f"report not finished: {r}")


# ---- unit: fluency + compare ---------------------------------------------

def test_fluency_metrics_measure_fillers_repeats_and_rate():
    m = compute_metrics([("Um I I think, you know, the project is late", 6000), ("Yes", None)])
    assert m.turns == 2 and m.total_words == 11
    assert m.filler_count == 2 and m.repeated_word_count == 1
    assert m.words_per_minute == 100.0 and m.timing_coverage == 0.5
    score, parts = fluency_score(m)
    assert 0 <= score <= 100 and "speaking rate" in parts


def test_fluency_without_timing_does_not_invent_rate():
    m = compute_metrics([("I have been working here for four years now", None)] * 3)
    assert m.words_per_minute is None
    score, parts = fluency_score(m)
    assert "speaking rate" not in parts and score is not None


def test_compare_tolerates_contractions_and_punctuation():
    r = compare("I didn't go to the meeting.", "i did not go to the meeting")
    assert r.is_correct and r.similarity == 1.0


def test_compare_detects_repeated_original_mistake():
    r = compare("I didn't go to the meeting", "I didn't went to the meeting", original="I didn't went to the meeting")
    assert not r.is_correct and r.closer_to_original
    assert "go" in r.missing and "went" in r.extra


def test_normalize():
    assert normalize("I'm here, it's fine!") == ["i", "am", "here", "it", "is", "fine"]


# ---- report flow ---------------------------------------------------------

def test_session_end_creates_report_automatically(configured_client, openai_mock):
    route = openai_mock.post("/responses").mock(return_value=Response(200, json=responses_body(analysis_payload())))
    sid = run_session(configured_client)
    report = wait_report(configured_client, sid)
    assert report["status"] == "completed", report

    sent = json.loads(route.calls[0].request.content)
    assert sent["text"]["format"]["type"] == "json_schema" and sent["text"]["format"]["strict"] is True
    prompt = sent["input"][1]["content"]
    assert "[L1] Learner: Today I am going office" in prompt and "Coach: Hi!" in prompt
    assert sent["store"] is False

    scores = {s["key"]: s for s in report["scores"]}
    # 5 sentences, 3 with grammar errors -> 40
    assert scores["grammar"]["value"] == 40
    assert scores["vocabulary"]["value"] == 55
    assert scores["pronunciation"]["value"] is None and "Not assessed" in scores["pronunciation"]["methodology"]
    assert scores["fluency"]["value"] is not None
    assert report["cefr_estimate"] == "B1"
    assert report["metrics"]["words_per_minute"] is not None

    corrections = report["corrections"]
    assert len(corrections) == 4  # the no-op correction was dropped
    assert corrections[0]["severity"] == "important"
    assert {c["category"] for c in corrections} >= {"tense", "verb_form", "naturalness"}
    assert all(c["message_id"] for c in corrections)
    assert report["vocabulary"][0]["suggestion"] == "a significant challenge"
    content = report["content"]
    assert content["next_topic"]["title"] == "Professional Meetings"
    assert len(content["repeated_mistakes"]) == 1  # count<2 dropped
    assert report["estimated_cost_usd"] == pytest.approx((2000 * 0.5 + 1500 * 2.5) / 1e6)

    history = configured_client.get("/api/sessions").json()["items"][0]
    assert history["report_status"] == "completed" and history["overall_score"] is not None


def test_short_session_is_not_sent_for_analysis(configured_client, openai_mock):
    route = openai_mock.post("/responses").mock(return_value=Response(200, json=responses_body(analysis_payload())))
    sid = run_session(configured_client, learner=["Hello.", "Fine thanks."], coach=["Hi", "How are you?"])
    report = wait_report(configured_client, sid)
    assert report["status"] == "insufficient" and "enough" in report["error_message"]
    assert route.call_count == 0


def test_auto_analysis_can_be_turned_off_and_run_manually(configured_client, openai_mock):
    openai_mock.post("/responses").mock(return_value=Response(200, json=responses_body(analysis_payload())))
    configured_client.put("/api/settings", json={"auto_analyze": False})
    sid = run_session(configured_client)
    time.sleep(0.2)
    assert configured_client.get(f"/api/sessions/{sid}/report").json() is None
    r = configured_client.post(f"/api/sessions/{sid}/report")
    assert r.status_code == 202 and r.json()["status"] == "pending"
    assert wait_report(configured_client, sid)["status"] == "completed"


def test_failed_analysis_can_be_retried(configured_client, openai_mock):
    route = openai_mock.post("/responses").mock(return_value=Response(500, json={"error": {"message": "boom"}}))
    sid = run_session(configured_client)
    report = wait_report(configured_client, sid)
    assert report["status"] == "failed" and "temporarily unavailable" in report["error_message"]
    route.mock(return_value=Response(200, json=responses_body(analysis_payload())))
    configured_client.post(f"/api/sessions/{sid}/report")
    assert wait_report(configured_client, sid)["status"] == "completed"


def test_force_reanalysis_replaces_results(configured_client, openai_mock):
    openai_mock.post("/responses").mock(return_value=Response(200, json=responses_body(analysis_payload())))
    sid = run_session(configured_client)
    first = wait_report(configured_client, sid)
    configured_client.post(f"/api/sessions/{sid}/report?force=true")
    second = wait_report(configured_client, sid)
    assert len(second["corrections"]) == len(first["corrections"])
    items = configured_client.get(f"/api/practice/items?status=all&session_id={sid}").json()["items"]
    assert len(items) == len(first["corrections"])


def test_incomplete_and_refused_responses_fail_cleanly(configured_client, openai_mock):
    route = openai_mock.post("/responses").mock(
        return_value=Response(200, json={**responses_body(analysis_payload(), status="incomplete"), "incomplete_details": {"reason": "max_output_tokens"}})
    )
    sid = run_session(configured_client)
    assert "cut short" in wait_report(configured_client, sid)["error_message"]
    route.mock(
        return_value=Response(200, json={"status": "completed", "output": [{"type": "message", "content": [{"type": "refusal", "refusal": "no"}]}]})
    )
    configured_client.post(f"/api/sessions/{sid}/report")
    assert wait_report(configured_client, sid)["status"] == "failed"


def test_reasoning_option_dropped_if_model_rejects_it(configured_client, openai_mock):
    bodies = []

    def handler(request):
        body = json.loads(request.content)
        bodies.append(body)
        if "reasoning" in body:
            return Response(400, json={"error": {"message": "Unsupported parameter: 'reasoning.effort'"}})
        return Response(200, json=responses_body(analysis_payload()))

    openai_mock.post("/responses").mock(side_effect=handler)
    sid = run_session(configured_client)
    assert wait_report(configured_client, sid)["status"] == "completed"
    assert "reasoning" in bodies[0] and "reasoning" not in bodies[1]


def test_cannot_analyse_active_session(configured_client):
    sid = run_session(configured_client, end=False)
    r = configured_client.post(f"/api/sessions/{sid}/report")
    assert r.status_code == 409 and r.json()["error"]["code"] == "session_active"


def test_analysis_model_setting_validated_and_used(configured_client, openai_mock):
    assert configured_client.put("/api/settings", json={"analysis_model": "gpt-unknown"}).status_code == 422
    assert configured_client.put("/api/settings", json={"analysis_model": "gpt-6-luna"}).json()["analysis_model"] == "gpt-6-luna"
    route = openai_mock.post("/responses").mock(return_value=Response(200, json=responses_body(analysis_payload())))
    sid = run_session(configured_client)
    wait_report(configured_client, sid)
    assert json.loads(route.calls[0].request.content)["model"] == "gpt-6-luna"


def test_stats_include_coaching_averages(configured_client, openai_mock):
    openai_mock.post("/responses").mock(return_value=Response(200, json=responses_body(analysis_payload())))
    sid = run_session(configured_client)
    wait_report(configured_client, sid)
    stats = configured_client.get("/api/stats/summary").json()
    assert stats["analysed_sessions"] == 1 and stats["avg_grammar_score"] == 40
    assert stats["sentences_to_practice"] == 4 and stats["sentences_learned"] == 0


def test_pending_reports_resume_after_restart(tmp_path, openai_mock):
    from fastapi.testclient import TestClient

    from app.main import create_app
    from tests.conftest import signed_in, TEST_KEY, make_settings, mock_valid_key

    mock_valid_key(openai_mock)
    settings = make_settings(tmp_path)
    with signed_in(create_app(settings)) as c:
        c.put("/api/providers/openai/key", json={"api_key": TEST_KEY})
        c.put("/api/settings", json={"auto_analyze": False})
        sid = run_session(c)

        async def make_pending():
            from app.models import SessionReport

            async with c.app.state.db.sessionmaker() as db:
                db.add(SessionReport(session_id=sid, user_id=1, status="pending", model="gpt-6.1-terra", prompt_version="x"))
                await db.commit()

        c.portal.call(make_pending)
    openai_mock.post("/responses").mock(return_value=Response(200, json=responses_body(analysis_payload())))
    with signed_in(create_app(settings)) as c:
        assert wait_report(c, sid)["status"] == "completed"


# ---- sentence practice ---------------------------------------------------

@pytest.fixture
def practice_items(configured_client, openai_mock):
    openai_mock.post("/responses").mock(return_value=Response(200, json=responses_body(analysis_payload())))
    sid = run_session(configured_client)
    wait_report(configured_client, sid)
    return configured_client.get("/api/practice/items").json()


def test_practice_list(configured_client, practice_items):
    assert practice_items["counts"] == {"to_practice": 4, "learned": 0}
    item = practice_items["items"][0]
    assert item["session_topic"] == "Office Communication" and item["category_label"]


def test_speech_is_generated_once_then_cached(configured_client, practice_items, openai_mock, tmp_path, monkeypatch):
    import app.services.practice_service as ps

    monkeypatch.setattr(ps, "TTS_CACHE_DIR", tmp_path / "tts")
    route = openai_mock.post("/audio/speech").mock(return_value=Response(200, content=b"ID3fake-mp3"))
    item_id = practice_items["items"][0]["id"]
    r = configured_client.get(f"/api/practice/items/{item_id}/speech?variant=natural")
    assert r.status_code == 200 and r.headers["content-type"] == "audio/mpeg" and r.content == b"ID3fake-mp3"
    sent = json.loads(route.calls[0].request.content)
    assert sent["model"] == "gpt-4o-mini-tts" and sent["voice"] == "marin" and "instructions" in sent
    configured_client.get(f"/api/practice/items/{item_id}/speech?variant=natural")
    assert route.call_count == 1


def _attempt(client, item_id, audio=b"x" * 2000, content_type="audio/webm", variant="corrected"):
    return client.post(f"/api/practice/items/{item_id}/attempts?variant={variant}", content=audio, headers={"content-type": content_type})


def test_correct_attempt(configured_client, practice_items, openai_mock):
    item = next(i for i in practice_items["items"] if i["category"] == "verb_form")
    openai_mock.post("/audio/transcriptions").mock(return_value=Response(200, json={"text": "I did not go to the meeting."}))
    feedback = openai_mock.post("/responses")
    feedback.reset()
    r = _attempt(configured_client, item["id"])
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["is_correct"] and body["item"]["attempts"] == 1 and body["item"]["correct_attempts"] == 1
    assert feedback.call_count == 0  # no AI call needed when correct


def test_repeated_mistake_gets_ai_guidance(configured_client, practice_items, openai_mock):
    item = next(i for i in practice_items["items"] if i["category"] == "verb_form")
    tr = openai_mock.post("/audio/transcriptions").mock(return_value=Response(200, json={"text": "I didn't went to the meeting"}))
    fb = openai_mock.post("/responses").mock(
        return_value=Response(200, json=responses_body({"feedback": "After 'didn't', say 'go', not 'went'."}))
    )
    body = _attempt(configured_client, item["id"]).json()
    assert not body["is_correct"] and body["repeated_original_mistake"]
    assert body["feedback"] == "After 'didn't', say 'go', not 'went'."
    assert any(t["status"] == "missing" and t["text"] == "go" for t in body["tokens"])
    sent = json.loads(fb.calls.last.request.content)
    assert sent["model"] == "gpt-6-luna"
    # The transcription prompt must not contain the target sentence (no bias).
    form = tr.calls[0].request.content.decode(errors="ignore")
    assert "didn't go" not in form


def test_feedback_falls_back_without_ai(configured_client, practice_items, openai_mock):
    item = next(i for i in practice_items["items"] if i["category"] == "verb_form")
    openai_mock.post("/audio/transcriptions").mock(return_value=Response(200, json={"text": "I didn't went to the meeting"}))
    openai_mock.post("/responses").mock(return_value=Response(503))
    body = _attempt(configured_client, item["id"]).json()
    assert '"go"' in body["feedback"]


def test_attempt_validation(configured_client, practice_items, openai_mock):
    item_id = practice_items["items"][0]["id"]
    assert _attempt(configured_client, item_id, content_type="text/plain").status_code == 415
    assert _attempt(configured_client, item_id, audio=b"x").status_code == 422
    assert _attempt(configured_client, 9999).status_code == 404
    openai_mock.post("/audio/transcriptions").mock(return_value=Response(200, json={"text": ""}))
    assert _attempt(configured_client, item_id).json()["error"]["code"] == "empty_recording"


def test_mark_learned_and_practice_again(configured_client, practice_items):
    item_id = practice_items["items"][0]["id"]
    r = configured_client.put(f"/api/practice/items/{item_id}/status", json={"status": "learned"})
    assert r.json()["status"] == "learned" and r.json()["learned_at"]
    lists = configured_client.get("/api/practice/items").json()
    assert lists["counts"] == {"to_practice": 3, "learned": 1}
    assert item_id not in [i["id"] for i in lists["items"]]
    assert configured_client.put(f"/api/practice/items/{item_id}/status", json={"status": "to_practice"}).json()["learned_at"] is None


def test_speech_ms_is_stored(configured_client):
    sid = run_session(configured_client, end=False)
    msgs = configured_client.get(f"/api/sessions/{sid}").json()["messages"]
    assert [m["speech_ms"] for m in msgs if m["role"] == "user"] == [4000] * 4


def test_reanalysis_blocked_once_practice_started(configured_client, practice_items):
    sid = practice_items["items"][0]["session_id"]
    configured_client.put(f"/api/practice/items/{practice_items['items'][0]['id']}/status", json={"status": "learned"})
    r = configured_client.post(f"/api/sessions/{sid}/report?force=true")
    assert r.status_code == 409 and r.json()["error"]["code"] == "practice_started"


def test_one_wrong_word_is_not_correct_even_in_a_long_sentence():
    target = "Yesterday I didn't go to the meeting because I had a problem."
    original = "Yesterday I didn't went to the meeting because I have a problem."
    r = compare(target, "Yesterday I didn't went to the meeting because I had a problem.", original=original)
    assert r.similarity > 0.9 and not r.is_correct and r.closer_to_original
    assert compare(target, "Um, yesterday I did not go to the meeting because I had a problem", original=original).is_correct
