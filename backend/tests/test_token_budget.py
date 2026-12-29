"""The token benchmark: what the Studio sends for each kind of work, against a simple design that does the same without reuse.

Sizes are estimates (characters / 4), because no real provider is called. Print the table with:
    python -m pytest tests/test_token_budget.py -s -q
"""

import json
import time

import pytest

from app.learning.teachback import TEACHBACK_SYSTEM, teachback_schema
from tests.learning_helpers import COURSE_ANSWERS, LESSON, TEACHBACK, ask, mock_ai, new_collection, open_session, outline, sent, upload
from tests.test_learning_journal import ENTRY

API = "/api/learning"
FACT = "The kubelet on each node starts the containers of a pod and watches them, so a stopped container is started again. "
# Eight chapters of about 5,000 tokens, each about something else
WORDS = ("pods", "services", "ingress", "volumes", "secrets", "deployments", "probes", "quotas")
CHAPTER = {w: f"# About {w}\n\n" + "\n\n".join(f"## {w} part {i}\n\n" + (f"Rule {i} about {w}. " + FACT) * 11 for i in range(1, 14)) for w in WORDS}
# As long as a normal lesson: about 1,400 tokens
LONG_LESSON = LESSON | {
    "introduction": FACT * 5 + "[S1]", "how_it_works": FACT * 20 + "[S2]", "example": FACT * 12, "mistakes": [f"Mistake {i}: {FACT}" for i in range(4)],
    "takeaways": [f"Idea {i}: the kubelet starts the containers of a pod and watches them. [S1]" for i in range(6)],
}
SAID = ("A pod is the smallest unit in Kubernetes and the kubelet starts its containers. " * 30)[:2000]  # about 2.5 minutes of speech
SUMMARY = {"overview": "Good work.", "going_well": [], "needs_attention": [], "next_steps": []}


def size(body: dict) -> int:
    return (sum(len(i["content"]) for i in body["input"]) + len(json.dumps(body["text"]["format"]["schema"]))) // 4


@pytest.fixture
def studio(configured_client, openai_mock, monkeypatch):
    monkeypatch.setitem(COURSE_ANSWERS, "lesson", LONG_LESSON)
    monkeypatch.setitem(COURSE_ANSWERS, "journal_entry", ENTRY)
    monkeypatch.setitem(COURSE_ANSWERS, "progress_summary", SUMMARY)
    monkeypatch.setitem(COURSE_ANSWERS, "teachback", TEACHBACK | {"points": [{"n": i, "point": "Starts containers", "passage": 1, "result": "explained", "note": ""} for i in range(1, 7)]})
    _, route = mock_ai(openai_mock)
    c = configured_client
    cid = new_collection(c, "Kubernetes")
    upload(c, cid, "book.md", "\n\n".join(CHAPTER.values()).encode())
    chapters = [s["id"] for s in outline(c, cid)[0]["sections"] if s["title"].startswith("About")]
    topics = [c.post(f"{API}/collections/{cid}/topics", json={"section_id": i}).json()["id"] for i in chapters]
    return c, cid, route, topics


