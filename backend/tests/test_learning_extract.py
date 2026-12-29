"""Reading files and splitting them, without the API."""

import io
import zipfile

import pytest

from app.learning.chunking import MAX_TOKENS, chunk_section
from app.learning.extract_process import extract_in_process
from app.learning.extractors import Block, ExtractError, NoTextError, Section, extract_code, extract_file, extract_markdown, extract_text
from app.learning.retrieval import build_query, content_words, fuse
from app.learning.prompts import clean_citations
from app.learning.text_utils import mask_secrets
from tests.learning_helpers import make_docx, make_pdf, make_pptx

LIMITS = dict(max_pages=100, max_chars=1_000_000)
PARA = "Containers share the kernel of the host and start in milliseconds because no operating system has to boot."


def read(tmp_path, data: bytes, kind: str, **limits):
    p = tmp_path / f"f.{kind}"
    p.write_bytes(data)
    return extract_file(p, kind, **{**LIMITS, **limits})


def test_pdf_with_bookmarks_keeps_chapters_levels_and_pages(tmp_path):
    pdf = make_pdf(
        [f"Preface\n{PARA}", f"Chapter One\n{PARA}\nNetworking basics\nEvery pod gets an address.", f"Chapter Two\n{PARA}"],
        [("Chapter One", 1, 1), ("Networking basics", 1, 2), ("Chapter Two", 2, 1)],
        title="My Book",
    )
    x = read(tmp_path, pdf, "pdf")
    assert x.title == "My Book" and x.page_count == 3
    assert [(s.title, s.level, s.page) for s in x.sections] == [("Front matter", 1, 1), ("Chapter One", 1, 2), ("Networking basics", 2, 2), ("Chapter Two", 1, 3)]
    # Two bookmarks on one page: the text is divided at the heading, not repeated.
    assert "address" not in x.sections[1].blocks[0].text and "address" in x.sections[2].blocks[0].text


def test_pdf_without_bookmarks_guesses_headings_or_groups_pages(tmp_path):
    x = read(tmp_path, make_pdf([f"Chapter {n} Topic {'ABCDE'[n]}\n{PARA}" for n in range(1, 5)]), "pdf")
    assert [s.title for s in x.sections] == [f"Chapter {n} Topic {'ABCDE'[n]}" for n in range(1, 5)]
    assert any("no bookmarks" in n for n in x.notes)
    x = read(tmp_path, make_pdf([f"{w} is described here. {PARA}" for w in ("Docker", "Podman", "Kaniko", "Buildah", "Crio", "Runc", "Kata")]), "pdf")
    assert [s.title for s in x.sections] == ["Pages 1 to 5", "Pages 6 to 7"]


def test_pdf_repeated_headers_are_dropped(tmp_path):
    x = read(tmp_path, make_pdf([f"ACME Manual page {n}\nUnique{n} text. {PARA}\n{n}" for n in range(1, 9)]), "pdf")
    text = "\n".join(b.text for s in x.sections for b in s.blocks)
    assert "ACME" not in text and "Unique7" in text


@pytest.mark.parametrize("data,error,words", [
    (make_pdf(["", "", ""]), NoTextError, "scanned"),
    (make_pdf([PARA], password="x"), ExtractError, "password"),
    (b"%PDF-1.7 broken", ExtractError, "damaged"),
])
def test_unreadable_pdfs_explain_why(tmp_path, data, error, words):
    with pytest.raises(error, match=words):
        read(tmp_path, data, "pdf")


def test_pdf_limits(tmp_path):
    with pytest.raises(ExtractError, match="3 pages"):
        read(tmp_path, make_pdf([PARA] * 3), "pdf", max_pages=2)
    with pytest.raises(ExtractError, match="more text"):
        read(tmp_path, make_pdf([PARA] * 3), "pdf", max_chars=150)


def test_docx_headings_and_tables(tmp_path):
    x = read(tmp_path, make_docx(), "docx")
    assert x.title == "Kubernetes Handbook"
    assert [(s.title, s.level) for s in x.sections] == [("Pods", 1), ("Sidecars", 2)]
    assert "| Kubelet | Agent on each node |" in x.sections[1].blocks[-1].text


def test_pptx_slides_and_notes(tmp_path):
    x = read(tmp_path, make_pptx(), "pptx")
    text = "\n".join(b.text for b in x.sections[0].blocks)
    assert x.sections[0].title == "Slide 1: Incident response" and x.sections[0].page == 1
    assert "- Mitigate" in text and "blameless" in text


