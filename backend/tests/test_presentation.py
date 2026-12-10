"""AI Presentation Coach: storing camera practice summaries (numbers only)."""

import copy

import pytest


def payload(**overrides):
    data = {
        "scenario": "self_introduction",
        "topic": "  Introduce yourself to a new team  ",
        "posture_mode": "sitting",
        "coach": "female",
        "planned_duration_sec": 120,
        "duration_sec": 118,
        "analysed_sec": 110.5,
        "end_reason": "time_limit",
        "data_quality": "limited",
        "started_at": "2026-12-10T08:00:00Z",
        "metrics": {
            "framing": {"face_visible_pct": 96.0, "centered_pct": 88.0, "too_close_pct": 0, "too_far_pct": 3, "out_of_frame_events": 1, "low_light_pct": 0},
            "head": {"available": True, "facing_camera_pct": 81.0, "looking_down_pct": 12.0, "head_tilt_pct": 4.0, "looking_away_pct": 5},
            "posture": {"available": True, "shoulders_level_pct": 90.0, "uneven_shoulders_pct": 6.0, "leaning_in_pct": 8.0, "slumped_pct": 2.0, "leaning_side_pct": 1.0, "stance": "unknown"},
            "movement": {"available": True, "level": "natural", "restless_pct": 4.0, "still_pct": 30.0},
            "hands": {"available": False, "visible_pct": 6.0, "gesture_level": None, "hand_on_face_events": 0},
        },
        "highlights": ["You faced the camera for most of the session."],
        "improvements": [
            {"area": "head", "observation": "You looked down for 12% of the time.", "suggestion": "Keep your chin level."}
        ],
        "exercises": ["Practise a 30-second introduction while keeping your chin level."],
        "tips_shown": 3,
        "client_version": "pc-1.0",
    }
    data.update(overrides)
    return data


def test_create_get_list_delete(client):
    r = client.post("/api/presentation/sessions", json=payload())
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["topic"] == "Introduce yourself to a new team"
    assert body["metrics"]["head"]["facing_camera_pct"] == 81.0
    assert body["metrics"]["hands"]["available"] is False
    assert body["improvements"][0]["area"] == "head"
    assert body["started_at"] == "2026-12-10T08:00:00Z"
    sid = body["id"]

    assert client.get(f"/api/presentation/sessions/{sid}").json()["exercises"] == payload()["exercises"]

    client.post("/api/presentation/sessions", json=payload(started_at="2026-12-10T09:00:00Z", scenario="free", topic=None))
    listing = client.get("/api/presentation/sessions").json()
    assert listing["total"] == 2
    assert [i["scenario"] for i in listing["items"]] == ["free", "self_introduction"]
    assert "metrics" not in listing["items"][0]

    assert client.delete(f"/api/presentation/sessions/{sid}").status_code == 204
    assert client.get(f"/api/presentation/sessions/{sid}").status_code == 404
    assert client.delete(f"/api/presentation/sessions/{sid}").status_code == 404


def test_analysed_time_never_exceeds_duration(client):
    body = client.post("/api/presentation/sessions", json=payload(duration_sec=60, analysed_sec=90)).json()
    assert body["analysed_sec"] == 60


@pytest.mark.parametrize(
    "path, value",
    [
        (("scenario",), "mind_reading"),
        (("coach",), "robot"),
        (("posture_mode",), "lying"),
        (("planned_duration_sec",), 10),
        (("duration_sec",), -1),
        (("data_quality",), "perfect"),
        (("metrics", "head", "facing_camera_pct"), 140),
        (("metrics", "posture", "stance"), "dancing"),
        (("metrics", "hands", "gesture_level"), "wild"),
        (("highlights",), ["x" * 301]),
        (("highlights",), ["a"] * 6),
        (("improvements",), [{"area": "emotion", "observation": "a", "suggestion": "b"}]),
        (("topic",), "t" * 201),
    ],
)
def test_validation(client, path, value):
    data = copy.deepcopy(payload())
    target = data
    for key in path[:-1]:
        target = target[key]
    target[path[-1]] = value
    assert client.post("/api/presentation/sessions", json=data).status_code == 422


def test_unknown_metric_fields_are_dropped(client):
    data = payload()
    data["metrics"]["head"]["confidence_score"] = 99
    body = client.post("/api/presentation/sessions", json=data).json()
    assert "confidence_score" not in body["metrics"]["head"]


