"""Learning journal, reflection, study time and activity numbers."""

import json
import sqlite3
from datetime import date, datetime, timedelta, timezone

import pytest
from alembic import command
from sqlalchemy import update

from app.core.local_time import local_day
from app.db.migrate import alembic_config, upgrade_to_head
from app.models import LearningActivity, LearningAttempt
from tests.learning_helpers import COURSE_ANSWERS, new_collection, sent
from tests.test_learning_course import answers, book, lesson, make_plan, pick  # noqa: F401
from tests.test_learning_practice import execute, reply, right, start, topic  # noqa: F401

API = "/api/learning"
INDIA = {"X-Time-Offset": "-330"}
ENTRY = {
    "title": "My day with pods", "covered": "Pods.", "concepts": ["Pod"], "takeaways": ["Pods hold containers."], "difficult": [], "questions": ["Why do pods restart?"],
    "next_steps": ["Read about nodes"], "reflections": "",
}


@pytest.fixture(autouse=True)
def journal_answer(monkeypatch):
    monkeypatch.setitem(COURSE_ANSWERS, "journal_entry", ENTRY)


def entries(c, **query):
    r = c.get(f"{API}/journal", params=query)
    assert r.status_code == 200, r.text
    return r.json()["items"]


def activity(c, **kw):
    r = c.get(f"{API}/activity", **kw)
    assert r.status_code == 200, r.text
    return r.json()


def finish(c, tid):
    assert c.put(f"{API}/topics/{tid}", json={"status": "completed"}).status_code == 200


def take_quiz(c, tid, correct=True):
    quiz = start(c, tid)
    for q in quiz["questions"]:
        reply(c, quiz, q, **(right(q) if q["options"] and correct else {}))
    assert c.post(f"{API}/topics/{tid}/review", json={"round": quiz["round"]}).status_code == 200
    return quiz


def note(c, client_id="note-0001", **data):
    return c.post(f"{API}/journal", json={"client_id": client_id, **data})


# ---- own entries --------------------------------------------------------------

def test_write_change_find_and_delete_an_entry(topic):  # noqa: F811
    c, cid, _, tid = topic
    draft = note(c, title="", draft=True, understood="Half a thou").json()
    assert draft["draft"] and draft["title"] == "" and draft["kind"] == "note"
    assert note(c, title="", draft=True).json()["id"] == draft["id"]  # sent again after a lost reply
    url = f"{API}/journal/{draft['id']}"
    assert c.put(url, json={"draft": False}).json()["error"]["code"] == "title_missing"
    saved = c.put(url, json={"title": "  Pods   today ", "draft": False, "topic_id": tid, "understanding": 4, "difficult": "100% of probes", "day": "2026-12-20"}).json()
    assert (saved["title"], saved["course"], saved["topic"], saved["understood"]) == ("Pods today", "Kubernetes book", "Pods", "Half a thou")
    assert c.put(url, json={"understanding": None}).json()["understanding"] is None
    c.put(url, json={"understanding": 4})
    note(c, "note-0002", title="Something else", understanding=2)
    for query, found in [
        ({"q": "PODS probes"}, 1), ({"q": "100%"}, 1), ({"q": "1%0"}, 0), ({"q": "_"}, 0), ({"start": "2026-12-21"}, 1), ({"end": "2026-12-20"}, 1), ({"collection_id": cid}, 1),
        ({"topic_id": tid}, 1), ({"kind": "quiz"}, 0), ({"understanding": 2}, 1), ({"drafts": True}, 0), ({"limit": 1}, 1), ({}, 2),
    ]:
        assert len(entries(c, **query)) == found, query
    s = c.get(f"{API}/journal/summary").json()
    assert (s["entries"], s["journal_days"], s["topics_covered"], s["average_understanding"], s["rated_entries"]) == (2, 2, 1, 3.0, 2)
    assert s["collections"] == [{"id": cid, "title": "Kubernetes book"}] and s["topics"] == [{"id": tid, "title": "Pods"}]
    assert c.delete(url).status_code == 204 and c.get(url).status_code == 404


