"""Levels, analytics, goals and the AI summary. The expected numbers are calculated by hand in the comments."""

import json
import sqlite3
from collections import Counter
from datetime import date, datetime, time, timedelta, timezone

import pytest
from alembic import command
from sqlalchemy import insert, select, update

from app.db.migrate import alembic_config, upgrade_to_head
from app.learning.mastery import Result, before_last_day, is_trend, task_score, understanding
from app.models import (
    LearningActivity,
    LearningAttempt,
    LearningGoal,
    LearningLesson,
    LearningMasteryHistory,
    LearningQuestion,
    LearningTask,
    LearningTeachback,
    LearningTopic,
    LearningTopicSection,
    LearningUsage,
)
from app.schemas.learning_analytics import GoalPeriodOut
from app.services.learning_goals import finished_periods, suggest
from app.services.learning_progress import Days
from tests.learning_helpers import COURSE_ANSWERS, sent
from tests.test_auth import run_db
from tests.test_learning_course import answers, book, lesson, make_plan, pick  # noqa: F401
from tests.test_learning_practice import execute, reply, right, start, topic  # noqa: F401
from tests.test_learning_voice import begin, check, voice  # noqa: F401

API = "/api/learning"
TODAY = datetime.now(timezone.utc).date()
D1, D2, D3 = date(2026, 1, 1), date(2026, 1, 5), date(2026, 1, 9)
SUMMARY = {"overview": "You practise often.", "going_well": ["Pods: 76%"], "needs_attention": [], "next_steps": ["Study Nodes."]}


def ago(days: int) -> date:
    return TODAY - timedelta(days=days)


def at(days: int, minute=0) -> datetime:
    return datetime.combine(ago(days), time(0, minute), timezone.utc)


def analytics(c, **params):
    r = c.get(f"{API}/analytics", params=params)
    assert r.status_code == 200, r.text
    return r.json()


def report(c, **params):
    r = c.get(f"{API}/usage/report", params=params)
    assert r.status_code == 200, r.text
    return r.json()


# ---- levels ---------------------------------------------------------------------

def quiz(item, day=D1, score=100, own=False):
    return Result("quiz", item, day, score, own)


def told(item, day=D1, score=100, after=False):
    return Result("explanation", item, day, score, True, after)


def test_levels_need_enough_evidence():
    def level(*results, studied=True):
        u = understanding(studied, results)
        return u.level, u.average

    assert level(studied=False) == ("not_started", None) and level() == ("learning", None)
    # One result alone, good or bad, is no verdict.
    assert level(quiz(1, score=0)) == ("learning", 0) and level(told(1)) == ("learning", 100) and level(quiz(1), quiz(2)) == ("learning", 100)
    assert level(quiz(1, score=0), quiz(2, score=50), quiz(3)) == ("needs_practice", 50)
    assert level(told(1, score=40), told(2, D2, 50)) == ("needs_practice", 50)  # the last explanation counts
    assert level(quiz(1), told(1, score=59)) == ("developing", 80)
    ten = [quiz(i) for i in range(10)]
    assert level(*ten) == ("developing", 100)  # only one kind
    assert level(*ten[:4], told(1)) == ("proficient", 100)  # own words on one day
    assert level(*ten[:4], quiz(20, D2, 100, own=True), told(1)) == ("strong", 100)
    assert level(*ten[:4], quiz(20, D2, 40, own=True), told(1)) == ("proficient", 90)  # a wrong answer in own words shows nothing
    assert level(*ten[:3], told(1, score=20), told(2, D2, 79)) == ("developing", 95)  # only four results
    assert level(quiz(1, score=0), quiz(1, score=100)) == ("learning", 0)  # the answer was just shown
    assert level(quiz(1, score=0), quiz(1, D2, 100)) == ("learning", 100)
    assert level(told(1, score=50), told(2, score=100, after=True)) == ("learning", 50)  # repeated right after reading the answer
    assert level(told(1, score=50), told(2, D2, after=True)) == ("developing", 100)


