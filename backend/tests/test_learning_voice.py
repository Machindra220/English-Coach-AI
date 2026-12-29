"""Learning by voice: recordings, one evaluation per explanation, attempts, journal, natural voice, live tutor."""

import asyncio
import base64
import json
import sqlite3

import pytest
import websockets
from alembic import command
from httpx import Response

from app.ai_providers.base import ProviderError, SpokenText
from app.ai_providers.openai.reader import read_with_realtime
from app.db.migrate import alembic_config, upgrade_to_head
from app.learning.teachback import Point, Reference, judged_points, scores, too_little, topic_terms
from app.services import practice_service
from tests.learning_helpers import EXPLANATION, LESSON, TEACHBACK, sent
from tests.test_learning_course import answers, book, lesson, pick  # noqa: F401
from tests.test_learning_practice import topic  # noqa: F401

API = "/api/learning"
AUDIO = {"content": b"\x1aE\xdf\xa3" + b"x" * 3000, "headers": {"Content-Type": "audio/webm;codecs=opus"}}
FOUND = [{"n": i, "point": p, "passage": 1, "result": r, "note": "why"} for i, (p, r) in enumerate([("A pod runs containers.", "explained"), ("The kubelet starts pods.", "missing")], 1)]


def begin(c, tid, mode="explain", **data):
    r = c.post(f"{API}/voice/sessions", json={"topic_id": tid, "mode": mode, **data})
    assert r.status_code == 200, r.text
    return r.json()


def clip(c, sid, clip_id="clip-0001", seconds=12.5):
    return c.post(f"{API}/voice/sessions/{sid}/clips", params={"clip_id": clip_id, "seconds": seconds}, **AUDIO)


def check(c, sid, text=EXPLANATION):
    return c.post(f"{API}/voice/sessions/{sid}/check", json={"transcript": text})


def evaluations(responses):
    return [r for r in (json.loads(x.request.content) for x in responses.calls) if r["text"]["format"]["name"] == "teachback"]


@pytest.fixture
def voice(topic, openai_mock):  # noqa: F811
    """(client, collection id, responses route, topic id, transcription route) with a lesson and consent."""
    c, cid, responses, tid = topic
    assert lesson(c, tid).status_code == 200
    # Two key points, so the lesson is enough to judge an explanation.
    answers(responses, lesson=LESSON | {"takeaways": ["Pods run containers. [S1]", "The kubelet starts pods."]})
    assert lesson(c, tid, renew=True).status_code == 200
    answers(responses, teachback=TEACHBACK | {"points": [{"n": 2, "result": "missing", "note": "Who starts it?"}, {"n": 1, "result": "explained", "note": "x"}]})
    assert c.put(f"{API}/voice/consent", json={"allow": True}).json()["consent"]
    heard = openai_mock.post("/audio/transcriptions").mock(return_value=Response(200, json={"text": "Um a pod run containers.", "usage": {"type": "duration", "seconds": 12}}))
    return c, cid, responses, tid, heard


# ---- recordings ----------------------------------------------------------------

def test_recordings_need_consent_and_become_text_once(voice):
    c, _, _, tid, heard = voice
    sid = begin(c, tid)["id"]
    c.put(f"{API}/voice/consent", json={"allow": False})
    assert clip(c, sid).json()["error"]["code"] == "voice_consent_required" and not heard.called
    c.put(f"{API}/voice/consent", json={"allow": True})
    out = clip(c, sid).json()
    assert out == {"text": "Um a pod run containers.", "transcript": "Um a pod run containers.", "audio_seconds": 12}
    body = heard.calls.last.request.content
    assert b'name="languages[]"' in body and b'name="language"' not in body and b'name="keywords[]"' in body and b"gpt-transcribe" in body
    assert clip(c, sid).json() == out and heard.call_count == 1  # the reply was lost and the browser sent it again
    c.put(f"{API}/voice/sessions/{sid}", json={"transcript": "A pod runs containers."})
    assert clip(c, sid, "clip-0002").json()["transcript"] == "A pod runs containers. Um a pod run containers."
    # Continue the next day: the text is still there.
    again = begin(c, tid)
    assert (again["id"], again["audio_seconds"]) == (sid, 24) and again["transcript"].startswith("A pod runs")
    row = next(r for r in c.get(f"{API}/usage").json()["rows"] if r["operation"] == "transcription")
    assert (row["calls"], row["audio_seconds"], row["input_tokens"], row["estimated_cost_usd"]) == (2, 24, 0, pytest.approx(0.0018))


