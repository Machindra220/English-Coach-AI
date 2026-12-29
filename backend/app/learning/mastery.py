"""How well a topic is understood, and when numbers may be called a trend. Plain rules, no AI."""

from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date

from app.learning.schedule import GOOD, OPEN_KINDS, WEAK

LEVELS = ("not_started", "learning", "needs_practice", "developing", "proficient", "strong")
# Fewer results than this say nothing about a direction.
TREND_RESULTS, TREND_DAYS = 5, 3


@dataclass(frozen=True)
class Result:
    """One checked result. `item` is the question, task or explanation it belongs to."""

    kind: str  # quiz | task | explanation
    item: int
    day: date
    score: int
    own_words: bool = False
    # The learner had seen a complete answer before.
    after_answer: bool = False


@dataclass(frozen=True)
class Understanding:
    level: str
    average: int | None
    results: int  # how many results the average is made of


def countable(results: Iterable[Result]) -> list[Result]:
    """Without repeats on the same day after the answer was shown, in the order they were made."""
    out: list[Result] = []
    seen: set[tuple[int, date]] = set()
    explained: set[date] = set()
    for r in results:
        if r.kind == "quiz":
            if (r.item, r.day) in seen:
                continue
            seen.add((r.item, r.day))
        elif r.after_answer and (r.kind == "task" or r.day in explained):
            continue
        if r.kind == "explanation":
            explained.add(r.day)
        out.append(r)
    return out


def understanding(studied: bool, results: Iterable[Result]) -> Understanding:
    """The level from all evidence. One result alone never gives more than "learning"."""
    every = countable(results)
    # The last answer to each question, the last review of each task and the last explanation
    latest = {(r.kind, 0 if r.kind == "explanation" else r.item): r for r in every}.values()
    if not latest:
        return Understanding("learning" if studied else "not_started", None, 0)
    average = round(sum(r.score for r in latest) / len(latest))
    explained = sum(r.kind == "explanation" for r in every)
    if not (len(latest) >= 3 or (explained and (len(latest) >= 2 or explained >= 2))):
        return Understanding("learning", average, len(latest))
    level = "needs_practice" if average < WEAK else "developing"
    if average >= GOOD and len(latest) >= 5 and len({r.kind for r in latest}) >= 2:
        level = "proficient"
        if len({r.day for r in every if r.own_words and r.score >= WEAK}) >= 2:
            level = "strong"
    return Understanding(level, average, len(latest))


def before_last_day(results: list[Result]) -> list[Result]:
    last = max((r.day for r in results), default=None)
    return [r for r in results if r.day != last]


def is_trend(days: Iterable[date]) -> bool:
    days = list(days)
    return len(days) >= TREND_RESULTS and len(set(days)) >= TREND_DAYS


def own_words(kind: str, answer: str | None) -> bool:
    return kind in OPEN_KINDS and answer is not None


def task_score(criteria: list[dict]) -> int | None:
    """From the mentor's review: met counts fully, partly counts half."""
    if not criteria:
        return None
    return round(100 * sum({"yes": 1.0, "partly": 0.5}.get(c.get("result", ""), 0.0) for c in criteria) / len(criteria))