def test_archive_that_unpacks_to_a_huge_size_is_refused(tmp_path):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", "x")
        with z.open("word/document.xml", "w", force_zip64=True) as f:
            for _ in range(31):
                f.write(b"\0" * 10_000_000)
    assert len(buf.getvalue()) < 1_000_000
    with pytest.raises(ExtractError, match="unusually large"):
        read(tmp_path, buf.getvalue(), "docx")


def test_markdown_ignores_headings_inside_code_and_front_matter():
    x = extract_markdown("---\ntitle: x\n---\nHello\n\n# Setup `now`\n\n```bash\n# not a heading\nls\n```\n\n## Next\n\n| a | b |\n|---|---|\n| 1 | 2 |\n")
    assert [(s.title, s.level) for s in x.sections] == [("Introduction", 1), ("Setup now", 1), ("Next", 2)]
    code = x.sections[1].blocks[0]
    assert code.text.startswith("```bash") and code.text.endswith("```") and (code.line, code.line_end) == (8, 11)
    assert "| 1 | 2 |" in x.sections[2].blocks[0].text


def test_plain_text_headings_and_parts():
    x = extract_text("Chapter 1 Start\nHello there.\n\n1.2 Going deeper\n\nMore text.")
    assert [(s.title, s.level) for s in x.sections] == [("Chapter 1 Start", 1), ("1.2 Going deeper", 2)]
    assert [s.title for s in extract_text("\n\n".join([PARA] * 150)).sections][:2] == ["Part 1", "Part 2"]


def test_code_is_split_at_definitions_with_line_numbers():
    src = "import os\n\nLIMIT = 3\n\n\n# Adds numbers\n@cache\ndef add(a, b):\n    return a + b\n\n\nclass Box:\n    def open(self):\n        pass\n"
    x = extract_code(src)
    assert [s.title for s in x.sections] == ["Overview and imports", "add", "Box"]
    assert (x.sections[1].blocks[0].line, x.sections[1].blocks[-1].line_end) == (6, 9)
    ts = extract_code("export const go = async () => {\n  run();\n};\nexport default function App() {\n  return null;\n}\nconst x = 1;\n")
    assert [s.title for s in ts.sections] == ["go", "App"]


def test_worker_process_reads_and_reports_errors(tmp_path):
    p = tmp_path / "a.pdf"
    p.write_bytes(make_pdf([f"Caf\xe9 {PARA}"]))
    assert "Caf\xe9" in extract_in_process(p, "pdf", timeout=60, **LIMITS).sections[0].blocks[0].text
    p.write_bytes(make_pdf([""]))
    with pytest.raises(NoTextError):
        extract_in_process(p, "pdf", timeout=60, **LIMITS)
    with pytest.raises(ExtractError, match="too long"):
        extract_in_process(p, "pdf", timeout=0.001, **LIMITS)


def test_passages_stay_under_the_limit_and_lose_nothing():
    words = [f"word{i}" for i in range(6000)]
    blocks = [Block(" ".join(words[i : i + 90]) + ".", page=i // 900 + 1) for i in range(0, 6000, 90)]
    passages = chunk_section(Section("S", 1, blocks))
    assert max(p.tokens for p in passages) <= MAX_TOKENS + 60
    joined = " ".join(p.text for p in passages)
    assert all(w in joined for w in words)
    assert passages[0].page_start == 1 and passages[-1].page_end == 7
    huge = chunk_section(Section("S", 1, [Block("x" * 50_000)]))
    assert sum(len(p.text.replace("\n", "")) for p in huge) >= 50_000 and max(p.tokens for p in huge) <= MAX_TOKENS + 60


def test_secrets_are_masked_but_examples_stay():
    text, n = mask_secrets('key = "sk-proj-' + "a" * 40 + '"\nDB_PASSWORD="hunter2hunter2"\napi_key = "your-api-key-here"\nAKIAABCDEFGHIJKLMNOP\n-----BEGIN RSA PRIVATE KEY-----\nabc\n-----END RSA PRIVATE KEY-----')
    assert n == 4 and "hunter2" not in text and "AKIA" not in text and "abc" not in text and "your-api-key-here" in text


def test_query_building():
    assert content_words("Explain this in simpler words, please") == []
    assert build_query("Explain this again", None).refers_to_current
    q = build_query("And in production?", "How does the scheduler place pods on nodes?")
    assert "scheduler" in q.text and not q.refers_to_current
    assert not build_query("How does this scheduler choose between nodes?", None).refers_to_current
    assert fuse([1, 2, 3], [3, 1]) == [1, 3, 2]


def test_citations_to_passages_that_were_not_sent_are_removed():
    assert clean_citations("A [S1, S9]. B[S2][S7]. arr[1]", 2) == ("A [S1]. B[S2]. arr[1]", [1, 2])
