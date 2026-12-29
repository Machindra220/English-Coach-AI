"""Learning Studio through the API: material, retrieval, answers, usage, persistence."""

import json

import httpx
import pytest
from fastapi.testclient import TestClient
from httpx import Response

from app.main import create_app
from tests.conftest import TEST_KEY, login, make_settings, mock_valid_key, signed_in
from tests.learning_helpers import (
    answer_body, ask, embeddings_response, idle, make_docx, make_pdf, make_pptx, mock_ai, new_collection, open_session, outline, sent, titles, upload,
)

FILLER = "Teams write runbooks so that anybody on call can follow the same steps during the night without guessing. " * 12
TOPICS = ["pods", "deployments", "ingress", "volumes", "secrets", "probes", "autoscaling", "namespaces", "taints", "operators", "quotas", "daemonsets"]
BOOK = "# Kubernetes Book\n\n" + "\n\n".join(f"## About {t}\n\nThe {t} chapter explains {t} in depth.\n\n{FILLER}\n\n{FILLER}" for t in TOPICS)


@pytest.fixture
def studio(configured_client, openai_mock):
    configured_client.emb, configured_client.responses = mock_ai(openai_mock)
    return configured_client


def test_upload_formats_build_an_outline_and_index(studio):
    cid = new_collection(studio)
    for name, data, title in [("book.md", BOOK.encode(), "About pods"), ("hand.docx", make_docx(), "Sidecars"), ("deck.pptx", make_pptx(), "Slide 1: Incident response"),
                              ("n.pdf", make_pdf([FILLER[:300]] * 2, [("One", 0, 1), ("Two", 1, 1)]), "Two"), ("notes.TXT", b"Plain words here", "Introduction")]:
        r = upload(studio, cid, name, data).json()
        assert (r["status"], r["embedding_status"], r["progress"], r["version"]) == ("ready", "ready", 100, 1), r
        assert title in titles(studio, cid)
    c = studio.get(f"/api/learning/collections/{cid}").json()
    assert len(c["sources"]) == 5 and c["section_count"] > 15 and c["consent"]["given"]
    doc = outline(studio, cid)[0]
    s = next(s for s in doc["sections"] if s["title"] == "About volumes")
    assert s["level"] == 2 and s["line_start"]
    assert "volumes chapter" in studio.get(f"/api/learning/sections/{s['id']}").json()["content"]


@pytest.mark.parametrize("name,data,status,code", [
    ("virus.exe", b"MZ123", 415, "unsupported_file"), ("old.doc", b"x", 415, "unsupported_file"), ("noext", b"x", 415, "unsupported_file"),
    ("fake.pdf", b"hello", 422, "invalid_file"), ("fake.docx", b"PK nope", 422, "invalid_file"), ("deck.docx", make_pptx(), 422, "invalid_file"),
    ("bin.txt", b"a\x00b", 422, "invalid_file"), ("empty.md", b"", 422, "empty_file"),
])
def test_invalid_uploads_are_refused_and_leave_nothing_behind(studio, name, data, status, code):
    cid = new_collection(studio)
    r = upload(studio, cid, name, data)
    assert (r.status_code, r.json()["error"]["code"]) == (status, code)
    assert studio.get(f"/api/learning/collections/{cid}").json()["sources"] == []
    folder = studio.app.state.settings.learning_dir
    assert not folder.exists() or not [p for p in folder.rglob("*") if p.is_file()]


def test_size_and_storage_limits(tmp_path, openai_mock):
    with signed_in(create_app(make_settings(tmp_path, learning_max_file_bytes=2000, learning_max_user_bytes=3000))) as c:
        cid = new_collection(c, consent=False)
        assert upload(c, cid, "a.txt", b"word " * 390).status_code == 200
        assert upload(c, cid, "b.txt", b"x" * 2500).json()["error"]["code"] == "file_too_large"
        assert upload(c, cid, "c.txt", b"other " * 300).json()["error"]["code"] == "storage_full"
        r = upload(c, cid, "d.txt", b"x" * 80_000)  # stopped by the request size check, before the app reads it
        assert r.status_code == 413 and r.json()["error"]["code"] == "payload_too_large"


def test_scanned_and_damaged_files_say_what_is_wrong(studio):
    cid = new_collection(studio)
    r = upload(studio, cid, "scan.pdf", make_pdf(["", ""])).json()
    assert r["status"] == "no_text" and "scanned" in r["error_message"]
    r = upload(studio, cid, "bad.pdf", b"%PDF-1.4 garbage").json()
    assert r["status"] == "failed" and "damaged" in r["error_message"]
    assert studio.emb.call_count == 0


