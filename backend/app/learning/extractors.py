"""Turn files into a common structure: sections made of blocks. Deterministic, no AI.

A new source type (web page, transcript, pasted notes) only needs a function here that returns an
Extracted. Everything after it (secret masking, passages, search, tutor) is shared.
"""

import re
import zipfile
from collections import Counter
from dataclasses import asdict, dataclass, field
from pathlib import Path


class ExtractError(Exception):
    """A problem with the file that the user can understand and act on."""


class NoTextError(ExtractError):
    """The file has no readable text (usually a scan)."""


@dataclass
class Block:
    text: str
    page: int | None = None
    line: int | None = None  # first line in the file (text formats)
    line_end: int | None = None


@dataclass
class Section:
    title: str
    level: int = 1
    blocks: list[Block] = field(default_factory=list)
    page: int | None = None


@dataclass
class Extracted:
    title: str | None
    sections: list[Section]
    page_count: int | None = None
    notes: list[str] = field(default_factory=list)

    def to_dict(self) -> dict:
        return asdict(self)

    @staticmethod
    def from_dict(d: dict) -> "Extracted":
        return Extracted(
            title=d["title"],
            sections=[Section(s["title"], s["level"], [Block(**b) for b in s["blocks"]], s["page"]) for s in d["sections"]],
            page_count=d["page_count"],
            notes=d["notes"],
        )


_NUMBERED = re.compile(r"^(?:\d{1,2}(?:\.\d{1,2}){0,3}\.?)\s+[A-Z][^\n]{2,90}$")
_CHAPTER = re.compile(r"^(?:chapter|part|appendix|module|unit|lesson)\s+(?:\d{1,3}|[ivxlc]{1,6}|[a-z])\b[^\n]{0,90}$", re.I)
_TOC_LINE = re.compile(r"(?:\.\s?){4,}|\s\d{1,4}$")


def _heading_level(line: str) -> int | None:
    """Guess whether a plain line is a heading ("Chapter 3 ...", "2.1 Networking")."""
    line = line.strip()
    if len(line) > 100 or _TOC_LINE.search(line) or line.endswith((".", ",", ";", ":")):
        return None
    if _CHAPTER.match(line):
        return 1
    if _NUMBERED.match(line):
        return min(1 + line.split()[0].strip(".").count("."), 4)
    return None


def _paragraphs(text: str, first_line: int = 1, page: int | None = None, lines: bool = True) -> list[Block]:
    out, buf, start = [], [], first_line
    for n, line in enumerate(text.split("\n"), first_line):
        if line.strip():
            if not buf:
                start = n
            buf.append(line.rstrip())
        elif buf:
            out.append(Block("\n".join(buf), page, start if lines else None, n - 1 if lines else None))
            buf = []
    if buf:
        last = start + len(buf) - 1
        out.append(Block("\n".join(buf), page, start if lines else None, last if lines else None))
    return out


# ---- PDF --------------------------------------------------------------------

