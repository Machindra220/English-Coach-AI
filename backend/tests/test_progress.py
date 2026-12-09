"""Phase 3: mistake notebook filters, vocabulary notebook, analytics and recommendations."""

import json
from datetime import timedelta

import pytest
from httpx import Response

from app.core.time import utcnow
from tests.test_analysis import analysis_payload, responses_body, run_session, wait_report


def _shift_session(client, sid, days_ago):
    """Move a session (and its attempts) back in time, as if it happened `days_ago` days ago."""

    async def go():
        from sqlalchemy import update

        from app.models import PracticeSession

        when = utcnow() - timedelta(days=days_ago)
        async with client.app.state.db.sessionmaker() as db:
            await db.execute(update(PracticeSession).where(PracticeSession.id == sid).values(started_at=when, last_activity_at=when))
            await db.commit()

    client.portal.call(go)


def _payload_with(categories):
    data = analysis_payload()
    base = data["corrections"][0]
    data["corrections"] = [
        {**base, "turn": i % 4 + 1, "original": f"wrong sentence {cat} {i}", "corrected": f"right sentence {cat} {i}", "category": cat}
        for i, cat in enumerate(categories)
    ]
    data["grammar_counts"] = {"sentences_total": 5, "sentences_with_errors": min(5, len(categories))}
    return data


@pytest.fixture
def history(configured_client, openai_mock):
    """Four analysed sessions over four consecutive days: prepositions keep recurring, tense fades."""
    route = openai_mock.post("/responses")
    plan = [
        (3, ["preposition", "tense", "tense", "article"]),
        (2, ["preposition", "tense", "tense"]),
        (1, ["preposition", "article"]),
        (0, ["preposition"]),
    ]
    ids = []
    for days_ago, cats in plan:
        route.mock(return_value=Response(200, json=responses_body(_payload_with(cats))))
        sid = run_session(configured_client)
        assert wait_report(configured_client, sid)["status"] == "completed"
        _shift_session(configured_client, sid, days_ago)
        ids.append(sid)
    return ids


def test_notebook_search_category_and_counts(configured_client, history):
    all_items = configured_client.get("/api/practice/items?status=all").json()
    assert all_items["total"] == 10 and all_items["counts"] == {"to_practice": 10, "learned": 0}
    cats = {c["key"]: c["count"] for c in all_items["categories"]}
    assert cats == {"preposition": 4, "tense": 4, "article": 2}
    assert all_items["categories"][0]["label"]

    prep = configured_client.get("/api/practice/items?status=all&category=preposition").json()
    assert prep["total"] == 4 and all(i["category"] == "preposition" for i in prep["items"])

    found = configured_client.get("/api/practice/items?status=all&q=ARTICLE").json()
    assert found["total"] == 2

    page = configured_client.get("/api/practice/items?status=all&limit=3&offset=9").json()
    assert len(page["items"]) == 1 and page["total"] == 10


def test_vocabulary_notebook(configured_client, history, openai_mock, tmp_path, monkeypatch):
    voc = configured_client.get("/api/vocabulary").json()
    assert voc["total"] == 4 and voc["counts"] == {"new": 4, "learned": 0}
    item = voc["items"][0]
    assert item["suggestion"] == "a significant challenge" and item["session_topic"] == "Office Communication"

    r = configured_client.put(f"/api/vocabulary/{item['id']}/status", json={"status": "learned"})
    assert r.status_code == 200 and r.json()["status"] == "learned" and r.json()["learned_at"]
    assert configured_client.get("/api/vocabulary?status=learned").json()["total"] == 1
    assert configured_client.get("/api/vocabulary?q=nothing-like-this").json()["total"] == 0
    assert configured_client.put("/api/vocabulary/999/status", json={"status": "learned"}).status_code == 404

    import app.services.practice_service as ps

    monkeypatch.setattr(ps, "TTS_CACHE_DIR", tmp_path / "tts")
    tts = openai_mock.post("/audio/speech").mock(return_value=Response(200, content=b"ID3voc"))
    audio = configured_client.get(f"/api/vocabulary/{item['id']}/speech")
    assert audio.status_code == 200 and audio.content == b"ID3voc"
    assert json.loads(tts.calls.last.request.content)["input"] == "I'm facing a significant challenge in my project."