def test_duplicate_remove_and_reprocess_never_embed_the_same_text_twice(studio):
    cid = new_collection(studio)
    first = upload(studio, cid, "book.md", BOOK.encode()).json()
    calls = studio.emb.call_count
    assert calls >= 1
    dup = upload(studio, cid, "copy.md", BOOK.encode())
    assert dup.status_code == 409 and "book.md" in dup.json()["error"]["message"]

    before = {s["title"]: s["id"] for s in outline(studio, cid)[0]["sections"]}
    studio.post(f"/api/learning/sources/{first['id']}/reprocess")
    idle(studio)
    again = studio.get(f"/api/learning/sources/{first['id']}").json()
    assert again["status"] == again["embedding_status"] == "ready" and again["version"] == 1
    assert {s["title"]: s["id"] for s in outline(studio, cid)[0]["sections"]} == before
    # The same file in another collection of the same user reuses the vectors too.
    upload(studio, new_collection(studio, "Second"), "book.md", BOOK.encode())
    assert studio.emb.call_count == calls

    stored = list(studio.app.state.settings.learning_dir.rglob("*.md"))
    assert len(stored) == 2 and all("book" not in p.name for p in stored)
    assert studio.delete(f"/api/learning/sources/{first['id']}").status_code == 204
    idle(studio)
    assert outline(studio, cid) == [] and len(list(studio.app.state.settings.learning_dir.rglob("*.md"))) == 1


def test_answer_uses_a_few_passages_and_links_sources(studio):
    cid = new_collection(studio)
    upload(studio, cid, "book.md", BOOK.encode())
    session = open_session(studio, cid)
    studio.responses.mock(return_value=Response(200, json=answer_body("Taints keep pods away. [S1] [S44]", "In general, think of a fence. [S1]", "partial")))
    r = ask(studio, session["id"], "How do taints work?")
    assert r.status_code == 200, r.text
    a = r.json()["answer"]
    assert a["content"].strip() == "Taints keep pods away. [S1]" and a["coverage"] == "partial"
    assert a["general_knowledge"].strip() == "In general, think of a fence."
    body = sent(studio.responses)
    prompt = body["input"][1]["content"]
    assert "taints chapter explains" in prompt
    # Targeted: a small part of the book, and the low-cost model.
    assert a["passages_sent"] <= 6 and len(prompt) < len(BOOK) / 2 and body["model"] == "gpt-6-luna"
    assert body["store"] is False and "tools" not in body
    cite = a["citations"][0]
    assert cite["number"] == 1 and ", line" in cite["label"] and cite["label"].count("Kubernetes Book") == 1 and cite["section_id"] in [s["id"] for s in outline(studio, cid)[0]["sections"]]
    assert a["usage"] == {"model": "gpt-6-luna", "input_tokens": 900, "output_tokens": 120, "estimated_cost_usd": pytest.approx((900 * 0.10 + 120 * 0.50) / 1e6)}
    # Deep dive uses the analysis model chosen in Settings.
    ask(studio, session["id"], "How do taints work inside the scheduler?", deep=True)
    assert sent(studio.responses)["model"] == "gpt-6.1-terra"


def test_question_about_the_open_section_stays_on_it(studio):
    cid = new_collection(studio)
    upload(studio, cid, "book.md", BOOK.encode())
    sid = open_session(studio, cid)["id"]
    sec = next(s for s in outline(studio, cid)[0]["sections"] if s["title"] == "About quotas")
    ask(studio, sid, "Explain this in simpler words", section_id=sec["id"])
    prompt = sent(studio.responses)["input"][1]["content"]
    assert "quotas chapter" in prompt and "operators chapter" not in prompt and "currently reading: About quotas" in prompt
    ask(studio, sid, "Which steps should somebody on call follow during the night?", section_id=sec["id"], scope="section")
    prompt = sent(studio.responses)["input"][1]["content"]
    assert "About pods" not in prompt.split("Most recent")[0]
    assert open_session(studio, cid)["current_section_id"] == sec["id"]