def extract_pdf(path: Path, max_pages: int, max_chars: int) -> Extracted:
    from pypdf import PdfReader
    from pypdf.errors import PyPdfError

    try:
        reader = PdfReader(str(path))
        if reader.is_encrypted and not reader.decrypt(""):
            raise ExtractError("This PDF is password protected. Remove the password and upload it again.")
        count = len(reader.pages)
    except ExtractError:
        raise
    except (PyPdfError, ValueError, KeyError, TypeError, OSError, RecursionError) as exc:
        raise ExtractError("This PDF is damaged or can't be read.") from exc
    if count == 0:
        raise ExtractError("This PDF has no pages.")
    if count > max_pages:
        raise ExtractError(f"This PDF has {count:,} pages; the limit is {max_pages:,}. Split it and upload the part you want to study.")

    pages: list[str] = []
    unreadable = total = 0
    for page in reader.pages:
        try:
            text = page.extract_text() or ""
        except Exception:  # one odd page (fonts, broken streams) shouldn't lose the whole book
            text = ""
            unreadable += 1
        pages.append(text)
        total += len(text)
        if total > max_chars:
            raise ExtractError("This PDF contains more text than the limit. Split it and upload the part you want to study.")

    empty = sum(1 for t in pages if len(t.strip()) < 20)
    if sum(len(t.strip()) for t in pages) < 25 * count or empty == count:
        raise NoTextError(
            "No readable text was found. This looks like a scanned PDF (pictures of pages). "
            "Run it through a text recognition (OCR) tool first, then upload the result."
        )
    notes = []
    if empty > max(1, count * 0.05):
        notes.append(f"{empty} of {count} pages have little or no readable text (pictures, scans or blank pages) and can't be searched.")
    if unreadable:
        notes.append(f"{unreadable} pages could not be read.")

    pages = _drop_running_lines(pages)
    marks = _pdf_outline(reader)
    title = None
    try:
        title = (reader.metadata.title or "").strip()[:300] or None if reader.metadata else None
    except Exception:
        pass
    if len(marks) >= 2:
        sections = _sections_from_marks(pages, marks)
    else:
        sections = _sections_from_guess(pages)
        notes.append("This PDF has no bookmarks, so the outline was worked out from the text and may not match the book exactly.")
    return Extracted(title, sections, count, notes)


def _drop_running_lines(pages: list[str]) -> list[str]:
    """Remove headers and footers: first/last lines that repeat on most pages (page numbers ignored)."""
    if len(pages) < 6:
        return pages

    def norm(line: str) -> str:
        return re.sub(r"\d+", "#", line.strip().lower())

    seen: Counter[str] = Counter()
    split = [p.split("\n") for p in pages]
    for lines in split:
        body = [ln for ln in lines if ln.strip()]
        seen.update({norm(ln) for ln in body[:1] + body[-1:]})
    running = {k for k, v in seen.items() if v >= len(pages) * 0.4 and k}
    out = []
    for lines in split:
        while lines and (not lines[0].strip() or norm(lines[0]) in running):
            lines = lines[1:]
        while lines and (not lines[-1].strip() or norm(lines[-1]) in running):
            lines = lines[:-1]
        out.append("\n".join(lines))
    return out


def _pdf_outline(reader) -> list[tuple[int, str, int]]:
    """Bookmarks as (level, title, page index), in page order."""
    marks: list[tuple[int, str, int]] = []

    def walk(items, level):
        for item in items:
            if isinstance(item, list):
                if level < 4:
                    walk(item, level + 1)
                continue
            try:
                page = reader.get_destination_page_number(item)
                name = re.sub(r"\s+", " ", str(item.title or "")).strip()[:300]
            except Exception:
                continue
            if name and page is not None and page >= 0 and len(marks) < 3000:
                marks.append((level, name, page))

    try:
        walk(reader.outline, 1)
    except Exception:
        return []
    return sorted(marks, key=lambda m: m[2])  # stable: keeps bookmark order within a page


def _sections_from_marks(pages: list[str], marks: list[tuple[int, str, int]]) -> list[Section]:
    sections: list[Section] = []
    # Where each bookmark starts: at its heading if that is found on the page, else at the top of the page.
    starts: list[tuple[int, int]] = []
    previous = (0, 0)
    for _, title, page in marks:
        pattern = r"\s+".join(re.escape(w) for w in title.split())
        begin = previous[1] if previous[0] == page else 0
        found = re.compile(pattern, re.I).search(pages[page], begin)
        previous = (page, found.start() if found else begin)
        starts.append(previous)
    if starts[0] > (0, 0):
        front = Section("Front matter", 1, _page_blocks(pages, (0, 0), starts[0]), 1)
        if front.blocks:
            sections.append(front)
    for i, (level, title, page) in enumerate(marks):
        end = starts[i + 1] if i + 1 < len(starts) else (len(pages) - 1, len(pages[-1]))
        sections.append(Section(title, level, _page_blocks(pages, starts[i], end), page + 1))
    return sections


