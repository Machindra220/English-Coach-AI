"""AI Presentation Coach Phase 2: voice modes, linking and the AI improvement plan."""

import json
import time

import pytest
from httpx import Response

from app.prompts.catalog import LEVELS_BY_KEY
from app.prompts.presentation_coach import VoiceModeDetails, build_presentation_instructions
from app.services.presentation_plan_service import filter_evidence, flatten_metrics
from app.analysis.compare import normalize
from tests.test_analysis import analysis_payload, responses_body
from tests.test_presentation import payload as camera_payload

LEARNER = [
    "Good morning, my name is Priya and I have been working as a backend developer for five years.",
    "In my last project I designed a payment service that handles thousands of requests every minute.",
    "When the system failed last month I coordinated the team and we restored it within two hours.",
]
COACH = ["Tell me about yourself.", "What was your biggest project?", "Describe a difficult situation."]


def plan_payload(**overrides):
    data = {
        "summary": "A clear, confident introduction with steady eye level most of the time.",
        "clarity": "Your answers followed a clear order.",
        "professionalism": "Professional tone throughout.",
        "did_well": [
            {"point": "You faced the camera most of the time.", "evidence_type": "camera", "evidence": "head.facing_camera_pct"},
            {"point": "You gave a concrete result.", "evidence_type": "transcript", "evidence": "we restored it within two hours"},
            {"point": "Invented evidence", "evidence_type": "transcript", "evidence": "I am the best engineer in the world"},
        ],
        "improve": [
            {"point": "You looked down sometimes.", "evidence_type": "camera", "evidence": "head.looking_down_pct", "suggestion": "Keep your chin level."},
            {"point": "Hands were not measured", "evidence_type": "camera", "evidence": "hands.gesture_level", "suggestion": "x"},
            {"point": "Tense", "evidence_type": "report", "evidence": "grammar_score", "suggestion": "Review present perfect."},
            {"point": "Made up key", "evidence_type": "camera", "evidence": "head.smile_pct", "suggestion": "x"},
        ],
        "body_language_exercises": ["Record a 1-minute answer with your chin level."],
        "speaking_exercises": ["Answer 'Tell me about yourself' in 60 seconds."],
        "next_session": {"mode": "interview", "topic": "Technical interview: system design", "duration_min": 10, "reason": "Build on your project story."},
    }
    data.update(overrides)
    return data


def openai_text(openai_mock, plan=None, plan_status=200):
    calls = {"analysis": 0, "plan": 0}

    def handler(request):
        body = json.loads(request.content)
        name = body["text"]["format"]["name"]
        if name == "presentation_plan":
            calls["plan"] += 1
            if plan_status != 200:
                return Response(plan_status, json={"error": {"message": "boom"}})
            return Response(200, json=responses_body(plan or plan_payload()))
        calls["analysis"] += 1
        return Response(200, json=responses_body(analysis_payload()))

    openai_mock.post("/responses").mock(side_effect=handler)
    return calls


def start_voice(client, mode="interview", **pres):
    topic = {"interview": "pc_interview", "presentation": "pc_presentation", "meeting": "pc_meeting"}[mode]
    body = {"topic_key": topic, "level": "intermediate", "duration_min": 5, "presentation": {"mode": mode, **pres}}
    return client.post("/api/sessions", json=body)


def voice_session(client, mode="interview", learner=LEARNER, end=True):
    r = start_voice(client, mode)
    assert r.status_code == 201, r.text
    sid = r.json()["session"]["id"]
    msgs, seq = [], 1
    for i, (c, u) in enumerate(zip(COACH, learner)):
        msgs.append({"provider_item_id": f"a{i}", "role": "assistant", "text": c, "sequence": seq})
        msgs.append({"provider_item_id": f"u{i}", "role": "user", "text": u, "sequence": seq + 1, "speech_ms": 5000})
        seq += 2
    client.post(f"/api/sessions/{sid}/messages", json={"messages": msgs})
    if end:
        client.post(f"/api/sessions/{sid}/end", json={"reason": "user_ended"})
    return sid


def wait_plan(client, pid, timeout=5.0):
    deadline = time.time() + timeout
    while time.time() < deadline:
        r = client.get(f"/api/presentation/sessions/{pid}").json()
        if r["plan_status"] not in ("pending", "running", "waiting"):
            return r
        time.sleep(0.05)
    raise AssertionError(f"plan not finished: {r}")