def test_long_conversations_are_condensed_not_resent(studio):
    cid = new_collection(studio)
    upload(studio, cid, "book.md", BOOK.encode())
    sid = open_session(studio, cid)["id"]
    for i, t in enumerate(TOPICS[:8]):
        assert ask(studio, sid, f"Question{i}: what do {t} do in the cluster?").status_code == 200
        idle(studio)
    answers = [json.loads(c.request.content) for c in studio.responses.calls]
    questions = [b for b in answers if b["text"]["format"]["name"] == "tutor_answer"]
    notes = [b for b in answers if b["text"]["format"]["name"] == "conversation_notes"]
    last = questions[-1]["input"][1]["content"]
    assert "Question6" in last and "Question5" in last and "Question1" not in last
    assert "Notes about the earlier conversation:\nThe learner studies pods." in last
    assert 1 <= len(notes) <= 4 and all(b["model"] == "gpt-6-luna" for b in notes)
    # The input stops growing with the length of the conversation.
    sizes = [len(b["input"][1]["content"]) for b in questions]
    assert max(sizes[4:]) < max(sizes[:4]) * 1.25


def test_same_question_reuses_its_search_vector(studio):
    cid = new_collection(studio)
    upload(studio, cid, "book.md", BOOK.encode())
    calls = studio.emb.call_count
    for _ in range(2):
        ask(studio, open_session(studio, cid, fresh=True)["id"], "How do admission quotas limit teams?")
    assert studio.emb.call_count == calls + 1


def test_consent_is_needed_before_anything_is_sent(studio):
    cid = new_collection(studio, consent=False)
    r = upload(studio, cid, "book.md", BOOK.encode()).json()
    assert r["status"] == "ready" and r["embedding_status"] == "none"
    sid = open_session(studio, cid)["id"]
    r = ask(studio, sid, "What are pods?")
    assert r.status_code == 409 and r.json()["error"]["code"] == "consent_required" and "OpenAI" in r.json()["error"]["message"]
    assert studio.emb.call_count == studio.responses.call_count == 0
    assert studio.put(f"/api/learning/collections/{cid}", json={"consent": True}).json()["consent"]["given"]
    idle(studio)
    assert studio.emb.call_count >= 1 and ask(studio, sid, "What are pods?").status_code == 200
    # Agreeing to OpenAI is not agreeing to Gemini.
    studio.put("/api/settings", json={"preferred_provider": "gemini"})
    c = studio.get(f"/api/learning/collections/{cid}").json()["consent"]
    assert c["provider"] == "gemini" and not c["given"]
    assert ask(studio, sid, "What are pods?").json()["error"]["code"] == "consent_required"


def test_keyword_only_collections_never_send_the_full_text(studio):
    cid = new_collection(studio, search_mode="keyword")
    assert upload(studio, cid, "book.md", BOOK.encode()).json()["embedding_status"] == "none"
    assert ask(studio, open_session(studio, cid)["id"], 'What do "ingress" rules do? (NEAR* OR -x)').status_code == 200
    assert "ingress chapter" in sent(studio.responses)["input"][1]["content"]
    assert studio.emb.call_count == 0


def test_indexing_failure_keeps_keyword_search_and_can_be_retried(studio):
    studio.emb.mock(return_value=Response(500, json={}))
    cid = new_collection(studio)
    r = upload(studio, cid, "book.md", BOOK.encode()).json()
    assert r["status"] == "ready" and r["embedding_status"] == "failed" and r["embedding_error"]
    assert ask(studio, open_session(studio, cid)["id"], "What are pods?").status_code == 200
    studio.emb.mock(side_effect=embeddings_response)
    studio.post(f"/api/learning/sources/{r['id']}/reprocess")
    idle(studio)
    assert studio.get(f"/api/learning/sources/{r['id']}").json()["embedding_status"] == "ready"


def test_usage_counts_every_call_and_says_when_it_is_not_reported(studio):
    cid = new_collection(studio)
    upload(studio, cid, "book.md", BOOK.encode())
    sid = open_session(studio, cid)["id"]
    ask(studio, sid, "What are pods for?")
    studio.responses.mock(return_value=Response(200, json=answer_body(tokens=None)))
    a = ask(studio, sid, "What are ingress rules for?").json()["answer"]
    assert a["usage"]["input_tokens"] is None and a["usage"]["estimated_cost_usd"] is None
    studio.responses.mock(return_value=Response(200, json=answer_body(status="incomplete", tokens=(500, 3000))))
    assert ask(studio, sid, "What are volumes for?").status_code == 503
    u = studio.get("/api/learning/usage", params={"session_id": sid}).json()
    rows = {r["operation"]: r for r in u["rows"]}
    assert rows["answer"]["calls"] == 3 and rows["answer"]["unreported_calls"] == 1 and rows["answer"]["failed_calls"] == 1
    assert rows["answer"]["input_tokens"] == 1400 and rows["answer"]["output_tokens"] == 3120
    total = studio.get("/api/learning/usage").json()
    assert {r["operation"] for r in total["rows"]} == {"index", "search", "answer"}
    assert total["total_tokens"] == total["input_tokens"] + total["output_tokens"]
    # A failed question isn't saved as part of the conversation.
    assert len(open_session(studio, cid)["messages"]) == 4
    # Totals survive deleting the material.
    studio.delete(f"/api/learning/collections/{cid}")
    assert studio.get("/api/learning/usage").json()["calls"] == total["calls"]


