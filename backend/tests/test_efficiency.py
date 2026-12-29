"""Token use, repeated requests, small context windows, reconnecting and compressed answers."""

import asyncio
import json
import os
import threading
import time

import pytest
from httpx import MockTransport, ReadTimeout, Response

from app.ai_providers.openai.text import OpenAITextProvider
from app.analysis.presentation_plan_prompts import build_user_prompt
from app.services.pricing import estimate_text_cost
from tests.learning_helpers import ask, idle, mock_ai, new_collection, open_session, sent, upload
from tests.test_analysis import analysis_payload, responses_body, run_session, wait_report
from tests.test_writing import TEXT, writing_payload

SCHEMA = {"type": "object", "properties": {}, "required": [], "additionalProperties": False}


def start(client, **extra):
    r = client.post("/api/sessions", json={"topic_key": "office", "level": "intermediate", "duration_min": 10, **extra})
    assert r.status_code == 201, r.text
    return r.json()


def call(provider, **over):
    args = dict(model="gpt-6-luna", system="s", user="u", schema_name="x", schema=SCHEMA) | over
    return asyncio.run(provider.generate_json("sk-x", **args))


def openai_text(retries=2):
    return OpenAITextProvider(api_base="https://api.openai.com/v1", timeout_seconds=5, max_retries=retries)


# ---- what is sent -----------------------------------------------------------

def test_one_off_prompts_are_not_stored_in_the_paid_prompt_cache(openai_mock):
    route = openai_mock.post("/responses").mock(return_value=Response(200, json=responses_body({})))
    call(openai_text())
    call(openai_text(), effort="none")
    assert sent(route, 0)["prompt_cache_options"] == {"mode": "explicit"} and "prompt_cache_breakpoint" not in json.dumps(sent(route, 0))
    assert [sent(route, i)["reasoning"]["effort"] for i in (0, 1)] == ["low", "none"]


def test_a_refused_option_is_dropped_once_and_remembered(openai_mock):
    def respond(request):
        body = json.loads(request.content)
        if "prompt_cache_options" in body:
            return Response(400, json={"error": {"message": "Unknown parameter: 'prompt_cache_options'."}})
        if body["reasoning"]["effort"] == "none":
            return Response(400, json={"error": {"message": "Unsupported value: 'reasoning.effort' does not support 'none'."}})
        return Response(200, json=responses_body({}))

    route = openai_mock.post("/responses").mock(side_effect=respond)
    provider = openai_text()
    call(provider, effort="none")
    assert route.call_count == 3 and sent(route)["reasoning"] == {"effort": "low"}
    call(provider, effort="none")
    assert route.call_count == 4  # right the first time


def test_paid_calls_are_never_sent_again_after_a_timeout(openai_mock):
    route = openai_mock.post("/responses").mock(side_effect=ReadTimeout("slow"))
    heard = openai_mock.post("/audio/transcriptions").mock(side_effect=ReadTimeout("slow"))
    provider = openai_text(retries=2)
    for job in (
        provider.generate_json("k", model="m", system="s", user="u", schema_name="x", schema=SCHEMA),
        provider.transcribe("k", audio=b"x", filename="a.webm", content_type="audio/webm", model="gpt-transcribe"),
    ):
        with pytest.raises(Exception, match="did not respond in time"):
            asyncio.run(job)
    assert (route.call_count, heard.call_count) == (1, 1)


def test_cache_writes_are_part_of_the_estimate():
    plain = estimate_text_cost("gpt-6.1-terra", input_tokens=10_000, cached_input_tokens=0, output_tokens=0)
    assert estimate_text_cost("gpt-6.1-terra", input_tokens=10_000, cached_input_tokens=0, output_tokens=0, cache_write_tokens=10_000) == pytest.approx(plain * 1.25)


def test_plan_prompt_is_shorter_when_the_report_covers_the_language():
    common = dict(mode="interview", scenario="x", topic=None, level="beginner", corrections=[], learner_turns=["opening words"] + ["filler text " * 40] * 40 + ["closing words"])
    camera = {"head.a": 1, "hands.b": None, "hands.c": None}
    without, with_report = build_user_prompt(camera=camera, report=None, **common), build_user_prompt(camera=camera, report={"overall_score": 70}, **common)
    assert len(with_report) < 0.65 * len(without)
    assert "opening words" in with_report and "closing words" in with_report and "not measured: hands.b, hands.c" in with_report


