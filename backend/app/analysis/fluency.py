"""Measured fluency indicators.

These are computed from the transcript and from voice-activity timings captured
during the session, not guessed by an AI model. Each indicator states what it
measures so the learner can trust the numbers.
"""

import re
from dataclasses import asdict, dataclass

_WORD = re.compile(r"[A-Za-z]+(?:'[A-Za-z]+)?|\d+")
# Conservative list: only words that are almost always fillers in learner speech.
_SINGLE_FILLERS = {"um", "umm", "uh", "uhh", "er", "erm", "ah", "hmm", "mm"}
_PHRASE_FILLERS = ["you know", "i mean", "kind of", "sort of", "basically", "actually"]


@dataclass
class FluencyMetrics:
    turns: int
    total_words: int
    avg_words_per_turn: float
    longest_turn_words: int
    filler_count: int
    fillers_per_100_words: float
    repeated_word_count: int
    speaking_seconds: float | None
    words_per_minute: float | None
    # Share of the learner's turns with a speaking time measurement.
    timing_coverage: float

    def as_dict(self) -> dict:
        return asdict(self)


def words(text: str) -> list[str]:
    return [w.lower() for w in _WORD.findall(text)]


def compute_metrics(turns: list[tuple[str, int | None]]) -> FluencyMetrics:
    """`turns`: the learner's utterances as (text, speech_ms or None)."""
    counts = []
    fillers = 0
    repeats = 0
    timed_words = 0
    timed_ms = 0
    timed_turns = 0
    for text, speech_ms in turns:
        ws = words(text)
        counts.append(len(ws))
        fillers += sum(1 for w in ws if w in _SINGLE_FILLERS)
        lowered = " " + " ".join(ws) + " "
        fillers += sum(lowered.count(f" {p} ") for p in _PHRASE_FILLERS)
        repeats += sum(1 for a, b in zip(ws, ws[1:]) if a == b and a not in {"very", "so", "bye", "no", "yes"})
        # Ignore implausible timings (e.g. VAD caught background noise).
        if speech_ms and speech_ms >= 500 and ws:
            timed_words += len(ws)
            timed_ms += speech_ms
            timed_turns += 1
    total = sum(counts)
    n = len(turns)
    wpm = round(timed_words / (timed_ms / 60000), 1) if timed_ms >= 5000 else None
    return FluencyMetrics(
        turns=n,
        total_words=total,
        avg_words_per_turn=round(total / n, 1) if n else 0.0,
        longest_turn_words=max(counts, default=0),
        filler_count=fillers,
        fillers_per_100_words=round(100 * fillers / total, 1) if total else 0.0,
        repeated_word_count=repeats,
        speaking_seconds=round(timed_ms / 1000, 1) if timed_ms else None,
        words_per_minute=wpm,
        timing_coverage=round(timed_turns / n, 2) if n else 0.0,
    )


def _band(value: float, poor: float, good: float) -> float:
    """Linear 0..100 between `poor` and `good` (works for either direction)."""
    if good == poor:
        return 100.0
    t = (value - poor) / (good - poor)
    return max(0.0, min(100.0, 100.0 * t))


def fluency_score(m: FluencyMetrics) -> tuple[int | None, list[str]]:
    """Score 0-100 from measured indicators. Returns (score, components used)."""
    if m.turns == 0 or m.total_words == 0:
        return None, []
    parts: list[tuple[float, str]] = [
        # Answer length: 3 words per turn is very short, 15+ is a full answer.
        (_band(m.avg_words_per_turn, 3, 15), "average answer length"),
        # Fillers: 0-2 per 100 words is natural; 12+ is heavy.
        (_band(m.fillers_per_100_words, 12, 2), "filler words"),
        # Stutter-like repeats per 100 words.
        (_band(100 * m.repeated_word_count / m.total_words, 6, 0.5), "repeated words"),
    ]
    if m.words_per_minute is not None and m.timing_coverage >= 0.5:
        # Conversational English is roughly 120-160 wpm; under 60 is halting.
        wpm = m.words_per_minute
        rate = _band(wpm, 60, 120) if wpm <= 160 else _band(wpm, 220, 160)
        parts.append((rate, "speaking rate"))
    score = round(sum(p for p, _ in parts) / len(parts))
    return score, [name for _, name in parts]