def test_limits_and_wrong_links(topic, book):  # noqa: F811
    c, cid, _, tid = topic
    other = new_collection(c, "Other")
    for bad in ({"title": "x", "understanding": 6}, {"title": "x" * 201}, {"title": "x", "covered": "x" * 10_001}, {"title": "x", "day": "1890-01-01"}):
        assert note(c, **bad).status_code == 422, bad
    assert note(c, title="").status_code == 409
    assert note(c, title="x", collection_id=999).status_code == 404
    assert note(c, title="x", collection_id=other, topic_id=tid).status_code == 404
    assert entries(c) == []


def test_entries_outlive_their_course(topic):  # noqa: F811
    c, cid, _, tid = topic
    finish(c, tid)
    note(c, title="Mine", topic_id=tid)
    before = activity(c)["topics_completed"]
    assert c.delete(f"{API}/collections/{cid}").status_code == 204
    kept = entries(c)
    assert [e["course"] for e in kept] == ["Kubernetes book"] * 2 and {e["collection_id"] for e in kept} == {None}
    assert before == activity(c)["topics_completed"] == 1


# ---- automatic entries -----------------------------------------------------------

def test_finished_topic_writes_one_entry_without_ai(topic):  # noqa: F811
    c, cid, responses, tid = topic
    lesson(c, tid)
    take_quiz(c, tid, correct=False)
    calls = responses.call_count
    finish(c, tid)
    finish(c, tid)  # sent twice
    [e] = entries(c, kind="topic")
    assert e["title"] == "Completed: Pods" and e["origin"] == "auto" and (e["collection_id"], e["topic_id"]) == (cid, tid)
    assert e["takeaways"] == "- Pods run containers." and "[S1]" not in json.dumps(e) and "- Pod" in e["concepts"]
    assert e["difficult"].count("- ") == 5 and e["understood"] == "" and "First revision on" in e["next_steps"]
    assert e["understanding"] is None  # only the learner rates themselves
    c.put(f"{API}/topics/{tid}", json={"felt": "hard"})
    assert entries(c, kind="topic")[0]["difficult"].startswith("I found this topic difficult.")
    c.put(f"{API}/journal/{e['id']}", json={"takeaways": "My words"})
    c.put(f"{API}/topics/{tid}", json={"felt": "ok"})
    c.put(f"{API}/topics/{tid}", json={"status": "in_progress"})
    finish(c, tid)
    [again] = entries(c, kind="topic")
    assert again["takeaways"] == "My words" and again["id"] == e["id"]
    assert responses.call_count == calls


def test_quiz_revision_and_task_entries(topic):  # noqa: F811
    c, _, responses, tid = topic
    quiz = start(c, tid)
    chosen = next(q for q in quiz["questions"] if q["options"])
    wrong = next(i for i, o in enumerate(chosen["options"]) if o not in ("Containers", "The kubelet", "False"))
    reply(c, quiz, chosen, choice=wrong)
    c.post(f"{API}/topics/{tid}/review", json={"round": quiz["round"]})
    [e] = entries(c, kind="quiz")
    assert e["title"] == "Quiz: Pods (0%)" and f"I answered: {chosen['options'][wrong]}. Better: " in e["mistakes"] and "lesson again" in e["next_steps"]
    take_quiz(c, tid)
    [e] = entries(c, kind="quiz")  # one entry per topic and day
    assert e["title"] != "Quiz: Pods (0%)" and e["covered"].startswith("5 questions")
    for _ in range(2):
        c.post(f"{API}/topics/{tid}/review", json={})
    assert len(entries(c, kind="revision")) == 1
    task = c.post(f"{API}/topics/{tid}/tasks", json={"size": "exercise"}).json()["id"]
    c.post(f"{API}/tasks/{task}/review", json={"submission": "image: nginx", "deep": False})
    calls = responses.call_count
    for done in (True, True, False, True):
        c.put(f"{API}/tasks/{task}", json={"done": done})
    [e] = entries(c, kind="task")
    assert e["understood"] == "- The YAML names an image" and e["difficult"] == "- A port is open" and "No port" in e["mistakes"] and e["next_steps"] == "- Add the port."
    assert responses.call_count == calls
    a = activity(c)
    assert (a["quizzes"], a["tasks_done"], a["weeks"][-1]["quizzes"], a["weeks"][-1]["tasks"]) == (2, 1, 2, 1)