# ---- prompts / session start -------------------------------------------
@pytest.mark.parametrize(
    "details, expect",
    [
        (VoiceModeDetails(mode="interview", interview_type="technical", role="Backend developer"), ["interview", "Backend developer"]),
        (VoiceModeDetails(mode="presentation", presentation_topic="production_incident"), ["presentation", "incident"]),
        (VoiceModeDetails(mode="meeting", meeting_scenario="delay"), ["meeting", "delay"]),
        (VoiceModeDetails(mode="interview", interview_type="behavioural"), ["behavioural", "situation, task, action and result", "mistake you made"]),
        (VoiceModeDetails(mode="presentation", presentation_topic="client_pitch"), ["presentation", "client"]),
        (VoiceModeDetails(mode="presentation", presentation_topic="product_demo"), ["product demo"]),
        (VoiceModeDetails(mode="presentation", presentation_topic="public_speech"), ["short speech"]),
        (VoiceModeDetails(mode="meeting", meeting_scenario="daily_standup"), ["stand-up", "yesterday"]),
        (VoiceModeDetails(mode="meeting", meeting_scenario="giving_feedback"), ["feedback"]),
        (VoiceModeDetails(mode="meeting", meeting_scenario="negotiation"), ["negotiat"]),
        (VoiceModeDetails(mode="meeting", meeting_scenario="client_call"), ["client call"]),
    ],
)
def test_presentation_prompts_per_mode(details, expect):
    text = build_presentation_instructions(details, LEVELS_BY_KEY["intermediate"], 5)
    for word in expect:
        assert word.lower() in text.lower()
    # The coach can't see the camera and must not pretend to.
    assert "camera" in text.lower()


def test_general_interview_has_no_star_instruction():
    text = build_presentation_instructions(VoiceModeDetails(mode="interview"), LEVELS_BY_KEY["intermediate"], 5)
    assert "situation, task, action and result" not in text
    assert "Tell me about yourself." in text


@pytest.mark.parametrize(
    "extra",
    [
        {"interview_type": "behavioural"},
        {"mode": "presentation", "presentation_topic": "product_demo"},
        {"mode": "meeting", "meeting_scenario": "negotiation"},
    ],
)
def test_new_scenarios_accepted(configured_client, openai_mock, extra):
    mode = extra.pop("mode", "interview")
    r = start_voice(configured_client, mode, **extra)
    assert r.status_code == 201, r.text


def test_unknown_scenario_rejected(configured_client):
    r = start_voice(configured_client, "meeting", meeting_scenario="karaoke")
    assert r.status_code == 422


@pytest.mark.parametrize("scenario", ["client_presentation", "product_demo", "short_speech", "standup_update"])
def test_new_camera_scenarios_saved(client, scenario):
    r = client.post("/api/presentation/sessions", json=camera_payload(scenario=scenario))
    assert r.status_code == 201, r.text
    assert client.get(f"/api/presentation/sessions/{r.json()['id']}").json()["scenario"] == scenario


def test_catalog_hides_presentation_topics(client):
    keys = [t["key"] for t in client.get("/api/catalog").json()["topics"]]
    assert keys and not any(k.startswith("pc_") for k in keys)


def test_presentation_mode_turns_off_auto_response(configured_client, openai_mock):
    r = start_voice(configured_client, "presentation", presentation_topic="technical_project")
    assert r.status_code == 201, r.text
    td = json.loads(openai_mock.calls[-1].request.content)["session"]["audio"]["input"]["turn_detection"]
    assert td["create_response"] is False and td["interrupt_response"] is False

    r = start_voice(configured_client, "interview", interview_type="general")
    td = json.loads(openai_mock.calls[-1].request.content)["session"]["audio"]["input"].get("turn_detection") or {}
    assert td.get("create_response", True) is True


def test_hidden_topic_requires_matching_mode(configured_client):
    r = configured_client.post("/api/sessions", json={"topic_key": "pc_interview", "level": "intermediate", "duration_min": 5})
    assert r.status_code == 422
    r = configured_client.post(
        "/api/sessions",
        json={"topic_key": "pc_meeting", "level": "intermediate", "duration_min": 5, "presentation": {"mode": "interview"}},
    )
    assert r.status_code == 422
    r = configured_client.post(
        "/api/sessions", json={"topic_key": "office", "level": "intermediate", "duration_min": 5, "presentation": {"mode": "interview"}}
    )
    assert r.status_code == 422


# ---- linking --------------------------------------------------------------
def test_link_validation(configured_client, openai_mock):
    openai_text(openai_mock)
    sid = voice_session(configured_client, "interview")
    c = configured_client
    assert c.post("/api/presentation/sessions", json=camera_payload(practice_session_id=sid)).status_code == 422  # camera_only
    assert c.post("/api/presentation/sessions", json=camera_payload(mode="meeting", practice_session_id=sid)).status_code == 422
    assert c.post("/api/presentation/sessions", json=camera_payload(mode="interview", practice_session_id=99999)).status_code == 404
    ok = c.post("/api/presentation/sessions", json=camera_payload(mode="interview", practice_session_id=sid))
    assert ok.status_code == 201, ok.text
    assert c.post("/api/presentation/sessions", json=camera_payload(mode="interview", practice_session_id=sid)).status_code == 409


def test_camera_only_has_no_plan(client):
    body = client.post("/api/presentation/sessions", json=camera_payload()).json()
    assert body["mode"] == "camera_only" and body["plan_status"] == "none" and body["plan"] is None
    assert client.post(f"/api/presentation/sessions/{body['id']}/plan").status_code == 409