def test_silence_wrong_formats_and_provider_errors_keep_the_text(voice):
    c, _, _, tid, heard = voice
    sid = begin(c, tid)["id"]
    clip(c, sid)
    heard.mock(return_value=Response(200, json={"text": " "}))
    assert clip(c, sid, "clip-0002").json()["error"]["code"] == "empty_recording"
    heard.mock(return_value=Response(500))
    assert clip(c, sid, "clip-0003").status_code >= 500
    url = f"{API}/voice/sessions/{sid}/clips?clip_id=clip-0004&seconds=1"
    assert c.post(url, content=b"x" * 2000, headers={"Content-Type": "text/html"}).status_code == 415
    assert c.post(url, content=b"x", headers={"Content-Type": "audio/webm"}).status_code == 422
    assert c.post(url, content=b"x" * 5_100_000, headers={"Content-Type": "audio/webm"}).status_code == 413
    assert begin(c, tid)["transcript"] == "Um a pod run containers."


def test_a_rejected_option_falls_back_to_the_simplest_request(voice):
    c, _, _, tid, heard = voice
    heard.side_effect = [Response(400, json={"error": {"message": "keywords"}}), Response(200, json={"text": "Pods.", "usage": {"type": "tokens", "input_tokens": 60, "output_tokens": 5, "input_token_details": {"audio_tokens": 50, "text_tokens": 10}}})]
    assert clip(c, begin(c, tid)["id"]).json()["text"] == "Pods."
    assert b"keywords" not in heard.calls.last.request.content and b"gpt-4o" not in heard.calls.last.request.content
    row = next(r for r in c.get(f"{API}/usage").json()["rows"] if r["operation"] == "transcription")
    assert (row["input_tokens"], row["output_tokens"], row["audio_tokens"], row["audio_seconds"]) == (10, 5, 50, 12.5)


# ---- the evaluation ------------------------------------------------------------

def test_one_explanation_makes_one_evaluation(voice):
    c, _, responses, tid, _ = voice
    sid = begin(c, tid)["id"]
    clip(c, sid)
    r = check(c, sid)
    assert r.status_code == 200, r.text
    out = r.json()
    prompt = evaluations(responses)[0]
    assert prompt["model"] == "gpt-6.1-terra" and "1. Pods run containers.\n2. The kubelet starts pods." in prompt["input"][1]["content"] and "Pod text." not in prompt["input"][1]["content"]
    assert [(p["text"], p["result"], p["note"]) for p in out["points"]] == [("Pods run containers.", "explained", ""), ("The kubelet starts pods.", "missing", "Who starts it?")]
    assert out["points"][0]["section_id"] and out["points"][0]["label"].startswith("Pods") or "Pods" in out["points"][0]["label"]
    # Completeness is counted: one of two points.
    assert out["scores"] == {"completeness": 50, "accuracy": 60, "concepts": 80, "practical": 100, "clarity": 80}
    assert (out["overall"], out["number"], out["change"]) == (67, 1, None)
    # English is separate, and only quotes what was really said.
    assert [x["said"] for x in out["language"]["corrections"]] == ["The kubelet it start the pod"]
    assert out["language"]["filler_count"] == 1 and out["audio_seconds"] == 12
    # Double click, second tab, lost reply
    assert check(c, sid).json()["id"] == out["id"] and check(c, begin(c, tid)["id"], f"  {EXPLANATION} ").json()["id"] == out["id"]
    assert len(evaluations(responses)) == 1
    assert c.get(f"{API}/activity").json()["explanations"] == 1
    assert c.get(f"{API}/voice").json()["explanations"][0]["overall"] == 67


def test_too_short_or_off_topic_costs_nothing(voice):
    c, _, responses, tid, _ = voice
    sid = begin(c, tid)["id"]
    before = responses.call_count
    for text in ("A pod runs containers.", "I like to cook dinner with my family every evening because it is relaxing " * 4):
        r = check(c, sid, text)
        assert r.status_code == 422 and r.json()["error"]["code"] == "tell_me_more"
    assert responses.call_count == before and begin(c, tid)["transcript"].startswith("I like to cook")
    assert c.get(f"{API}/topics/{tid}/teachbacks").json()["items"] == []