# ---- the same work is not paid for twice --------------------------------------

def test_same_text_sent_again_returns_the_saved_feedback(configured_client, openai_mock):
    route = openai_mock.post("/responses").mock(return_value=Response(200, json=responses_body(writing_payload(natural="", professional=""))))
    body = {"kind": "email", "context": "To my team ", "text": TEXT}
    first = configured_client.post("/api/writing", json=body).json()
    assert first["natural_text"] == first["professional_text"] == first["corrected_text"]  # left empty by the AI: not repeated, so not paid for
    assert configured_client.post("/api/writing", json=body).json()["id"] == first["id"] and route.call_count == 1
    assert configured_client.post("/api/writing", json=body | {"kind": "message"}).json()["id"] != first["id"] and route.call_count == 2


def test_same_exercise_answer_is_checked_once(configured_client, openai_mock):
    openai_mock.post("/responses").mock(return_value=Response(200, json=responses_body(writing_payload())))
    wid = configured_client.post("/api/writing", json={"kind": "email", "text": TEXT}).json()["id"]
    route = openai_mock.post("/responses").mock(return_value=Response(200, json=responses_body({"is_correct": False, "feedback": "Use finish.", "suggestion": "x"})))
    before = route.call_count
    answers = [configured_client.post(f"/api/writing/{wid}/exercises/0/attempts", json={"answer": a}).json() for a in ("I need finishing slides.", "i need finishing slides")]
    assert route.call_count - before == 1 and [a["feedback"] for a in answers] == ["Use finish."] * 2


MATERIAL = b"# Pods\n\nA pod runs containers. The kubelet starts every pod on a node.\n\n# Services\n\nA service gives pods one stable address.\n"


def test_a_question_sent_again_gets_the_first_answer(configured_client, openai_mock):
    _, route = mock_ai(openai_mock)
    cid = new_collection(configured_client)
    upload(configured_client, cid, "k8s.md", MATERIAL)
    sid = open_session(configured_client, cid)["id"]
    before = route.call_count
    first = ask(configured_client, sid, "What does the kubelet start?", request_id="r1").json()
    again = ask(configured_client, sid, "What does the kubelet start?", request_id="r1").json()
    assert again == first and route.call_count - before == 1
    assert ask(configured_client, sid, "What does the kubelet start?", request_id="r2").json()["answer"]["id"] != first["answer"]["id"]