def _page_blocks(pages: list[str], start: tuple[int, int], end: tuple[int, int]) -> list[Block]:
    blocks: list[Block] = []
    for p in range(start[0], min(end[0], len(pages) - 1) + 1):
        text = pages[p][start[1] if p == start[0] else 0 : end[1] if p == end[0] else None]
        blocks += _paragraphs(text, page=p + 1, lines=False)
    return blocks


def _sections_from_guess(pages: list[str]) -> list[Section]:
    sections: list[Section] = []
    current: Section | None = None
    for i, text in enumerate(pages, 1):
        buf: list[str] = []

        def flush():
            nonlocal current
            joined = "\n".join(buf)
            buf.clear()
            if joined.strip():
                if current is None:
                    current = Section("Front matter", 1, [], i)
                    sections.append(current)
                current.blocks += _paragraphs(joined, page=i, lines=False)

        for line in text.split("\n"):
            level = _heading_level(line)
            if level:
                flush()
                current = Section(line.strip()[:300], level, [], i)
                sections.append(current)
            else:
                buf.append(line)
        flush()
    if sum(1 for s in sections if s.title != "Front matter") >= 3:
        return sections
    # No usable headings: groups of five pages.
    grouped = []
    for start in range(0, len(pages), 5):
        end = min(start + 5, len(pages))
        blocks = [b for p in range(start, end) for b in _paragraphs(pages[p], page=p + 1, lines=False)]
        if blocks:
            grouped.append(Section(f"Pages {start + 1} to {end}" if end > start + 1 else f"Page {end}", 1, blocks, start + 1))
    return grouped


# ---- Office files -----------------------------------------------------------

def check_office_zip(path: Path) -> str | None:
    """"docx" or "pptx", or None when the file is neither. Refuses archives that unpack to a huge size."""
    try:
        with zipfile.ZipFile(path) as z:
            infos = z.infolist()
            names = {i.filename for i in infos}
            if len(infos) > 20_000 or sum(i.file_size for i in infos) > 300_000_000:
                raise ExtractError("This file unpacks to an unusually large size, so it was not opened.")
    except (zipfile.BadZipFile, OSError, ValueError, NotImplementedError):
        return None
    if "[Content_Types].xml" not in names:
        return None
    if "word/document.xml" in names:
        return "docx"
    if "ppt/presentation.xml" in names:
        return "pptx"
    return None


def _table_markdown(rows: list[list[str]]) -> str:
    rows = [[re.sub(r"\s+", " ", c).replace("|", "\\|").strip() for c in r] for r in rows]
    rows = [r for r in rows if any(r)]
    if not rows:
        return ""
    width = max(len(r) for r in rows)
    rows = [r + [""] * (width - len(r)) for r in rows]
    lines = ["| " + " | ".join(rows[0]) + " |", "|" + " --- |" * width]
    lines += ["| " + " | ".join(r) + " |" for r in rows[1:]]
    return "\n".join(lines)


def extract_docx(path: Path, max_chars: int) -> Extracted:
    import docx
    from docx.table import Table

    try:
        document = docx.Document(str(path))
        items = list(document.iter_inner_content())
    except Exception as exc:
        raise ExtractError("This Word file is damaged or can't be read.") from exc
    sections: list[Section] = []
    title = (document.core_properties.title or "").strip()[:300] or None
    total = 0

    def add(text: str):
        nonlocal total
        if not text.strip():
            return
        total += len(text)
        if total > max_chars:
            raise ExtractError("This document contains more text than the limit. Split it and upload the part you want to study.")
        if not sections:
            sections.append(Section("Introduction", 1))
        sections[-1].blocks.append(Block(text))

    for item in items:
        if isinstance(item, Table):
            add(_table_markdown([[c.text for c in row.cells] for row in item.rows]))
            continue
        text = item.text.strip()
        if not text:
            continue
        # style_id stays "Heading1" in translated versions of Word; the name doesn't.
        style = f"{item.style.style_id} {item.style.name}" if item.style is not None else ""
        m = re.search(r"\bheading ?([1-6])\b", style, re.I)
        if m:
            sections.append(Section(text[:300], int(m.group(1))))
        elif re.match(r"Title\b", style):
            title = title or text[:300]
        elif re.search(r"List ?(Bullet|Number|Paragraph)", style):
            add(f"- {text}")
        else:
            add(text)
    if not total:
        raise NoTextError("No readable text was found in this document.")
    return Extracted(title, sections)