def test_small_rules():
    assert task_score([{"result": "yes"}, {"result": "partly"}, {"result": "no"}]) == 50 and task_score([]) is None
    assert [r.item for r in before_last_day([quiz(1), quiz(2, D2), quiz(3, D2)])] == [1] and before_last_day([]) == []
    assert is_trend([D1, D1, D2, D2, D3]) and not is_trend([D1, D2, D3, D3]) and not is_trend([D1] * 9 + [D2])


# ---- the hand-calculated case -------------------------------------------------------

@pytest.fixture
def case(book):  # noqa: F811
    """Pods with quizzes and explanations, Services in progress, and Nodes that Services builds on. (client, collection, ids, responses)"""
    c, cid, responses, _ = book

    async def fill(db):
        own = dict(user_id=1, collection_id=cid)
        pods = LearningTopic(**own, title="Pods", position=0, status="in_progress", last_studied_at=at(1))
        nodes = LearningTopic(**own, title="Nodes", position=1)
        db.add_all([pods, nodes])
        await db.flush()
        services = LearningTopic(**own, title="Services", position=2, status="in_progress", last_studied_at=at(9), prerequisites_json=json.dumps([nodes.id]))
        db.add(services)
        questions = [
            LearningQuestion(**own, topic_id=pods.id, topic_title="Pods", scope_key="k", kind=kind, question=f"Question {n}", content_json="{}", source_hash="h")
            for n, kind in enumerate(("choice", "choice", "explain", "choice"), 1)
        ]
        db.add_all(questions)
        await db.flush()
        rounds = [
            (10, "r1", {1: 0, 2: 0, 3: 50}), (7, "r2", {1: 0, 2: 100}), (5, "r3", {1: 0, 2: 100, 3: 100}), (5, "r3b", {1: 100}), (3, "r4", {3: 100, 4: 100}),
            (1, "r5", {1: 0, 2: 100, 3: 92}),
        ]
        for n, (days, name, scores) in enumerate(rounds):
            for q, score in scores.items():
                db.add(LearningAttempt(user_id=1, question_id=questions[q - 1].id, round=name, answer="0", score=score, created_at=at(days, n)))
                await db.flush()
        for n, (days, score) in enumerate(((4, 60), (2, 88)), 1):
            points = [{"text": "Pods run containers.", "result": "explained"}, {"text": "The kubelet starts pods.", "result": "missing"}]
            db.add(
                LearningTeachback(
                    **own, topic_id=pods.id, topic_title="Pods", scope_key="k", number=n, transcript="t", transcript_hash=str(n), overall=score,
                    scores_json=json.dumps({"completeness": 50}), result_json=json.dumps({"points": points, "misconceptions": []}), reference_hash="r", model="m", prompt_version="v", created_at=at(days),
                )
            )
            db.add(LearningActivity(**own, kind="teachback", day=ago(days), topic_id=pods.id, event_key=f"teachback:{n}"))
        for days, seconds in ((10, 600), (5, 30), (1, 1200)):
            db.add(LearningActivity(**own, kind="study", day=ago(days), seconds=seconds, topic_id=pods.id, event_key=f"study:{days}"))
        for days, level in ((10, "learning"), (7, "needs_practice"), (2, "developing")):
            db.add(LearningMasteryHistory(**own, topic_id=pods.id, day=ago(days), level=level, results=3))
            await db.flush()
        return {"pods": pods.id, "nodes": nodes.id, "services": services.id}

    return c, cid, run_db(c, fill), responses


