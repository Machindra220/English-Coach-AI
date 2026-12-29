"""Turning an outline into study topics, with plain code. No AI and no database here."""

import hashlib
from dataclasses import dataclass, field

# What an AI plan may be shown, and how many topics a plan can have.
MAX_UNITS = 150
MAX_TOPICS = 60
# Without AI, very short neighbours are taught together.
SMALL_TOPIC_TOKENS = 400


@dataclass
class SectionRow:
    id: int
    document_id: int
    document_title: str
    kind: str
    level: int
    title: str
    chunks: list[tuple[int, str, int]] = field(default_factory=list)  # (chunk id, text hash, tokens)
    snippet: str = ""

    @property
    def tokens(self) -> int:
        return sum(t for _, _, t in self.chunks)


@dataclass
class Unit:
    """A piece of the outline that is never divided over two topics."""

    title: str
    parent: str
    level: int
    sections: list[tuple[int, bool]]  # (section id, with its subsections)
    tokens: int
    snippet: str


class Material:
    """The outline of one collection in reading order."""

    def __init__(self, rows: list[SectionRow]):
        self.rows = rows
        self._at = {r.id: i for i, r in enumerate(rows)}

    def __contains__(self, section_id: int) -> bool:
        return section_id in self._at

    def row(self, section_id: int) -> SectionRow:
        return self.rows[self._at[section_id]]

    def subtree(self, section_id: int) -> list[int]:
        """The section and everything below it."""
        i = self._at[section_id]
        first = self.rows[i]
        end = i + 1
        while end < len(self.rows) and self.rows[end].document_id == first.document_id and self.rows[end].level > first.level:
            end += 1
        return [r.id for r in self.rows[i:end]]

    def expand(self, sections: list[tuple[int, bool]]) -> list[int]:
        """All section ids of a topic, in reading order. Sections that no longer exist are skipped."""
        found: set[int] = set()
        for section_id, with_subsections in sections:
            if section_id in self:
                found.update(self.subtree(section_id) if with_subsections else [section_id])
        return sorted(found, key=self._at.__getitem__)

    def tokens(self, section_ids: list[int]) -> int:
        return sum(self.row(i).tokens for i in section_ids)

    def fingerprint(self, section_ids: list[int]) -> str:
        return _hash(h for i in section_ids for _, h, _ in self.row(i).chunks)

    def scope_key(self, section_ids: list[int]) -> str:
        """Names a set of sections by its topmost ones, so new subsections after an update don't change the name."""
        wanted, covered, names = set(section_ids), set(), []
        for i in section_ids:
            if i in covered:
                continue
            below = self.subtree(i)
            whole = wanted.issuperset(below)
            covered.update(below if whole else [i])
            names.append(f"{i}:{int(whole)}")
        return _hash(names)

    def parts(self, section_ids: list[int], budget: int) -> list[list[tuple[int, str]]]:
        """(chunk id, text hash) per lesson part. Parts are about equally long and nothing is left out."""
        chunks = [c for i in section_ids for c in self.row(i).chunks]
        total = sum(t for _, _, t in chunks)
        if not chunks:
            return []
        target = total / -(-total // budget)
        parts: list[list[tuple[int, str]]] = [[]]
        used = 0
        for chunk_id, text_hash, tokens in chunks:
            if parts[-1] and used + tokens > budget or used >= target:
                parts.append([])
                used = 0
            parts[-1].append((chunk_id, text_hash))
            used += tokens
        return parts

    def _units_at(self, depth: int) -> list[Unit]:
        units: list[Unit] = []
        parents = {a.id for a, b in zip(self.rows, self.rows[1:]) if a.document_id == b.document_id and b.level > a.level}
        stack: list[SectionRow] = []
        for r in self.rows:
            while stack and (stack[-1].document_id != r.document_id or stack[-1].level >= r.level):
                stack.pop()
            stack.append(r)
            if len(stack) > depth:
                units[-1].tokens += r.tokens
                continue
            parent = stack[-2].title if len(stack) > 1 else r.document_title
            units.append(Unit(r.title, parent, len(stack), [(r.id, len(stack) == depth or r.id not in parents)], r.tokens, r.snippet))
        return units

    def units(self, limit: int = MAX_UNITS) -> list[Unit]:
        """The most detailed division that stays under the limit; neighbours are joined if even chapters are too many."""
        for depth in (4, 3, 2, 1):
            units = self._units_at(depth)
            if len(units) <= limit:
                return units
        size = -(-len(units) // limit)
        return [join(units[i : i + size]) for i in range(0, len(units), size)]

    def outline_topics(self) -> list[Unit]:
        """A plan without AI: the outline in order, with very short neighbours in one topic."""
        topics: list[Unit] = []
        pending: list[Unit] = []
        documents = {r.id: r.document_id for r in self.rows}

        def flush() -> None:
            if pending and sum(u.tokens for u in pending):
                topics.append(join(pending))
            pending.clear()

        for u in self.units():
            if pending and documents[pending[0].sections[0][0]] != documents[u.sections[0][0]]:
                flush()
            pending.append(u)
            if sum(p.tokens for p in pending) >= SMALL_TOPIC_TOKENS:
                flush()
        flush()
        if len(topics) > MAX_TOPICS:
            size = -(-len(topics) // MAX_TOPICS)
            topics = [join(topics[i : i + size]) for i in range(0, len(topics), size)]
        return topics


def join(units: list[Unit]) -> Unit:
    if len(units) == 1:
        return units[0]
    main = max(units, key=lambda u: u.tokens)
    return Unit(main.title, units[0].parent, units[0].level, [s for u in units for s in u.sections], sum(u.tokens for u in units), main.snippet)


def study_minutes(tokens: int) -> int:
    """Rough study time: slow, careful reading plus the exercises. Rounded to 5 minutes."""
    return max(5, round(tokens * 0.75 / 90 / 5) * 5)


def _hash(parts) -> str:
    return hashlib.sha256("\n".join(parts).encode()).hexdigest()


def clean_diagram(data) -> dict | None:
    """Only a small, valid set of boxes and arrows reaches the screen; anything else is dropped."""
    if not isinstance(data, dict):
        return None

    def label(value, size: int) -> str:
        return " ".join(str(value or "").split())[:size]

    nodes: dict[str, str] = {}
    for n in data.get("nodes") or []:
        key, name = label(n.get("id"), 40), label(n.get("label"), 60)
        if key and name and key not in nodes and len(nodes) < 10:
            nodes[key] = name
    edges = []
    for e in data.get("edges") or []:
        a, b = label(e.get("from"), 40), label(e.get("to"), 40)
        if a in nodes and b in nodes and a != b and len(edges) < 16:
            edges.append({"from": a, "to": b, "label": label(e.get("label"), 40)})
    if len(nodes) < 2 or not edges:
        return None
    return {"title": label(data.get("title"), 120), "nodes": [{"id": k, "label": v} for k, v in nodes.items()], "edges": edges}