def extract_pptx(path: Path, max_chars: int) -> Extracted:
    import pptx

    try:
        deck = pptx.Presentation(str(path))
        slides = list(deck.slides)
    except Exception as exc:
        raise ExtractError("This PowerPoint file is damaged or can't be read.") from exc
    sections, total = [], 0
    for n, slide in enumerate(slides, 1):
        title_shape = slide.shapes.title
        name = re.sub(r"\s+", " ", title_shape.text_frame.text).strip() if title_shape is not None else ""
        section = Section((f"Slide {n}: {name}" if name else f"Slide {n}")[:300], 1, [], n)

        def visit(shapes):
            for shape in shapes:
                if title_shape is not None and shape.shape_id == title_shape.shape_id:
                    continue
                if shape.shape_type == 6:  # group
                    visit(shape.shapes)
                elif getattr(shape, "has_table", False) and shape.has_table:
                    section.blocks.append(Block(_table_markdown([[c.text for c in r.cells] for r in shape.table.rows]), n))
                elif shape.has_text_frame:
                    lines = [("  " * p.level + "- " if len(shape.text_frame.paragraphs) > 1 else "") + "".join(r.text for r in p.runs) for p in shape.text_frame.paragraphs if "".join(r.text for r in p.runs).strip()]
                    if lines:
                        section.blocks.append(Block("\n".join(lines), n))

        visit(slide.shapes)
        if slide.has_notes_slide and slide.notes_slide.notes_text_frame is not None:
            notes = slide.notes_slide.notes_text_frame.text.strip()
            if notes:
                section.blocks.append(Block(f"Speaker notes: {notes}", n))
        total += len(name) + sum(len(b.text) for b in section.blocks)
        if total > max_chars:
            raise ExtractError("This presentation contains more text than the limit.")
        sections.append(section)
    if not total:
        raise NoTextError("No readable text was found in this presentation (the slides may be pictures).")
    return Extracted((deck.core_properties.title or "").strip()[:300] or None, sections, len(slides))


# ---- text formats -----------------------------------------------------------

def extract_markdown(text: str) -> Extracted:
    from markdown_it import MarkdownIt

    lines = text.split("\n")
    first = 0
    if lines and lines[0].strip() == "---":  # front matter
        for i in range(1, min(len(lines), 200)):
            if lines[i].strip() == "---":
                first = i + 1
                break
    tokens = MarkdownIt("commonmark").enable("table").parse("\n".join(lines[first:]))
    sections: list[Section] = []
    title = None
    for i, tok in enumerate(tokens):
        if tok.level != 0 or tok.map is None or tok.nesting < 0:
            continue
        start, end = tok.map[0] + first, tok.map[1] + first
        if tok.type == "heading_open":
            name = _plain(tokens[i + 1]) or "Untitled section"
            level = int(tok.tag[1])
            title = title or (name if level == 1 else None)
            sections.append(Section(name[:300], level))
            continue
        body = "\n".join(lines[start:end]).strip("\n")
        if not body.strip():
            continue
        if not sections:
            sections.append(Section("Introduction", 1))
        sections[-1].blocks.append(Block(body, None, start + 1, end))
    if not any(s.blocks for s in sections):
        raise NoTextError("This file has no text to study.")
    return Extracted(title, sections)


def _plain(inline) -> str:
    parts = [c.content for c in (inline.children or []) if c.type in ("text", "code_inline")]
    return re.sub(r"\s+", " ", "".join(parts)).strip()