def test_token_benchmark(studio):
    c, cid, route, (first, second, *_) = studio
    book = sum(map(len, CHAPTER.values())) // 4
    chapter = len(CHAPTER["pods"]) // 4
    rows = []

    def measure(name: str, simple: int, work, limit: int, calls: int = 1) -> None:
        before, started = route.call_count, time.perf_counter()
        for r in [work()]:
            assert r is None or r.status_code < 300, r.text
        ms = round((time.perf_counter() - started) * 1000)
        made = [json.loads(x.request.content) for x in route.calls][before:]
        tokens = sum(map(size, made))
        rows.append((name, simple, tokens, len(made), ms))
        assert len(made) == calls and tokens <= limit, (name, len(made), tokens)

    post = lambda url, **data: lambda: c.post(f"{API}/{url}", json=data)  # noqa: E731
    # The same work without a saved lesson reads the whole chapter. That was also the way before Phase 4.
    post(f"topics/{second}/practice")()
    practice = size(sent(route))
    post(f"topics/{second}/tasks", size="exercise")()
    task = size(sent(route))

    measure("Topic explanation, first time", book, post(f"topics/{first}/lessons"), 6500)
    lesson = rows[-1][2]
    measure("Topic explanation, opened again", lesson, lambda: c.get(f"{API}/topics/{first}/lessons"), 0, calls=0)
    measure("Quiz questions and flashcards", practice, post(f"topics/{first}/practice"), 3000)
    measure("Hands-on exercise", task, post(f"topics/{first}/tasks", size="exercise"), 2600)
    quiz = c.post(f"{API}/topics/{first}/quiz").json()
    question = next(q for q in quiz["questions"] if not q["options"])
    measure("Checking an open answer", chapter, post(f"questions/{question['id']}/answer", round=quiz["round"], text="They share one address."), 500)

    evaluation = (len(TEACHBACK_SYSTEM) + len(json.dumps(teachback_schema(False))) + len(SAID)) // 4 + chapter
    talk = lambda topic: c.post(f"{API}/voice/sessions", json={"topic_id": topic, "mode": "explain", "fresh": True}).json()["id"]  # noqa: E731
    session = talk(first)
    measure("Explanation checked, with a saved lesson", evaluation, post(f"voice/sessions/{session}/check", transcript=SAID), 2500)
    measure("The same explanation sent again", evaluation, post(f"voice/sessions/{session}/check", transcript=SAID), 0, calls=0)
    # Above the target of 2,500: the material has to be read once to find the key points.
    measure("Explanation checked, without a lesson", evaluation, post(f"voice/sessions/{talk(second)}/check", transcript=SAID), 3300)

    chat = open_session(c, cid)["id"]
    measure("Question about the material", book, lambda: ask(c, chat, "What is rule 3 about volumes?") and None, 3500)
    entry = (len(json.dumps(LONG_LESSON)) + 2400) // 4
    measure("Journal entry for a finished topic", entry, lambda: c.put(f"{API}/topics/{first}", json={"status": "completed"}), 0, calls=0)
    assert c.get(f"{API}/journal").json()["total"] >= 1
    reflection = {"answers": [{"key": k, "text": FACT * 3} for k in ("learned", "difficult", "use", "next")]}
    measure("Help me reflect", entry, lambda: c.post(f"{API}/journal/reflection", json=reflection), 1500)
    a = c.get(f"{API}/analytics").text
    for page in ("analytics", "goals", "activity", "journal", "usage/report", "revision"):
        measure(f"Opening {page}", len(a) // 4 if page == "analytics" else 0, lambda page=page: c.get(f"{API}/{page}"), 0, calls=0)
    assert c.get(f"{API}/analytics/summary").json()["results"] < 5  # too little for a summary, so none is offered
    assert c.post(f"{API}/analytics/summary").status_code == 409

    print("\n\n| Work | Simple design | Built | Calls | Change | App time |\n| --- | --- | --- | --- | --- | --- |")
    for name, simple, tokens, calls, ms in rows:
        change = f"{round(100 * (tokens - simple) / simple)}%" if simple else ""
        print(f"| {name} | {simple:,} | {tokens:,} | {calls} | {change} | {ms} ms |")


def test_first_practice_builds_on_the_lesson_and_more_reads_the_material(studio):
    c, cid, route, (topic, *_) = studio
    c.post(f"{API}/topics/{topic}/lessons", json={})
    c.post(f"{API}/topics/{topic}/practice", json={})
    prompt = sent(route)["input"][1]["content"]
    assert "Mistake 3" in prompt and "[S2]" in prompt and "Rule 9 about pods" not in prompt
    # The numbers of the lesson still lead to the right sections
    assert c.post(f"{API}/topics/{topic}/quiz").json()["questions"]
    cards = c.get(f"{API}/topics/{topic}/cards").json()
    assert any(x["section_id"] for x in cards["items"])
    c.post(f"{API}/topics/{topic}/practice", json={"want": "questions"})
    assert "Rule 9 about pods" in sent(route)["input"][1]["content"] and "Questions that already exist" in sent(route)["input"][1]["content"]


def test_projects_code_and_short_lessons_use_the_material(studio, monkeypatch):
    c, cid, route, (topic, other, *_) = studio
    c.post(f"{API}/topics/{topic}/lessons", json={})
    c.post(f"{API}/topics/{topic}/tasks", json={"size": "project"})
    assert "Rule 9 about pods" in sent(route)["input"][1]["content"]
    monkeypatch.setitem(COURSE_ANSWERS, "lesson", LESSON)  # a very short one
    c.post(f"{API}/topics/{other}/lessons", json={})
    c.post(f"{API}/topics/{other}/practice", json={})
    assert "Rule 9 about services" in sent(route)["input"][1]["content"]