def test_every_number_matches_the_calculation(case):
    c, cid, ids, responses = case
    calls = responses.call_count
    a = analytics(c)
    assert (a["start"], a["end"], a["first_day"], a["measured_since"]) == (str(ago(10)), str(TODAY), str(ago(10)), str(ago(10)))
    # 600 + 30 + 1200 s; 30 s are no session; quizzes on 5 days, explanations on 2 more; time was measured on 3 of them
    assert a["totals"] == {
        "minutes": 30.5, "sessions": 2, "active_days": 7, "unmeasured_days": 4, "topics": 0, "quizzes": 6, "tasks": 0, "explanations": 2, "revisions": 0,
    }
    for periods in (a["weeks"], a["months"]):
        assert round(sum(p["minutes"] for p in periods), 1) == 30.5 and sum(p["quizzes"] for p in periods) == 6 and sum(p["active_days"] for p in periods) == 7
    assert all(date.fromisoformat(w["start"]).weekday() == 0 for w in a["weeks"]) and all(m["start"].endswith("-01") for m in a["months"])
    # Per quiz, without the question repeated on the same day: 50/3, 100/2, 200/3, 200/2, 192/3
    assert [p["score"] for p in a["quiz_trend"]["points"]] == [17, 50, 67, 100, 64] and a["quiz_trend"]["enough"]
    assert a["explanation_trend"] == {"results": 2, "days": 2, "enough": False, "points": []}
    assert a["changes"] == [{"topic_id": ids["pods"], "collection_id": cid, "topic": "Pods", "kind": "quiz", "count": 5, "first": 17, "last": 64}]
    assert [(x["day"], x["before"], x["after"]) for x in a["level_changes"]] == [(str(ago(2)), "needs_practice", "developing"), (str(ago(7)), "learning", "needs_practice")]
    # Questions 2 and 3 were wrong first and right later; question 1 was wrong on four days.
    assert (a["gaps_closed"], a["gaps_open"]) == (2, 1)
    assert [(m["text"], m["times"], m["kind"]) for m in a["repeated_mistakes"]] == [("Question 1", 4, "quiz"), ("The kubelet starts pods.", 2, "explanation")]
    pods = next(t for t in a["topics"] if t["title"] == "Pods")
    # Last results 0, 100, 92, 100 and the explanation 88: 380/5. One day earlier: 0, 100, 100, 100, 88.
    assert (pods["level"], pods["score"], pods["results"], pods["previous_score"], pods["quiz_average"]) == ("developing", 76, 5, 78, 73)
    assert (pods["minutes"], pods["sessions"], pods["quizzes"], pods["explanations"], pods["latest_explanation"], pods["previous_explanation"]) == (30.5, 2, 6, 2, 88, 60)
    assert (pods["last_studied"], pods["last_revised"], pods["own_rating"]) == (str(ago(1)), None, None)
    assert a["levels"] == {"not_started": 1, "learning": 1, "needs_practice": 0, "developing": 1, "proficient": 0, "strong": 0}
    assert responses.call_count == calls


def test_dates_and_course_filter(case):
    c, cid, _, _ = case
    a = analytics(c, start=str(ago(6)), end=str(ago(2)), collection_id=cid)
    assert (a["totals"]["minutes"], a["totals"]["active_days"], a["totals"]["quizzes"], a["totals"]["sessions"]) == (0.5, 4, 3, 0)
    assert (a["quiz_trend"]["results"], a["quiz_trend"]["enough"], a["quiz_trend"]["points"], a["changes"]) == (2, False, [], [])
    assert a["gaps_closed"] == 1 and len(a["level_changes"]) == 1 and a["topics"][0]["quizzes"] == 6  # the topic list shows the situation now
    other = c.post(f"{API}/collections", json={"title": "Other"}).json()["id"]
    b = analytics(c, collection_id=other)
    assert (b["first_day"], b["weeks"], b["topics"], b["totals"]["active_days"]) == (None, [], [], 0)
    assert analytics(c, start="1900-01-01", end="2999-01-01")["end"] == str(TODAY) and len(analytics(c, start="1900-01-01")["weeks"]) <= 3
    assert c.get(f"{API}/analytics", params={"collection_id": 999}).status_code == 404