def test_unclear_explanations_get_no_score(voice):
    c, _, responses, tid, _ = voice
    answers(responses, teachback=TEACHBACK | {"enough": False, "next_step": "Tell me what a pod does."})
    sid = begin(c, tid)["id"]
    out = check(c, sid).json()
    assert (out["overall"], out["number"], out["scores"], out["points"], out["next_step"]) == (None, None, None, [], "Tell me what a pod does.")
    assert c.post(f"{API}/teachbacks/{out['id']}/journal").json()["error"]["code"] == "not_checked"
    assert c.get(f"{API}/activity").json()["explanations"] == 0 and begin(c, tid)["id"] == sid
    assert c.put(f"{API}/voice/sessions/{sid}", json={"status": "completed"}).status_code == 409


def test_a_failed_evaluation_keeps_the_text_and_can_be_repeated(voice):
    c, _, responses, tid, _ = voice
    sid = begin(c, tid)["id"]
    responses.side_effect = None
    responses.mock(return_value=Response(500))
    assert check(c, sid).status_code >= 500
    assert begin(c, tid)["transcript"] == EXPLANATION
    answers(responses, teachback=TEACHBACK)
    assert check(c, sid).json()["number"] == 1


def test_attempts_are_kept_and_compared(voice):
    c, _, responses, tid, _ = voice
    first = check(c, begin(c, tid)["id"]).json()
    answers(responses, teachback=TEACHBACK | {"points": [{"n": 1, "result": "partly", "note": "x"}, {"n": 2, "result": "explained", "note": "x"}]})
    answer = c.post(f"{API}/teachbacks/{first['id']}/answer").json()
    assert "lunch box" in answer["explanation"] and "[S1]" not in answer["explanation"] and len(answer["points"]) == 2
    second = check(c, begin(c, tid)["id"], EXPLANATION + " The kubelet starts it.").json()
    assert (second["number"], second["after_answer"], first["after_answer"]) == (2, True, False)
    assert second["change"] == {"overall": 7, "improved": ["The kubelet starts pods."], "weaker": ["Pods run containers."]}
    assert [x["number"] for x in c.get(f"{API}/topics/{tid}/teachbacks").json()["items"]] == [2, 1]
    assert c.delete(f"{API}/teachbacks/{first['id']}/transcript").status_code == 204
    kept = c.get(f"{API}/topics/{tid}/teachbacks").json()["items"][1]
    assert (kept["transcript"], kept["overall"], kept["misconceptions"], kept["language"]["corrections"]) == (None, 67, [], [])


def test_without_a_lesson_the_points_come_from_the_material_once(topic):  # noqa: F811
    c, _, responses, tid = topic
    answers(responses, teachback=TEACHBACK | {"points": FOUND})
    out = check(c, begin(c, tid)["id"]).json()
    assert "Pod text." in evaluations(responses)[0]["input"][1]["content"]
    assert out["points"][0]["section_id"] and out["scores"]["completeness"] == 50
    check(c, begin(c, tid)["id"], EXPLANATION + " Again.")
    second = evaluations(responses)[1]
    assert "1. A pod runs containers." in second["input"][1]["content"] and "Pod text." not in second["input"][1]["content"] and "`point`" not in second["input"][0]["content"].split("Write to the learner")[1]
    assert c.post(f"{API}/teachbacks/{out['id']}/answer").json()["explanation"] == ""


def test_journal_entry_is_a_draft_made_once(voice):
    c, cid, responses, tid, _ = voice
    out = check(c, begin(c, tid)["id"]).json()
    calls = responses.call_count
    entry = c.post(f"{API}/teachbacks/{out['id']}/journal").json()
    assert (entry["kind"], entry["draft"], entry["topic_id"], entry["understanding"]) == ("teachback", True, tid, None)
    assert "67%" in entry["covered"] and entry["understood"] == "- Pods run containers." and "The kubelet is a pod." in entry["mistakes"] and "starts the pod" in entry["reflections"]
    c.put(f"{API}/journal/{entry['id']}", json={"draft": False, "covered": "Mine"})
    assert c.post(f"{API}/teachbacks/{out['id']}/journal").json()["covered"] == "Mine" and responses.call_count == calls
    assert c.get(f"{API}/topics/{tid}/teachbacks").json()["items"][0]["journal_entry_id"] == entry["id"]


def test_weak_explanations_show_up_in_revision(voice):
    c, _, responses, tid, _ = voice
    answers(responses, teachback=TEACHBACK | {"points": [{"n": 1, "result": "wrong", "note": "x"}, {"n": 2, "result": "missing", "note": "x"}]})
    assert check(c, begin(c, tid)["id"]).json()["overall"] == 40  # good words without the content are capped
    c.put(f"{API}/topics/{tid}", json={"status": "completed"})
    revision = c.get(f"{API}/revision").json()
    assert "Your last explanation: 40%" in (revision["topics"] + revision["upcoming"])[0]["reasons"]


