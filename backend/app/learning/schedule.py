"""When to revise. Plain rules, no AI."""

from datetime import datetime, timedelta

# Quiz results in percent.
GOOD = 80
WEAK = 60
OPEN_KINDS = {"short", "explain", "scenario", "practical"}


def next_stage(stage: int | None, result: str) -> int:
    """again: start over | hard: the same interval once more | easy: the next, longer interval."""
    if result == "again":
        return 1
    return max(stage or 0, 1) if result == "hard" else (stage or 0) + 1


def due_after(stage: int, now: datetime, days: list[int]) -> datetime:
    # A few hours early, so something reviewed in the evening is ready the next time you study in the morning.
    return now + timedelta(days=days[min(stage, len(days)) - 1]) - timedelta(hours=8)


def quiz_result(score: float) -> str:
    return "easy" if score >= GOOD else "hard" if score >= WEAK else "again"