def test_automatic_entries_can_be_switched_off(topic):  # noqa: F811
    c, _, _, tid = topic
    assert c.get("/api/settings").json()["auto_journal"] is True
    assert c.put("/api/settings", json={"auto_journal": False}).json()["auto_journal"] is False
    finish(c, tid)
    assert entries(c) == [] and activity(c)["topics_completed"] == 1


def test_a_journal_problem_never_breaks_learning(topic, monkeypatch):  # noqa: F811
    c, _, _, tid = topic
    import app.services.learning_journal as lj

    monkeypatch.setattr(lj, "bullets", lambda *a, **k: 1 / 0)
    finish(c, tid)
    assert c.get(f"{API}/collections/1/plan").json()["completed"] == 1 and entries(c) == []


# ---- reflection -----------------------------------------------------------------

def test_reflection_asks_about_today_and_calls_ai_once(topic):  # noqa: F811
    c, cid, responses, tid = topic
    calls = responses.call_count
    empty = c.get(f"{API}/journal/reflection").json()
    assert empty["facts"] == [] and empty["ai_available"] and "most important thing" in empty["questions"][0]["question"]
    take_quiz(c, tid, correct=False)
    finish(c, tid)
    r = c.get(f"{API}/journal/reflection").json()
    assert "Completed the topic “Pods”" in r["facts"] and "Answered 5 questions about “Pods”, average 0%" in r["facts"]
    assert "“Pods”" in r["questions"][0]["question"] and len(r["questions"]) == 4 and responses.call_count == calls
    answer = {"answers": [{"key": "learned", "text": "Pod hold container. password = 'hunter2hunter2'"}, {"key": "next", "text": ""}], "understanding": 3}
    e = c.post(f"{API}/journal/reflection", json=answer).json()
    assert (e["title"], e["takeaways"], e["origin"], e["understanding"], e["course"]) == ("My day with pods", "- Pods hold containers.", "ai", 3, "Kubernetes book")
    body = sent(responses)
    prompt = body["input"][1]["content"]
    assert body["model"] == "gpt-6-luna" and "Pod text." not in prompt and "hunter2" not in prompt and "Pod hold container" in prompt and len(prompt) < 900
    assert c.post(f"{API}/journal/reflection", json=answer).json()["id"] == e["id"] and responses.call_count == calls + 1
    rows = c.get(f"{API}/usage").json()["rows"]
    assert next(x for x in rows if x["operation"] == "reflection")["calls"] == 1


def test_reflection_without_ai_or_consent(topic):  # noqa: F811
    c, cid, responses, tid = topic
    finish(c, tid)
    calls = responses.call_count
    e = c.post(f"{API}/journal/reflection", json={"answers": [{"key": "difficult", "text": "Probes"}], "use_ai": False}).json()
    assert e["difficult"] == "Probes" and e["covered"] == "- Completed the topic “Pods”" and e["origin"] == "manual" and responses.call_count == calls
    assert c.post(f"{API}/journal/reflection", json={"answers": [{"key": "learned", "text": " "}]}).status_code == 409
    c.put(f"{API}/collections/{cid}", json={"consent": False})
    c.post(f"{API}/journal/reflection", json={"answers": [{"key": "learned", "text": "A lot"}]})
    assert "Pods" not in sent(responses)["input"][1]["content"]  # nothing from material the provider may not see
    c.delete("/api/providers/openai/key")
    assert c.get(f"{API}/journal/reflection").json()["ai_available"] is False


# ---- time and activity ------------------------------------------------------------