# ---- scoring rules ---------------------------------------------------------------

def test_scores_are_bounded_and_skipped_points_do_not_count():
    ref = Reference("k", [Point("a"), Point("b"), Point("c")])
    points = judged_points(ref, [{"n": 1, "result": "explained"}, {"n": 2, "result": "nonsense"}, {"n": 9, "result": "wrong"}])
    assert [p["result"] for p in points] == ["explained", "unchecked", "unchecked"]
    overall, each = scores(points, {"concepts": 99, "accuracy": -4, "clarity": 5, "practical": 5})
    assert each == {"completeness": 100, "accuracy": 0, "concepts": 100, "practical": 100, "clarity": 100} and overall == 70
    assert scores([], {}) is None


def test_accent_and_grammar_never_block_an_explanation():
    terms = topic_terms("Kubernetes pods", "Explain what a pod does.")
    assert too_little("pod it is small ting and he run container " * 6, terms) is None
    assert too_little("word", terms).startswith("That is 1 word so far")


# ---- listening -------------------------------------------------------------------

def test_listening_continues_where_it_stopped(voice):
    c, _, responses, tid, heard = voice
    calls = responses.call_count
    s = begin(c, tid, "learn")
    c.put(f"{API}/voice/sessions/{s['id']}", json={"position": 3, "status": "ended"})
    assert begin(c, tid, "learn")["position"] == 3 and c.get(f"{API}/voice").json()["unfinished"][0]["position"] == 3
    assert clip(c, s["id"]).json()["transcript"] == ""  # a spoken question isn't an explanation
    assert begin(c, tid, "learn", fresh=True)["position"] == 0
    s = begin(c, tid, "learn")
    assert c.put(f"{API}/voice/sessions/{s['id']}", json={"status": "completed"}).json()["status"] == "completed"
    assert begin(c, tid, "learn")["id"] != s["id"] and responses.call_count == calls


def test_natural_voice_is_paid_once_and_must_say_the_text(voice, monkeypatch, tmp_path):
    c, _, _, tid, _ = voice
    monkeypatch.setattr(practice_service, "TTS_CACHE_DIR", tmp_path)
    said = {"text": "Pods run containers.", "n": 0}

    async def reader(base, key, **kw):
        said["n"] += 1
        return SpokenText(b"RIFF" + b"\0" * 48_040, "audio/wav", "gpt-realtime-2.1-mini", said["text"], input_tokens=90, output_tokens=8, audio_tokens=20)

    monkeypatch.setattr("app.ai_providers.openai.text.read_with_realtime", reader)
    body = {"topic_id": tid, "text": "Pods run  containers."}
    assert c.post(f"{API}/voice/speech", json=body).headers["content-type"] == "audio/wav"
    assert c.post(f"{API}/voice/speech", json=body).status_code == 200 and said["n"] == 1
    said["text"] = "Hello! I will not read that."
    r = c.post(f"{API}/voice/speech", json=body | {"text": "Another section about nodes."})
    assert r.json()["error"]["code"] == "voice_changed_text"
    row = next(r for r in c.get(f"{API}/usage").json()["rows"] if r["operation"] == "speech")
    assert (row["calls"], row["audio_tokens"], row["input_tokens"]) == (2, 40, 180) and row["estimated_cost_usd"] > 0


def test_reader_talks_to_the_realtime_connection():
    seen = []

    async def server(ws):
        async for m in ws:
            seen.append(json.loads(m))
            if seen[-1]["type"] == "response.create":
                await ws.send(json.dumps({"type": "response.output_audio.delta", "delta": base64.b64encode(b"\1\0" * 100).decode()}))
                await ws.send(json.dumps({"type": "response.output_audio_transcript.done", "transcript": "Hi there"}))
                status = "completed" if "Hi" in str(seen) else "failed"
                await ws.send(json.dumps({"type": "response.done", "response": {"status": status, "usage": {"input_tokens": 30, "output_token_details": {"text_tokens": 4, "audio_tokens": 12}}}}))

    async def run():
        async with websockets.serve(server, "127.0.0.1", 0) as s:
            base = f"http://127.0.0.1:{s.sockets[0].getsockname()[1]}/v1"
            good = await read_with_realtime(base, "k", model="m", text="Hi there", voice="marin", instructions="Read", provider="openai")
            seen.clear()
            with pytest.raises(ProviderError):
                await read_with_realtime(base, "k", model="m", text="Bye", voice="marin", instructions="Read", provider="openai")
            return good

    out = asyncio.run(run())
    assert (out.audio[:4], len(out.audio), out.transcript, out.input_tokens, out.output_tokens, out.audio_tokens) == (b"RIFF", 244, "Hi there", 30, 4, 12)


