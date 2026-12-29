"""Split sections into searchable passages of about 400 tokens, on paragraph and statement boundaries."""

import re
from dataclasses import dataclass

from app.learning.extractors import Block, Section
from app.learning.text_utils import estimate_tokens

TARGET_TOKENS = 400
MAX_TOKENS = 550
OVERLAP_TOKENS = 60


@dataclass
class Passage:
    text: str
    tokens: int
    page_start: int | None = None
    page_end: int | None = None
    line_start: int | None = None
    line_end: int | None = None


def chunk_section(section: Section) -> list[Passage]:
    out: list[Passage] = []
    current: list[tuple[Block, int]] = []
    size = 0

    def flush():
        nonlocal current, size
        if not current:
            return
        blocks = [b for b, _ in current]
        text = "\n\n".join(b.text for b in blocks)
        pages = [b.page for b in blocks if b.page is not None]
        starts = [b.line for b in blocks if b.line is not None]
        ends = [b.line_end for b in blocks if b.line_end is not None]
        out.append(
            Passage(
                text, estimate_tokens(text),
                min(pages, default=None), max(pages, default=None), min(starts, default=None), max(ends, default=None),
            )
        )
        # Repeat a short last paragraph in the next passage, so an idea split across two is still found.
        last = current[-1]
        current = [last] if len(current) > 1 and last[1] <= OVERLAP_TOKENS else []
        size = sum(t for _, t in current)

    fresh = False
    for block in (piece for b in section.blocks for piece in _split_block(b)):
        tokens = estimate_tokens(block.text)
        if current and size + tokens > MAX_TOKENS:
            flush()
            fresh = False
            if size + tokens > MAX_TOKENS:
                current, size = [], 0
        current.append((block, tokens))
        size += tokens
        fresh = True
        if size >= TARGET_TOKENS:
            flush()
            fresh = False
    if fresh:
        flush()
    return out


def _split_block(block: Block) -> list[Block]:
    if estimate_tokens(block.text) <= MAX_TOKENS:
        return [block]
    lines = block.text.split("\n")
    if len(lines) > 1:
        pieces, line = [(ln, i) for i, ln in enumerate(lines)], block.line
        joiner = "\n"
    else:
        pieces, line = [(s, 0) for s in re.split(r"(?<=[.!?])\s+", block.text)], None
        joiner = " "
    # A single enormous line or sentence is cut by length.
    limit = TARGET_TOKENS * 3
    pieces = [(p[i : i + limit], n) for p, n in pieces for i in range(0, max(len(p), 1), limit)]
    out: list[Block] = []
    buf: list[tuple[str, int]] = []
    size = 0

    def flush():
        nonlocal buf, size
        if buf:
            text = joiner.join(p for p, _ in buf)
            a = line + buf[0][1] if line is not None else block.line
            b = line + buf[-1][1] if line is not None else block.line_end
            if text.strip():
                out.append(Block(text, block.page, a, b))
        buf, size = [], 0

    for piece, n in pieces:
        tokens = estimate_tokens(piece)
        if size + tokens > TARGET_TOKENS:
            flush()
        buf.append((piece, n))
        size += tokens
    flush()
    return out
