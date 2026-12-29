"""Find the few passages that matter for a question. Uses no AI answer tokens.

Two rankings are merged with reciprocal rank fusion: SQLite full-text search (exact words, names,
code) and embedding similarity (meaning). Everything is limited to one user and one collection.
"""

import re
from dataclasses import dataclass

import numpy as np
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import LearningChunk, LearningEmbedding

_STOP = set(
    """a an and are as at be been but by can could did do does for from had has have how i if in into is it its me my of on or our
    please should so some tell than that the their them then there these they this to us was we were what when where which who why will with would
    you your about explain give show more example examples simple simpler simply terms words language understand mean means again detail details
    section chapter topic line lines code here above""".split()
)
CANDIDATES = 40
RRF_K = 60
# Passages far weaker than the best match cost tokens and distract the tutor. They are left out even if the budget has room.
MIN_SIMILARITY_SHARE = 0.5
MIN_KEYWORD_SHARE = 0.25


@dataclass(frozen=True)
class Query:
    text: str
    # The question only makes sense next to what is on screen ("explain this in simpler words").
    refers_to_current: bool


def content_words(question: str) -> list[str]:
    seen: list[str] = []
    for w in re.findall(r"[^\W_]+", question.lower()):
        if len(w) > 1 and w not in _STOP and w not in seen:
            seen.append(w)
    return seen[:24]


def build_query(question: str, previous_question: str | None) -> Query:
    words = content_words(question)
    if len(words) >= 3:
        return Query(question, False)
    # Short follow-ups ("why?", "and in production?") are searched together with the question before them.
    points_here = bool(re.search(r"\b(this|that|it|these|those|here|above|section|chapter|page|code)\b", question, re.I)) or not words
    combined = f"{previous_question}\n{question}" if previous_question else question
    return Query(combined, points_here)


def normalise(vector: list[float]) -> bytes:
    v = np.asarray(vector, dtype="<f4")
    norm = float(np.linalg.norm(v))
    return (v / norm if norm else v).astype("<f4").tobytes()


async def keyword_ranking(db: AsyncSession, user_id: int, collection_id: int, question: str, section_ids: list[int] | None) -> list[int]:
    words = content_words(question)
    if not words:
        return []
    # Each word is quoted, so nothing the user types is treated as search syntax.
    match = " OR ".join(f'"{w}"' for w in words)
    rows = (
        await db.execute(
            text(
                "SELECT c.id, c.section_id, bm25(learning_chunks_fts, 2.0, 1.0) AS score FROM learning_chunks_fts f JOIN learning_chunks c ON c.id = f.rowid "
                "WHERE learning_chunks_fts MATCH :q AND c.user_id = :u AND c.collection_id = :c "
                "ORDER BY score LIMIT :n"
            ),
            {"q": match, "u": user_id, "c": collection_id, "n": CANDIDATES if section_ids is None else 2000},
        )
    ).all()
    wanted = None if section_ids is None else set(section_ids)
    hits = [(cid, -score) for cid, sid, score in rows if wanted is None or sid in wanted][:CANDIDATES]
    return [cid for cid, score in hits if score >= MIN_KEYWORD_SHARE * hits[0][1]]


async def vector_ranking(
    db: AsyncSession, user_id: int, collection_id: int, vector: bytes, model: str, dimensions: int, section_ids: list[int] | None
) -> list[int]:
    query = (
        select(LearningChunk.id, LearningChunk.section_id, LearningEmbedding.vector)
        .join(
            LearningEmbedding,
            (LearningEmbedding.text_hash == LearningChunk.text_hash)
            & (LearningEmbedding.user_id == user_id)
            & (LearningEmbedding.model == model)
            & (LearningEmbedding.dimensions == dimensions),
        )
        .where(LearningChunk.user_id == user_id, LearningChunk.collection_id == collection_id)
    )
    rows = (await db.execute(query)).all()
    if section_ids is not None:
        wanted = set(section_ids)
        rows = [r for r in rows if r[1] in wanted]
    if not rows:
        return []
    matrix = np.frombuffer(b"".join(r[2] for r in rows), dtype="<f4").reshape(len(rows), -1)
    scores = matrix @ np.frombuffer(vector, dtype="<f4")
    best = np.argsort(-scores)[:CANDIDATES]
    return [rows[i][0] for i in best if scores[i] >= MIN_SIMILARITY_SHARE * scores[best[0]]]


def fuse(*rankings: list[int]) -> list[int]:
    scores: dict[int, float] = {}
    for ranking in rankings:
        for position, chunk_id in enumerate(ranking):
            scores[chunk_id] = scores.get(chunk_id, 0.0) + 1 / (RRF_K + position)
    return sorted(scores, key=lambda c: (-scores[c], c))


def within_budget(chunks: list[LearningChunk], max_passages: int, token_budget: int) -> list[LearningChunk]:
    """The best passages that fit, without near-copies of the same text."""
    out: list[LearningChunk] = []
    used = 0
    seen: set[str] = set()
    for c in chunks:
        if len(out) >= max_passages:
            break
        if c.text_hash in seen or (out and used + c.token_estimate > token_budget):
            continue
        out.append(c)
        seen.add(c.text_hash)
        used += c.token_estimate
    return out