# ---- plan ---------------------------------------------------------------
def test_plan_generated_after_report_with_evidence_filter(configured_client, openai_mock):
    calls = openai_text(openai_mock)
    configured_client.put("/api/settings", json={"auto_analyze": False})  # report still runs for Presentation Coach
    sid = voice_session(configured_client, "interview")
    pid = configured_client.post("/api/presentation/sessions", json=camera_payload(mode="interview", practice_session_id=sid)).json()["id"]
    body = wait_plan(configured_client, pid)
    assert body["plan_status"] == "completed", body
    assert body["report_status"] == "completed"
    plan = body["plan"]
    assert [p["evidence"] for p in plan["did_well"]] == ["head.facing_camera_pct", "we restored it within two hours"]
    # hands.gesture_level was not measured (null) and head.smile_pct doesn't exist: both dropped.
    assert [p["evidence"] for p in plan["improve"]] == ["head.looking_down_pct", "grammar_score"]
    assert "hands.gesture_level" in plan["camera_limited"]
    assert plan["communication_available"] is True
    assert plan["next_session"]["duration_min"] == 10
    assert body["plan_cost_usd"] is not None and body["plan_model"]
    assert calls == {"analysis": 1, "plan": 1}

    sent = [json.loads(c.request.content) for c in openai_mock.calls if c.request.url.path.endswith("/responses")]
    plan_req = next(s for s in sent if s["text"]["format"]["name"] == "presentation_plan")
    text = json.dumps(plan_req)
    assert "head.looking_down_pct: 12.0" in text and "restored it within two hours" in text

    listing = configured_client.get("/api/presentation/sessions").json()["items"][0]
    assert listing["mode"] == "interview" and listing["plan_status"] == "completed"


def test_plan_waits_for_voice_end(configured_client, openai_mock):
    openai_text(openai_mock)
    sid = voice_session(configured_client, "meeting", end=False)
    pid = configured_client.post("/api/presentation/sessions", json=camera_payload(mode="meeting", practice_session_id=sid)).json()["id"]
    assert configured_client.get(f"/api/presentation/sessions/{pid}").json()["plan_status"] == "waiting"
    configured_client.post(f"/api/sessions/{sid}/end", json={"reason": "page_closed"})
    assert wait_plan(configured_client, pid)["plan_status"] == "completed"


def test_too_little_speech_is_skipped(configured_client, openai_mock):
    calls = openai_text(openai_mock)
    sid = voice_session(configured_client, "interview", learner=["Hello.", "Yes, I think so.", "Okay."])
    pid = configured_client.post("/api/presentation/sessions", json=camera_payload(mode="interview", practice_session_id=sid)).json()["id"]
    body = wait_plan(configured_client, pid)
    assert body["plan_status"] == "skipped" and "enough speech" in body["plan_error"]
    assert calls["plan"] == 0


def test_failed_plan_can_be_retried(configured_client, openai_mock):
    openai_text(openai_mock, plan_status=500)
    sid = voice_session(configured_client, "presentation")
    pid = configured_client.post("/api/presentation/sessions", json=camera_payload(mode="presentation", practice_session_id=sid)).json()["id"]
    body = wait_plan(configured_client, pid)
    assert body["plan_status"] == "failed" and body["plan_error"]
    openai_text(openai_mock)
    r = configured_client.post(f"/api/presentation/sessions/{pid}/plan")
    assert r.status_code == 202
    assert wait_plan(configured_client, pid)["plan_status"] == "completed"


def test_deleting_voice_session_keeps_camera_summary(configured_client, openai_mock):
    openai_text(openai_mock)
    sid = voice_session(configured_client, "interview")
    pid = configured_client.post("/api/presentation/sessions", json=camera_payload(mode="interview", practice_session_id=sid)).json()["id"]
    wait_plan(configured_client, pid)
    if configured_client.delete(f"/api/sessions/{sid}").status_code in (200, 204):
        body = configured_client.get(f"/api/presentation/sessions/{pid}").json()
        assert body["practice_session_id"] is None and body["metrics"]["head"]["facing_camera_pct"] == 81.0


# ---- unit: evidence filter -------------------------------------------------
def test_filter_evidence_units():
    camera = flatten_metrics({"head": {"available": True, "looking_down_pct": 10.0, "tilt": None}})
    assert camera == {"head.looking_down_pct": 10.0, "head.tilt": None}
    words = normalize("I didn't go to the meeting, because I was ill.")
    items = [
        {"point": "a", "evidence_type": "camera", "evidence": "head.looking_down_pct"},
        {"point": "b", "evidence_type": "camera", "evidence": "head.tilt"},
        {"point": "c", "evidence_type": "transcript", "evidence": "“didn't go to the meeting”"},
        {"point": "d", "evidence_type": "transcript", "evidence": "the meeting"},  # under 3 words
        {"point": "e", "evidence_type": "transcript", "evidence": "go meeting because"},  # not contiguous
        {"point": "f", "evidence_type": "report", "evidence": "corrections"},
        {"point": "", "evidence_type": "camera", "evidence": "head.looking_down_pct"},
    ]
    kept = filter_evidence(items, camera=camera, report=None, has_corrections=True, transcript_words=words)
    assert [k["point"] for k in kept] == ["a", "c", "f"]

