"""Compare a spoken practice attempt with the target sentence (deterministic, no AI)."""

import re
from dataclasses import dataclass
from difflib import SequenceMatcher

_CONTRACTIONS = [
    (r"\bcan't\b", "can not"),
    (r"\bcannot\b", "can not"),
    (r"\bwon't\b", "will not"),
    (r"\bshan't\b", "shall not"),
    (r"n't\b", " not"),
    (r"\bi'm\b", "i am"),
    (r"'re\b", " are"),
    (r"'ve\b", " have"),
    (r"'ll\b", " will"),
    (r"'d\b", " would"),
    (r"\blet's\b", "let us"),
    (r"\b(it|that|there|what|here|he|she|who)'s\b", r"\1 is"),
]


def normalize(text: str) -> list[str]:
    t = text.lower().replace("’", "'").replace("‘", "'")
    for pattern, repl in _CONTRACTIONS:
        t = re.sub(pattern, repl, t)
    t = re.sub(r"[^a-z0-9' ]+", " ", t)
    return [w.strip("'") for w in t.split() if w.strip("'")]


@dataclass
class DiffToken:
    text: str
    status: str  # match | missing | extra


@dataclass
class Comparison:
    similarity: float
    is_correct: bool
    tokens: list[DiffToken]
    missing: list[str]
    extra: list[str]
    closer_to_original: bool


# Hesitation sounds don't count against an attempt.
_FILLERS = {"um", "uh", "er", "erm", "ah", "hmm", "mm"}


def compare(target: str, said: str, original: str | None = None) -> Comparison:
    """An attempt is correct only when every word of the target was said, with nothing
    swapped or added (ignoring case, punctuation, contractions and fillers). A
    similarity threshold is not enough: one wrong word ("went" for "go") is the
    whole point of the exercise."""
    t = normalize(target)
    s = [w for w in normalize(said) if w not in _FILLERS]
    matcher = SequenceMatcher(None, t, s, autojunk=False)
    tokens: list[DiffToken] = []
    missing: list[str] = []
    extra: list[str] = []
    for op, i1, i2, j1, j2 in matcher.get_opcodes():
        if op == "equal":
            tokens += [DiffToken(w, "match") for w in t[i1:i2]]
        if op in ("delete", "replace"):
            tokens += [DiffToken(w, "missing") for w in t[i1:i2]]
            missing += t[i1:i2]
        if op in ("insert", "replace"):
            tokens += [DiffToken(w, "extra") for w in s[j1:j2]]
            extra += s[j1:j2]
    similarity = round(matcher.ratio(), 3) if (t or s) else 0.0
    closer = False
    if original:
        o = normalize(original)
        # Words that only the original (wrong) sentence had, e.g. "went" in "didn't went".
        mistake_words = set(o) - set(t)
        sim_original = SequenceMatcher(None, o, s, autojunk=False).ratio()
        closer = o != t and (sim_original > similarity + 0.05 or any(w in mistake_words for w in extra))
    return Comparison(
        similarity=similarity,
        is_correct=bool(s) and not missing and not extra,
        tokens=tokens,
        missing=missing,
        extra=extra,
        closer_to_original=closer,
    )