def test_a_slow_answer_is_not_sent_twice(tmp_path, openai_mock):
    with signed_in(create_app(make_settings(tmp_path, provider_max_retries=2))) as c:
        mock_valid_key(openai_mock)
        c.put("/api/providers/openai/key", json={"api_key": TEST_KEY})
        emb, responses = mock_ai(openai_mock)
        cid = new_collection(c)
        upload(c, cid, "book.md", BOOK.encode())
        responses.mock(side_effect=httpx.ReadTimeout("slow"))
        assert ask(c, open_session(c, cid)["id"], "What are pods for?").status_code == 503
        assert responses.call_count == 1


def test_everything_is_still_there_after_a_restart_and_unfinished_work_continues(tmp_path, openai_mock):
    settings = make_settings(tmp_path)
    mock_valid_key(openai_mock)
    mock_ai(openai_mock)
    with signed_in(create_app(settings)) as c:
        c.put("/api/providers/openai/key", json={"api_key": TEST_KEY})
        cid = new_collection(c)
        done = upload(c, cid, "book.md", BOOK.encode()).json()
        sec = outline(c, cid)[0]["sections"][3]
        sid = open_session(c, cid)["id"]
        assert c.put(f"/api/learning/sessions/{sid}/position", json={"section_id": sec["id"]}).status_code == 204
        ask(c, sid, "What are pods for?")
        # As if the app stopped in the middle of this file.
        half = upload(c, cid, "more.md", b"# More\n\nExtra words").json()

        async def interrupt():
            from app.models import LearningSource
            async with c.app.state.db.sessionmaker() as db:
                (await db.get(LearningSource, half["id"])).status = "processing"
                await db.commit()

        c.portal.call(interrupt)
    with TestClient(create_app(settings)) as c:
        login(c)
        idle(c)
        assert c.get(f"/api/learning/sources/{half['id']}").json()["status"] == "ready"
        item = c.get("/api/learning/collections").json()["items"][0]
        assert item["current_section_title"] == sec["title"] and item["question_count"] == 1 and item["sources"][0]["id"] == done["id"]
        s = open_session(c, cid)
        assert s["id"] == sid and [m["role"] for m in s["messages"]] == ["user", "assistant"] and s["messages"][1]["usage"]["input_tokens"] == 900
        assert open_session(c, cid, fresh=True)["messages"] == []


def test_deleting_material_while_it_is_processed_is_safe(studio):
    cid = new_collection(studio)
    r = upload(studio, cid, "book.md", BOOK.encode(), wait=False).json()
    assert studio.delete(f"/api/learning/sources/{r['id']}").status_code == 204
    idle(studio)
    assert outline(studio, cid) == []
    assert upload(studio, cid, "again.md", BOOK.encode()).json()["status"] == "ready"


def test_ask_without_material_or_key(client):
    cid = new_collection(client)
    sid = open_session(client, cid)["id"]
    assert ask(client, sid, "hi there").json()["error"]["code"] == "no_material"
    assert upload(client, cid, "a.md", b"# A\n\nText").json()["embedding_status"] == "failed"
    assert ask(client, sid, "hi there").json()["error"]["code"] == "api_key_missing"
    assert ask(client, sid, "   ").status_code == 422


def test_gemini_embeddings_request(tmp_path):
    import respx

    with respx.mock(base_url="https://generativelanguage.googleapis.com/v1beta") as mock, signed_in(create_app(make_settings(tmp_path))) as c:
        route = mock.post("/models/gemini-embedding-001:batchEmbedContents").mock(
            return_value=Response(200, json={"embeddings": [{"values": [1.0, 2.0]}], "usageMetadata": {"promptTokenCount": 7}})
        )
        result = c.portal.call(lambda: c.app.state.registry.text("gemini").embed("k" * 30, model="gemini-embedding-001", texts=["hi"], dimensions=2, purpose="query"))
        assert result.vectors == [[1.0, 2.0]] and result.input_tokens == 7
        req = json.loads(route.calls[0].request.content)["requests"][0]
        assert req["taskType"] == "RETRIEVAL_QUERY" and req["outputDimensionality"] == 2 and req["content"]["parts"][0]["text"] == "hi"