def test_gaps_and_recommendations_have_a_reason(case):
    c, cid, ids, _ = case
    a = analytics(c)
    services, pods = sorted(a["gaps"], key=lambda g: g["about"], reverse=True)
    assert (services["action"], services["topic_id"], services["about_id"]) == ("study", ids["nodes"], ids["services"]) and "haven’t studied yet" in services["reasons"][0]
    assert pods["action"] == "practise" and pods["reasons"] == ["1 question was answered wrongly on more than one day.", "Your last explanation covered 50% of the key points."]
    assert [(r["kind"], r["topic"]) for r in a["recommendations"]] == [("prerequisite", "Nodes"), ("practise", "Pods")]
    execute(c, update(LearningTopic).where(LearningTopic.id == ids["pods"]).values(status="completed", review_due_at=at(8)))
    execute(c, update(LearningAttempt).values(score=100))
    b = analytics(c)
    assert "The planned revision was 8 days ago." in next(g for g in b["gaps"] if g["about"] == "Pods")["reasons"]
    assert {r["kind"]: r["topic"] for r in b["recommendations"]} == {"prerequisite": "Nodes", "revise": "Pods"}  # Nodes is also the next topic; it is shown once
    assert next(r for r in b["recommendations"] if r["kind"] == "revise")["reason"] == "Its revision was planned 8 days ago."


def test_a_new_account_sees_no_invented_numbers(client):
    a = analytics(client)
    assert (a["first_day"], a["measured_since"], a["weeks"], a["months"], a["gaps"], a["recommendations"], a["changes"]) == (None, None, [], [], [], [], [])
    assert set(a["totals"].values()) == {0} and set(a["levels"].values()) == {0} and not a["quiz_trend"]["enough"]
    assert client.get(f"{API}/goals").json()["items"] == []
    s = client.get(f"{API}/analytics/summary").json()
    assert not s["available"] and s["overview"] is None


def test_all_pages_show_the_same_level(topic):  # noqa: F811
    c, cid, _, tid = topic
    c.put(f"{API}/topics/{tid}", json={"part": 1})
    q = start(c, tid)
    for x in q["questions"]:
        reply(c, q, x, **(right(x) if x["options"] else {}))
    p = c.get(f"{API}/topics/{tid}/practice").json()
    known = analytics(c)["topics"][0]
    # Choice, choice and true/false right, two open ones "I don't know": 300/5
    assert (p["understanding"], p["average"]) == (known["level"], known["score"]) == ("developing", 60) and c.get(f"{API}/revision").json()["understanding"] == {"developing": 1}


# ---- history --------------------------------------------------------------------------

def history(c):
    async def read(db):
        return list((await db.execute(select(LearningMasteryHistory.level).order_by(LearningMasteryHistory.id))).scalars())

    return run_db(c, read)


def test_history_has_a_line_only_when_the_level_changes(voice):  # noqa: F811
    c, cid, _, tid, _ = voice
    c.put(f"{API}/topics/{tid}", json={"part": 1})
    c.put(f"{API}/topics/{tid}", json={"step": 2})
    assert history(c) == ["learning"]
    q = start(c, tid)
    for x in q["questions"]:
        reply(c, q, x)
    assert history(c) == ["learning", "needs_practice"]
    assert check(c, begin(c, tid)["id"]).status_code == 200
    assert len(history(c)) == 2  # 67% once doesn't change it
    execute(c, update(LearningMasteryHistory).values(day=ago(1)))
    pods = next(t for t in make_plan(c, cid).json()["topics"] if t["title"] == "Pods")
    a = analytics(c, start=str(ago(3)))
    known = next(t for t in a["topics"] if t["topic_id"] == pods["id"])
    assert pods["id"] != tid and (known["explanations"], known["level"]) == (1, "needs_practice")  # nothing is lost with a new plan
    assert [x["topic_id"] for x in a["level_changes"]] == [pods["id"]]