def test_coach_setting(client):
    assert client.get("/api/settings").json()["presentation_coach"] == "female"
    assert client.put("/api/settings", json={"presentation_coach": "male"}).json()["presentation_coach"] == "male"
    assert client.put("/api/settings", json={"presentation_coach": "robot"}).status_code == 422


def test_migration_0006_up_and_down(tmp_path):
    import sqlite3

    from alembic import command

    from app.db.migrate import alembic_config

    url = f"sqlite+aiosqlite:///{(tmp_path / 'm.db').as_posix()}"
    cfg = alembic_config(url)
    command.upgrade(cfg, "0005")
    db = sqlite3.connect(tmp_path / "m.db")
    db.execute("insert into users (id, display_name, english_level) values (1, 'x', 'beginner')")
    db.execute(
        "insert into user_settings (user_id, preferred_provider, realtime_model, transcription_model, voice, default_level, default_duration_min, store_audio)"
        " values (1, 'openai', 'gpt-realtime-2.1-mini', 'gpt-transcribe', 'marin', 'beginner', 10, 0)"
    )
    db.commit()
    command.upgrade(cfg, "head")
    assert db.execute("select presentation_coach from user_settings").fetchone() == ("female",)
    tables = {r[0] for r in db.execute("select name from sqlite_master where type='table'")}
    assert "presentation_sessions" in tables
    command.downgrade(cfg, "0005")
    tables = {r[0] for r in db.execute("select name from sqlite_master where type='table'")}
    assert "presentation_sessions" not in tables


def test_accepts_beacon_text_plain(client):
    import json

    r = client.post("/api/presentation/sessions", content=json.dumps(payload()), headers={"Content-Type": "text/plain"})
    assert r.status_code == 201, r.text
    assert client.post("/api/presentation/sessions", content="not json", headers={"Content-Type": "text/plain"}).status_code == 422


# ---- Phase 3: progress over time -------------------------------------------
def _metrics(facing, down, level, out_events, head_ok=True):
    m = copy.deepcopy(payload()["metrics"])
    m["head"].update({"available": head_ok, "facing_camera_pct": facing, "looking_down_pct": down})
    m["posture"]["shoulders_level_pct"] = level
    m["framing"]["out_of_frame_events"] = out_events
    return m


def test_progress_trends_exclude_insufficient_and_keep_gaps(client):
    from datetime import datetime, timedelta, timezone

    now = datetime.now(timezone.utc)
    iso = lambda d: (now - timedelta(days=d)).strftime("%Y-%m-%dT%H:%M:%SZ")  # noqa: E731
    client.post("/api/presentation/sessions", json=payload(started_at=iso(20), data_quality="good", analysed_sec=120, duration_sec=120, metrics=_metrics(60, 30, 70, 4)))
    client.post("/api/presentation/sessions", json=payload(started_at=iso(10), data_quality="insufficient", metrics=_metrics(10, 90, 10, 9)))
    client.post(
        "/api/presentation/sessions",
        json=payload(started_at=iso(1), data_quality="limited", analysed_sec=60, duration_sec=60, metrics=_metrics(None, None, 90, 1, head_ok=False),
                     improvements=[{"area": "posture", "observation": "x", "suggestion": "y"}]),
    )
    r = client.get("/api/presentation/progress").json()
    assert r["sessions"] == 3 and r["usable_sessions"] == 2
    first, last = r["points"]
    assert first["facing_camera_pct"] == 60 and first["out_of_frame_per_min"] == 2.0
    assert last["facing_camera_pct"] is None and last["looking_down_pct"] is None  # not measured -> gap, not zero
    assert last["shoulders_level_pct"] == 90
    assert r["practice_minutes"] == round((120 + 118 + 60) / 60, 1)
    areas = {a["area"]: a["sessions"] for a in r["frequent_areas"]}
    assert areas["head"] == 1 and areas["posture"] == 1

    assert client.get("/api/presentation/progress?days=5").json()["sessions"] == 1
    assert client.get("/api/presentation/progress?mode=interview").json()["sessions"] == 0
    assert client.get("/api/presentation/progress?mode=bogus").status_code == 422


def test_progress_empty(client):
    r = client.get("/api/presentation/progress").json()
    assert r == {"sessions": 0, "usable_sessions": 0, "practice_minutes": 0.0, "this_month_minutes": 0.0, "last_month_minutes": 0.0, "points": [], "frequent_areas": []}