def test_reanalysis_blocked_when_vocabulary_learned(configured_client, history):
    voc = configured_client.get("/api/vocabulary").json()["items"][0]
    configured_client.put(f"/api/vocabulary/{voc['id']}/status", json={"status": "learned"})
    r = configured_client.post(f"/api/sessions/{voc['session_id']}/report?force=true")
    assert r.status_code == 409


def test_analytics_streak_weekly_and_scores(configured_client, history):
    a = configured_client.get("/api/analytics?weeks=4&tz_offset_minutes=0").json()
    assert a["total_sessions"] == 4 and a["analysed_sessions"] == 4
    assert a["streak"]["current_days"] == 4 and a["streak"]["practiced_today"] is True
    assert a["streak"]["longest_days"] == 4 and a["streak"]["active_days_last_30"] == 4
    assert len(a["weekly"]) == 4 and sum(w["sessions"] for w in a["weekly"]) == 4
    assert a["weekly"][-1]["sessions"] >= 1  # this week
    assert len(a["score_history"]) == 4
    assert [p["session_id"] for p in a["score_history"]] == history  # chronological


def test_recurring_mistakes_and_trend(configured_client, history):
    a = configured_client.get("/api/analytics").json()
    rec = {r["category"]: r for r in a["recurring_mistakes"]}
    assert set(rec) == {"preposition", "tense", "article"}
    assert rec["preposition"]["sessions"] == 4 and rec["preposition"]["trend"] == "steady"
    # tense: 2 in the 1 earlier report, 2 across the 3 recent ones (0.67 per session) -> improving
    assert rec["tense"]["earlier_per_session"] == 2.0 and rec["tense"]["trend"] == "improving"
    assert a["top_mistakes"][0]["category"] in ("preposition", "tense")
    assert a["mistakes"]["total"] == 10 and a["mistakes"]["to_practice"] == 10


def test_improvement_needs_four_reports(configured_client, history):
    a = configured_client.get("/api/analytics").json()
    grammar = next(i for i in a["improvement"] if i["metric"] == "grammar")
    # grammar: 5 sentences, errors 4,3,2,1 -> 20,40,60,80; first 2 vs last 2 -> 30 vs 70
    assert grammar == {"metric": "grammar", "label": "Grammar", "earlier": 30, "recent": 70, "change": 40, "reports_compared": 2}


def test_recommendations_are_based_on_data(configured_client, history):
    recs = configured_client.get("/api/analytics").json()["recommendations"]
    kinds = [r["kind"] for r in recs]
    assert kinds[0] == "focus_category" and "/mistakes?category=" in recs[0]["action_url"]
    assert "practice_mistakes" in kinds and "next_topic" in kinds and "vocabulary" in kinds
    assert "streak" not in kinds  # practised today
    nxt = next(r for r in recs if r["kind"] == "next_topic")
    assert nxt["action_url"] == "/practice?topic=meetings"


def test_analytics_empty_state(configured_client):
    a = configured_client.get("/api/analytics").json()
    assert a["total_sessions"] == 0 and a["streak"]["current_days"] == 0
    assert a["improvement"] == [] and a["recurring_mistakes"] == []
    assert [r["kind"] for r in a["recommendations"]] == ["start"]
    assert all(w["sessions"] == 0 and w["grammar"] is None for w in a["weekly"])


def test_streak_uses_local_day(configured_client, openai_mock):
    openai_mock.post("/responses").mock(return_value=Response(200, json=responses_body(analysis_payload())))
    sid = run_session(configured_client)
    _shift_session(configured_client, sid, 2)
    a = configured_client.get("/api/analytics?tz_offset_minutes=-330").json()
    assert a["streak"]["current_days"] == 0 and a["streak"]["longest_days"] == 1
    assert any(r["kind"] == "streak" for r in a["recommendations"])


def test_history_topic_filter(configured_client):
    run_session(configured_client, end=True)
    assert configured_client.get("/api/sessions?topic_key=office").json()["total"] == 1
    assert configured_client.get("/api/sessions?topic_key=meetings").json()["total"] == 0