def test_a_checked_task_counts_but_not_after_the_solution(topic):  # noqa: F811
    c, _, _, tid = topic
    task = c.post(f"{API}/topics/{tid}/tasks", json={}).json()["id"]
    work = {"submission": "image: nginx", "deep": False}
    assert c.post(f"{API}/tasks/{task}/review", json=work).status_code == 200
    known = analytics(c)["topics"][0]
    assert (known["level"], known["score"], known["tasks_reviewed"]) == ("learning", 50, 1)  # yes and no
    c.post(f"{API}/tasks/{task}/solution")
    execute(c, update(LearningTask).values(submission=None))
    assert c.post(f"{API}/tasks/{task}/review", json=work).status_code == 200
    assert analytics(c)["topics"][0]["results"] == 1


# ---- AI summary ---------------------------------------------------------------------------

def test_summary_is_one_small_call_and_only_with_new_results(case, monkeypatch):
    c, cid, _, responses = case
    monkeypatch.setitem(COURSE_ANSWERS, "progress_summary", SUMMARY)
    answers(responses)
    before = c.get(f"{API}/analytics/summary").json()
    assert (before["available"], before["results"], before["new_results"], before["overview"]) == (True, 16, 16, None)
    calls = responses.call_count
    s = c.post(f"{API}/analytics/summary").json()
    assert (s["overview"], s["going_well"], s["based_on_results"], s["available"], s["new_results"]) == ("You practise often.", ["Pods: 76%"], 16, False, 0) and s["created_at"]
    assert c.post(f"{API}/analytics/summary").json()["error"]["code"] == "nothing_new"
    assert c.get(f"{API}/analytics/summary").json()["overview"] and responses.call_count == calls + 1
    body = sent(responses)
    prompt = body["input"][1]["content"]
    assert body["model"] == "gpt-6-luna" and "Pods: level developing; score 76% from 5 results, before 78%" in prompt
    assert "Question 1" not in prompt and "kubelet" not in prompt and len(prompt) + len(body["input"][0]["content"]) < 6000
    assert next(r for r in report(c)["rows"] if r["operation"] == "progress")["calls"] == 1
    assert c.delete(f"{API}/analytics/summary").status_code == 204 and c.get(f"{API}/analytics/summary").json()["overview"] is None


def test_summary_sends_nothing_from_courses_without_consent(case, monkeypatch):
    c, cid, _, responses = case
    monkeypatch.setitem(COURSE_ANSWERS, "progress_summary", SUMMARY)
    answers(responses)
    c.put(f"{API}/collections/{cid}", json={"consent": False})
    calls = responses.call_count
    s = c.get(f"{API}/analytics/summary").json()
    assert s["results"] == 0 and not s["available"] and c.post(f"{API}/analytics/summary").status_code == 409 and responses.call_count == calls


# ---- AI use --------------------------------------------------------------------------------

def test_usage_report_counts_calls_and_reused_work(case):
    c, cid, ids, responses = case
    section = c.get(f"{API}/collections/{cid}/outline").json()["documents"][0]["sections"][0]["id"]
    execute(c, insert(LearningTopicSection).values(topic_id=ids["pods"], section_id=section, position=0))
    assert lesson(c, ids["pods"]).status_code < 300
    empty = report(c, start=str(ago(400)), end=str(ago(300)))
    assert (empty["calls"], empty["days"], empty["study_sessions"], empty["tokens_per_session"], empty["lesson_tokens_saved"]) == (0, [], 0, None, None)

    async def history(db):
        # The book was added and the lesson written 8 days ago; one failed call and one recording 5 days ago
        await db.execute(update(LearningUsage).values(created_at=at(8)))
        await db.execute(update(LearningLesson).values(created_at=at(8)))
        for q, days in ((1, 10), (2, 10), (3, 10), (4, 3)):  # question 4 is new in round 4
            await db.execute(update(LearningQuestion).where(LearningQuestion.question == f"Question {q}").values(created_at=at(days)))
        db.add(LearningUsage(user_id=1, collection_id=cid, operation="grading", provider="openai", model="m", input_tokens=300, output_tokens=100, cached_input_tokens=50, succeeded=False, created_at=at(5)))
        db.add(LearningUsage(user_id=1, collection_id=cid, operation="transcription", provider="openai", model="s", audio_seconds=90, estimated_cost_usd=0.007, created_at=at(5)))

    run_db(c, history)
    # Studied 10 and 1 day ago for a minute or more: only the second time the lesson was already saved
    r = report(c)
    written = next(x for x in r["rows"] if x["operation"] == "lesson")
    assert (r["lessons_written"], r["lessons_reused"], r["lesson_tokens_saved"]) == (1, 1, written["input_tokens"] + written["output_tokens"])
    assert [(d["day"], d["calls"], d["failed_calls"], d["audio_seconds"]) for d in r["days"]] == [(str(ago(8)), r["calls"] - 2, 0, None), (str(ago(5)), 2, 1, 90)]
    # The report starts with the first call, 8 days ago, so one study session is inside
    assert (r["start"], r["study_sessions"], r["tokens_per_session"], r["cached_input_tokens"]) == (str(ago(8)), 1, r["total_tokens"], 50)
    # Rounds 7, 5, 5, 3 and 1 day ago; the one 3 days ago has a question written that day
    assert (r["quizzes"], r["quizzes_reused"]) == (5, 4)
    assert sum(d["input_tokens"] + d["output_tokens"] for d in r["days"]) == r["total_tokens"]
    assert report(c, collection_id=cid)["lessons_reused"] == 1