def test_study_time_is_added_up_per_day_and_topic(topic):  # noqa: F811
    c, cid, responses, tid = topic
    calls = responses.call_count
    for body in ({"seconds": 60, "topic_id": tid}, {"seconds": 45, "topic_id": tid}, {"seconds": 30, "collection_id": cid}, {"seconds": 15}):
        assert c.post(f"{API}/activity/time", json=body, headers=INDIA).status_code == 204
    a = activity(c, headers=INDIA)
    assert a["minutes_today"] == a["minutes_this_week"] == a["minutes_last_30_days"] == 2.5 and a["measured_since"] == a["today"]
    assert a["current_streak"] == 1 and len(a["weeks"]) == 8 and a["weeks"][0]["minutes"] == 0
    for bad in ({"seconds": 0}, {"seconds": 500}):
        assert c.post(f"{API}/activity/time", json=bad).status_code == 422
    assert c.post(f"{API}/activity/time", json={"seconds": 5, "topic_id": 999}).status_code == 404
    assert responses.call_count == calls


def test_nothing_is_invented_for_a_new_account(client):
    a = activity(client)
    assert a["measured_since"] is None and a["minutes_last_30_days"] == a["current_streak"] == a["longest_streak"] == a["topics_completed"] == 0
    s = client.get(f"{API}/journal/summary").json()
    assert s["entries"] == 0 and s["average_understanding"] is None


def test_activity_matches_a_hand_calculated_case(topic):  # noqa: F811
    c, _, _, tid = topic
    today = datetime.now(timezone.utc).date()
    for days, seconds in ((0, 600), (1, 59), (2, 120), (3, 60), (4, 90), (40, 3600)):
        c.post(f"{API}/activity/time", json={"seconds": 1, "topic_id": tid})
        day = today - timedelta(days=days)
        execute(c, update(LearningActivity).where(LearningActivity.event_key == f"study:{today}:1:{tid}").values(day=day, seconds=seconds, event_key=f"study:{day}:x"))
    a = activity(c)
    # 59 seconds don't make an active day, but the time still counts. Lessons and quiz answers are none here.
    assert (a["current_streak"], a["longest_streak"], a["active_days_last_30"]) == (1, 3, 4)
    assert a["minutes_today"] == 10 and a["minutes_last_30_days"] == round(929 / 60, 1) and a["measured_since"] == str(today - timedelta(days=40))
    quiz = start(c, tid)
    reply(c, quiz, quiz["questions"][0])
    execute(c, update(LearningAttempt).values(created_at=datetime.now(timezone.utc) - timedelta(days=1)))
    assert activity(c)["current_streak"] == 5


def test_days_are_the_learners_days():
    late = datetime(2026, 12, 28, 20, 0, tzinfo=timezone.utc)
    assert local_day(late, -330) == date(2026, 12, 29) and local_day(late, 300) == date(2026, 12, 28)


def test_attempts_after_midnight_count_for_the_local_day(topic):  # noqa: F811
    c, _, _, tid = topic
    quiz = start(c, tid)
    reply(c, quiz, quiz["questions"][0])
    moment = datetime.now(timezone.utc)
    execute(c, update(LearningAttempt).values(created_at=moment))
    a = activity(c, headers=INDIA)
    assert a["today"] == str(local_day(moment, -330)) and a["current_streak"] == 1


def test_migration_keeps_settings_and_turns_the_journal_on(tmp_path):
    path = tmp_path / "m.db"
    url = f"sqlite+aiosqlite:///{path.as_posix()}"
    command.upgrade(alembic_config(url), "0012")
    con = sqlite3.connect(path)
    con.execute("insert into users (id, display_name, english_level, is_active) values (1, 'A', 'intermediate', 1)")
    columns = [r for r in con.execute("pragma table_info(user_settings)")]
    needed = {r[1]: 1 if "INT" in r[2] or "BOOL" in r[2] else "x" for r in columns if r[3] and r[4] is None}
    con.execute(f"insert into user_settings ({', '.join(needed)}) values ({', '.join('?' * len(needed))})", list(needed.values()))
    con.commit()
    before = con.execute("select * from user_settings").fetchall()
    con.close()
    upgrade_to_head(url)
    con = sqlite3.connect(path)
    assert con.execute("select auto_journal from user_settings").fetchall() == [(1,)]
    con.close()
    command.downgrade(alembic_config(url), "0012")
    con = sqlite3.connect(path)
    assert con.execute("select * from user_settings").fetchall() == before
    assert con.execute("select count(*) from sqlite_master where name in ('learning_activities', 'learning_journal_entries')").fetchone() == (0,)
    con.close()