def extract_text(text: str) -> Extracted:
    sections: list[Section] = []
    for block in _paragraphs(text):
        head, _, rest = block.text.partition("\n")
        level = _heading_level(head)
        if level:
            sections.append(Section(head.strip()[:300], level))
            if rest.strip():
                sections[-1].blocks.append(Block(rest, None, (block.line or 1) + 1, block.line_end))
            continue
        if not sections:
            sections.append(Section("Introduction", 1))
        sections[-1].blocks.append(block)
    if not any(s.blocks for s in sections):
        raise NoTextError("This file has no text to study.")
    if len(sections) == 1 and len(text) > 8000:
        # No headings: parts of a readable size.
        blocks, parts, size = sections[0].blocks, [Section("Part 1", 1)], 0
        for b in blocks:
            if size > 6000:
                parts.append(Section(f"Part {len(parts) + 1}", 1))
                size = 0
            parts[-1].blocks.append(b)
            size += len(b.text)
        sections = parts
    return Extracted(None, sections)


_DEFINITION = re.compile(
    r"^(?:(?:export|default|public|private|protected|internal|static|final|abstract|async|pub(?:\(\w+\))?|unsafe|sealed|open|data)\s+)*"
    r"(?:class|def|function\*?|func|fn|interface|struct|enum|trait|impl|type|record|object|module|resource|const|let|var)\s+"
    r"[\"']?(?:\([^)]*\)\s*)?([A-Za-z_$][\w$]*)(.*)$"
)


def extract_code(text: str) -> Extracted:
    """Source code split at top-level definitions, with line numbers. The code is only read, never run."""
    lines = text.split("\n")
    marks: list[tuple[int, str]] = []
    for i, line in enumerate(lines):
        if not line or line[0] in " \t#/*})];,":
            continue
        m = _DEFINITION.match(line[:300])
        if not m:
            continue
        kind = line.split(m.group(1))[0].split()
        if kind and kind[-1] in ("const", "let", "var", "type") and not re.search(r"=>|function|\{\s*$|\($", line):
            continue  # small constants stay with their surroundings
        begin = i
        while begin > (marks[-1][0] + 1 if marks else 0) and re.match(r"\s*(@|#|//|/\*|\*)", lines[begin - 1]):
            begin -= 1  # keep decorators and comments with the definition
        marks.append((begin, m.group(1)))
    marks = marks[:300]
    sections = []

    def add(title: str, level: int, a: int, b: int):
        while b > a and not lines[b - 1].strip():
            b -= 1
        if b > a and any(ln.strip() for ln in lines[a:b]):
            sections.append(Section(title[:300], level, _code_blocks(lines, a, b)))

    add("Overview and imports" if marks else "Whole file", 1, 0, marks[0][0] if marks else len(lines))
    for i, (start, name) in enumerate(marks):
        add(name, 1, start, marks[i + 1][0] if i + 1 < len(marks) else len(lines))
    if not sections:
        raise NoTextError("This file is empty.")
    return Extracted(None, sections)


def _code_blocks(lines: list[str], a: int, b: int) -> list[Block]:
    """Blocks split at blank lines, so passages break between statements where possible."""
    blocks, start = [], a
    for i in range(a, b + 1):
        if i == b or not lines[i].strip():
            if i > start and any(ln.strip() for ln in lines[start:i]):
                blocks.append(Block("\n".join(lines[start:i]), None, start + 1, i))
            start = i + 1
    return blocks


def extract_file(path: Path, kind: str, *, max_pages: int, max_chars: int) -> Extracted:
    if kind == "pdf":
        return extract_pdf(path, max_pages, max_chars)
    if kind in ("docx", "pptx"):
        if check_office_zip(path) != kind:
            raise ExtractError("This file is damaged or isn't the type its name says.")
        return extract_docx(path, max_chars) if kind == "docx" else extract_pptx(path, max_chars)
    from app.learning.text_utils import decode_text

    text = decode_text(path.read_bytes())
    if text is None:
        raise ExtractError("This file isn't a text file.")
    if len(text) > max_chars:
        raise ExtractError("This file contains more text than the limit. Split it and upload the part you want to study.")
    return extract_string(text, kind)


def extract_string(text: str, kind: str) -> Extracted:
    from app.learning.text_utils import clean_text

    text = clean_text(text)
    return {"markdown": extract_markdown, "text": extract_text, "code": extract_code}[kind](text)