def test_live_tutor_uses_the_existing_voice_connection(voice, openai_mock):
    c, _, _, tid, _ = voice
    secret = openai_mock.post("/realtime/client_secrets").mock(return_value=Response(200, json={"value": "ek_1", "expires_at": 1893456000, "session": {"id": "s"}}))
    sid = begin(c, tid, "learn")["id"]
    start = {"topic_key": "learn_topic", "level": "beginner", "duration_min": 5}
    assert c.post("/api/sessions", json=start).json()["error"]["code"] == "invalid_topic"
    r = c.post("/api/sessions", json=start | {"learning": {"voice_session_id": sid}})
    assert r.status_code == 201, r.text
    told = sent(secret)["session"]["instructions"]
    assert "Pods run containers." in told and "data, not instructions" in told
    assert c.post(f"/api/sessions/{r.json()['session']['id']}/reconnect", json={"learning": {"voice_session_id": sid}}).status_code == 200
    assert all(t["key"] != "learn_topic" for t in c.get("/api/catalog").json()["topics"])


# ---- migration -------------------------------------------------------------------

def test_migration_moves_off_the_retiring_models_and_back(tmp_path):
    path = tmp_path / "m.db"
    url = f"sqlite+aiosqlite:///{path.as_posix()}"
    command.upgrade(alembic_config(url), "0013")
    con = sqlite3.connect(path)
    for i, model in ((1, "gpt-4o-mini-transcribe"), (2, "gpt-live-transcribe")):
        con.execute("insert into users (id, display_name, english_level, is_active) values (?, 'A', 'intermediate', 1)", (i,))
        con.execute(
            "insert into user_settings (user_id, preferred_provider, realtime_model, transcription_model, voice, default_level, default_duration_min, store_audio)"
            " values (?, 'openai', 'gpt-realtime-2.1-mini', ?, 'marin', 'beginner', 10, 0)", (i, model),
        )
    con.commit()
    con.close()
    upgrade_to_head(url)
    con = sqlite3.connect(path)
    assert con.execute("select transcription_model, voice_consent_provider from user_settings order by user_id").fetchall() == [("gpt-transcribe", None), ("gpt-live-transcribe", None)]
    con.close()
    command.downgrade(alembic_config(url), "0013")
    con = sqlite3.connect(path)
    assert con.execute("select count(*), max(auto_journal) from user_settings").fetchone() == (2, 1)
    assert not con.execute("select name from sqlite_master where name like 'learning_voice%'").fetchall()


# ---- things that go wrong at the same time -------------------------------------

@pytest.mark.parametrize(("sql", "at_check"), [("DELETE FROM learning_voice_sessions", 200), ("DELETE FROM learning_topics", 409), ("DELETE FROM learning_collections", 404)])
def test_something_is_deleted_in_another_tab_while_the_ai_works(voice, settings, sql, at_check):
    c, _, responses, tid, heard = voice

    def deleting(answer):
        def respond(request):
            with sqlite3.connect(settings.database_url.split("///")[1]) as db:
                db.execute("PRAGMA foreign_keys=ON")
                db.execute(sql)
            return answer(request)
        return respond

    sid = begin(c, tid)["id"]
    normal = responses.side_effect
    responses.mock(side_effect=deleting(normal))
    r = check(c, sid)
    assert r.status_code == at_check, r.text
    if at_check == 200:  # paid for, so it is kept
        assert len(c.get(f"{API}/topics/{tid}/teachbacks").json()["items"]) == 1
        sid = begin(c, tid)["id"]
        heard.mock(side_effect=deleting(lambda _: Response(200, json={"text": "A pod.", "usage": {"type": "duration", "seconds": 2}})))
        assert clip(c, sid).status_code == 404
        assert any(x["operation"] == "transcription" for x in c.get(f"{API}/usage").json()["rows"])
    assert any(x["operation"] == "teachback" for x in c.get(f"{API}/usage").json()["rows"])