def test_a_retry_waits_for_the_answer_that_is_being_written(configured_client, openai_mock):
    _, route = mock_ai(openai_mock)
    cid = new_collection(configured_client)
    upload(configured_client, cid, "k8s.md", MATERIAL)
    sid = open_session(configured_client, cid)["id"]
    plain, before, out = route.side_effect, route.call_count, []

    def slow(request):
        time.sleep(0.3)
        return plain(request)

    route.mock(side_effect=slow)
    threads = [threading.Thread(target=lambda: out.append(ask(configured_client, sid, "What starts a pod?", request_id="r1").json())) for _ in range(2)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert out[0] == out[1] and route.call_count - before == 1


# ---- targeted retrieval -------------------------------------------------------

TOPICS = {
    "Deployments": "A deployment keeps the wanted number of replicas running and performs rolling updates of an application.",
    "Services": "A service gives a changing group of pods one stable network address and balances requests between them.",
    "Volumes": "A persistent volume keeps data on disk after a container restarts. A claim asks for storage of a certain size.",
    "Secrets": "A secret stores passwords and certificates apart from the image. Restrict who may read it.",
    "Probes": "A readiness probe decides whether traffic is sent. A liveness probe restarts a container that hangs.",
    "Autoscaling": "The horizontal autoscaler adds replicas when processor load grows and removes them when it falls.",
    "Namespaces": "A namespace separates teams and limits quotas inside one cluster.",
    "Ingress": "An ingress routes web requests by host name and path, and ends encrypted connections.",
}
QUESTIONS = {
    "How do rolling updates work?": "Deployments", "Which object gives pods a stable network address?": "Services", "Where is data kept after a container restarts?": "Volumes",
    "How should passwords and certificates be stored?": "Secrets", "What restarts a container that hangs?": "Probes", "What happens when processor load grows?": "Autoscaling",
    "How do I limit quotas for teams?": "Namespaces", "Can requests be routed by host name?": "Ingress",
}


@pytest.mark.parametrize("consent_mode", ["hybrid", "keyword"])
def test_retrieval_quality_with_few_passages(configured_client, openai_mock, consent_mode):
    """Quality gate: change the budgets or cut-offs only while every question still finds its section, first and with few others."""
    _, route = mock_ai(openai_mock)
    cid = new_collection(configured_client, search_mode=consent_mode)
    filler = " Teams should write such decisions down and look at them again every few months." * 12
    upload(configured_client, cid, "guide.md", "\n\n".join(f"# {t}\n\n{body}{filler}" for t, body in TOPICS.items()).encode())
    sent_passages = []
    for question, wanted in QUESTIONS.items():
        sid = open_session(configured_client, cid, fresh=True)["id"]
        reply = ask(configured_client, sid, question)
        assert reply.status_code == 200, reply.text
        prompt = sent(route)["input"][1]["content"]
        assert TOPICS[wanted] in prompt, question
        sent_passages.append(reply.json()["answer"]["passages_sent"])
    assert sum(sent_passages) / len(sent_passages) <= 4, sent_passages  # the budget would allow 6


# ---- voice: context window, noise reduction, reconnecting ------------------------

def test_voice_context_is_limited(configured_client, openai_mock):
    start(configured_client)
    assert sent(openai_mock.routes[1])["session"]["truncation"] == {
        "type": "retention_ratio", "retention_ratio": 0.5, "token_limits": {"post_instructions": 12_000},
    }


@pytest.mark.parametrize("setting,found,expected", [("auto", "headset", "near_field"), ("auto", "laptop", "far_field"), ("auto", None, "far_field"), ("laptop", "headset", "far_field")])
def test_automatic_noise_reduction_goes_by_the_microphone(configured_client, openai_mock, setting, found, expected):
    configured_client.put("/api/settings", json={"mic_type": setting})
    start(configured_client, microphone=found)
    assert sent(openai_mock.routes[1])["session"]["audio"]["input"]["noise_reduction"] == {"type": expected}


def test_reconnect_continues_the_same_session(configured_client, openai_mock):
    sid = start(configured_client)["session"]["id"]
    said = [{"provider_item_id": f"m{i}", "role": "user" if i % 2 else "assistant", "text": f"message number {i} " + "x" * 400, "sequence": i} for i in range(14)]
    configured_client.post(f"/api/sessions/{sid}/messages", json={"messages": said})
    r = configured_client.post(f"/api/sessions/{sid}/reconnect", json={"microphone": "headset"})
    assert r.status_code == 200 and r.json()["client_secret"].startswith("ek_") and r.headers["cache-control"] == "no-store"
    session = sent(openai_mock.routes[1])["session"]
    text = session["instructions"]
    assert "message number 13" in text and "message number 4 " in text and "message number 3 " not in text and "x" * 301 not in text
    assert session["audio"]["input"]["noise_reduction"] == {"type": "near_field"}
    assert configured_client.get("/api/sessions").json()["total"] == 1
    configured_client.post(f"/api/sessions/{sid}/end", json={})
    assert configured_client.post(f"/api/sessions/{sid}/reconnect", json={}).json()["error"]["code"] == "session_ended"


# ---- usage and transfer size -----------------------------------------------------

def test_usage_covers_the_whole_app(configured_client, openai_mock):
    openai_mock.post("/responses").mock(return_value=Response(200, json=responses_body(writing_payload())))
    configured_client.post("/api/writing", json={"kind": "email", "text": TEXT})
    openai_mock.post("/responses").mock(return_value=Response(200, json=responses_body(analysis_payload())))
    sid = run_session(configured_client)
    wait_report(configured_client, sid)
    configured_client.post(f"/api/sessions/{sid}/usage", json={"provider_response_id": "r", "input_audio_tokens": 100, "input_cached_tokens": 40, "output_audio_tokens": 50})
    mock_ai(openai_mock)
    cid = new_collection(configured_client)
    upload(configured_client, cid, "k8s.md", MATERIAL)
    usage = configured_client.get("/api/usage").json()
    areas = {a["key"]: a for a in usage["areas"]}
    assert set(areas) == {"voice", "reports", "writing", "learning"}
    assert (areas["voice"]["input_tokens"], areas["voice"]["cached_input_tokens"], areas["voice"]["output_tokens"]) == (100, 40, 50)
    assert usage["total_tokens"] == sum(a["input_tokens"] + a["output_tokens"] for a in areas.values()) and usage["estimated_cost_usd"] > 0


def test_a_failed_report_still_counts_its_tokens(configured_client, openai_mock):
    openai_mock.post("/responses").mock(return_value=Response(200, json=responses_body(analysis_payload(), status="incomplete")))
    sid = run_session(configured_client)
    assert wait_report(configured_client, sid)["status"] == "failed"
    assert configured_client.get("/api/usage").json()["areas"][0]["input_tokens"] > 0


def test_large_answers_are_compressed_but_secrets_are_not(configured_client):
    gz = {"Accept-Encoding": "gzip"}
    assert configured_client.get("/api/catalog", headers=gz).headers["content-encoding"] == "gzip"
    assert "content-encoding" not in configured_client.get("/api/health", headers=gz).headers  # too small to be worth it
    r = configured_client.post("/api/sessions", json={"topic_key": "office", "level": "beginner", "duration_min": 5}, headers=gz)
    assert "content-encoding" not in r.headers and "content-encoding" not in configured_client.get("/api/auth/me", headers=gz).headers
    from app.core.hardening import _NOT_COMPRESSED

    for path in ("/api/auth/login", "/api/sessions/4/reconnect", "/api/practice/items/3/speech", "/api/vocabulary/3/speech"):
        assert _NOT_COMPRESSED.match(path), path
    for path in ("/api/sessions/4", "/api/learning/collections", "/api/authors"):
        assert not _NOT_COMPRESSED.match(path), path


def test_old_speech_recordings_are_removed(tmp_path, monkeypatch):
    from app.services import practice_service as ps

    monkeypatch.setattr(ps, "TTS_CACHE_DIR", tmp_path)
    for name, days in (("old.mp3", 120), ("used.wav", 5), ("other.txt", 120)):
        (tmp_path / name).write_bytes(b"x")
        os.utime(tmp_path / name, (time.time() - days * 86_400,) * 2)
    assert ps.prune_speech_cache() == 1
    assert sorted(p.name for p in tmp_path.iterdir()) == ["other.txt", "used.wav"]


def test_key_checks_and_reports_are_limited(configured_client, openai_mock):
    codes = [configured_client.post("/api/providers/openai/test").status_code for _ in range(12)]
    assert 429 in codes and codes[0] == 200
    codes = [configured_client.post("/api/sessions/1/report").status_code for _ in range(12)]
    assert codes[0] == 404 and codes[-1] == 429


# ---- Gemini -----------------------------------------------------------------

@pytest.mark.parametrize("effort, level", [("none", "minimal"), ("low", "low")])
def test_gemini_thinks_little_and_forgets_a_refused_setting(effort, level):
    from app.ai_providers.gemini.text import GeminiTextProvider

    seen = []

    def answer(request):
        body = json.loads(request.content)["generationConfig"]
        seen.append(body.get("thinkingConfig"))
        if body.get("thinkingConfig"):
            return Response(400, json={"error": {"code": 400, "message": "Thinking level is not supported for this model.", "status": "INVALID_ARGUMENT"}})
        return Response(200, json={"candidates": [{"content": {"parts": [{"text": "{}"}]}, "finishReason": "STOP"}]})

    provider = GeminiTextProvider(api_base="https://x.test/v1beta", timeout_seconds=5, max_retries=0, transport=MockTransport(answer))
    call(provider, model="gemini-3.8-flash", effort=effort)
    call(provider, model="gemini-3.8-flash", effort=effort)
    assert seen == [{"thinkingLevel": level}, None, None]


def test_gemini_voice_context_is_limited():
    from app.ai_providers.base import RealtimeSessionConfig
    from app.ai_providers.gemini.provider import build_live_setup

    config = RealtimeSessionConfig(model="gemini-4-live", voice="Puck", instructions="x", transcription_model="", context_tokens=8000)
    assert build_live_setup(config)["contextWindowCompression"] == {"triggerTokens": 8000, "slidingWindow": {"targetTokens": 4000}}