# ---- goals ---------------------------------------------------------------------------------

def goal(c, **data):
    r = c.post(f"{API}/goals", json={"title": "My goal", **data})
    assert r.status_code == 201, r.text
    return r.json()


def test_daily_target_counts_from_its_first_day(case):
    c, cid, ids, _ = case
    g = goal(c, period="day", metric="minutes", target=15)
    assert (g["value"], g["remaining"], g["history"], g["periods_finished"]) == (0, 15, [], 0) and g["message"] == "Your target for today is 15 minutes."
    execute(c, update(LearningGoal).values(start_day=ago(10)))
    [g] = c.get(f"{API}/goals").json()["items"]
    # Ten finished days with 10, 0.5 and 20 minutes on three of them
    assert (g["periods_finished"], g["periods_reached"]) == (10, 1) and [p["value"] for p in g["history"]] == [10, 0, 0, 0, 0, 0.5, 0, 0, 0, 20]
    # The last seven days: 0.5 and 20 on active days, about 10
    assert g["suggested_target"] == 10 and "may fit better" in g["message"] and "missed" not in g["message"]
    c.post(f"{API}/activity/time", json={"seconds": 120, "topic_id": ids["pods"]})
    assert c.get(f"{API}/goals").json()["items"][0]["message"].startswith("13 minutes to go today.")
    changed = c.put(f"{API}/goals/{g['id']}", json={"title": "Less", "period": "day", "metric": "minutes", "target": 2}).json()
    assert (changed["start_day"], changed["remaining"], changed["periods_finished"]) == (str(TODAY), 0, 0) and changed["message"] == "You reached your target for today."


def test_topics_until_a_date(case):
    c, cid, ids, _ = case
    g = goal(c, collection_id=cid, topic_scope="chosen", topic_ids=[ids["pods"], ids["services"]], target_date=str(TODAY + timedelta(days=13)), activity="explain")
    assert (g["topics_total"], g["topics_completed"], g["days_left"], g["topics_per_week"]) == (2, 0, 13, 1)
    assert g["next_step"] == {"action": "explain", "collection_id": cid, "topic_id": ids["pods"], "topic": "Pods"}
    assert g["message"] == "2 topics and 13 days left. About 1 per week gets you there."
    c.put(f"{API}/topics/{ids['pods']}", json={"status": "completed"})
    c.delete(f"{API}/topics/{ids['services']}")
    [g] = c.get(f"{API}/goals").json()["items"]
    assert (g["topics_total"], g["topics_completed"], g["topics_missing"]) == (1, 1, 1) and "All topics" in g["message"]
    done = c.put(f"{API}/goals/{g['id']}/status", json={"status": "finished"}).json()
    assert (done["status"], done["finished_day"], done["next_step"]) == ("finished", str(TODAY), None)
    whole = goal(c, collection_id=cid, topic_scope="all", target_date=str(ago(1)))
    assert (whole["topics_total"], whole["topics_completed"]) == (2, 1) and "Choose a new date" in whole["message"]
    assert c.delete(f"{API}/goals/{whole['id']}").status_code == 204 and len(c.get(f"{API}/goals").json()["items"]) == 1


def test_goals_that_make_no_sense_are_refused(case):
    c, cid, ids, _ = case
    for bad in (
        {}, {"period": "day"}, {"period": "day", "metric": "minutes", "target": 961}, {"period": "week", "metric": "topics", "target": 101}, {"topic_scope": "all"},
        {"collection_id": cid, "topic_scope": "chosen"}, {"title": "  ", "period": "day", "metric": "topics", "target": 1},
    ):
        assert c.post(f"{API}/goals", json={"title": "x", **bad}).status_code == 422, bad
    assert c.post(f"{API}/goals", json={"title": "x", "collection_id": cid, "topic_scope": "chosen", "topic_ids": [999]}).status_code == 404


def test_chosen_topics_stay_in_the_goal_after_a_new_plan(topic):  # noqa: F811
    c, cid, _, tid = topic
    goal(c, collection_id=cid, topic_scope="chosen", topic_ids=[tid])
    pods = next(t for t in make_plan(c, cid).json()["topics"] if t["title"] == "Pods")
    [g] = c.get(f"{API}/goals").json()["items"]
    assert g["topic_ids"] == [pods["id"]] != [tid] and g["topics_missing"] == 0
    c.delete(f"{API}/collections/{cid}")
    [g] = c.get(f"{API}/goals").json()["items"]
    assert (g["collection_id"], g["topics_total"]) == (None, 0) and "no longer in your plan" in g["message"]


def test_weeks_of_a_goal():
    monday = date(2026, 12, 7)
    days = Days(topics=Counter({monday + timedelta(days=2): 1, monday + timedelta(days=8): 3}))
    # Started on a Wednesday: the short first week isn't held against the learner.
    out = finished_periods(days, "topics", 2, "week", monday + timedelta(days=2), monday + timedelta(days=22))
    assert [(p.start.day, p.value, p.reached) for p in out] == [(14, 3, True), (21, 0, False)]
    assert [p.start.day for p in finished_periods(days, "topics", 1, "week", monday + timedelta(days=2), monday + timedelta(days=8))] == [7]


def test_a_smaller_target_is_only_suggested_for_a_reason():
    def periods(*values, target=30):
        return [GoalPeriodOut(start=D1, value=v, reached=v >= target) for v in values]

    assert suggest(30, periods(10, 12)) is None  # too early
    assert suggest(30, periods(10, 12, 11)) == 15 and suggest(30, periods(30, 30, 5)) is None and suggest(30, periods(0, 0, 0)) is None
    assert suggest(30, periods(29, 28, 27)) is None and suggest(1, periods(0, 0, 0, target=1)) is None and suggest(5, periods(1, 2, 1, target=5)) == 1


def test_migration_keeps_everything(tmp_path):
    path = tmp_path / "m.db"
    url = f"sqlite+aiosqlite:///{path.as_posix()}"
    command.upgrade(alembic_config(url), "0014")
    con = sqlite3.connect(path)
    schema = {r[0] for r in con.execute("select sql from sqlite_master where sql is not null and name != 'user_settings'")}
    con.close()
    upgrade_to_head(url)
    assert len(list((tmp_path / "backups").glob("m-before-0015-*.db"))) == 1
    con = sqlite3.connect(path)
    assert schema <= {r[0] for r in con.execute("select sql from sqlite_master where sql is not null")}  # the search index too
    con.close()
    command.downgrade(alembic_config(url), "0014")
    con = sqlite3.connect(path)
    assert schema == {r[0] for r in con.execute("select sql from sqlite_master where sql is not null and name != 'user_settings'")}
    con.close()
