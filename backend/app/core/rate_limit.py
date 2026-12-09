"""Small in-memory sliding-window rate limiter (single-process local app)."""

import time
from collections import defaultdict, deque

from app.core.errors import RateLimitExceeded


class SlidingWindowLimiter:
    def __init__(self, limit: int, window_seconds: float = 60.0):
        self.limit = limit
        self.window = window_seconds
        self._hits: dict[str, deque[float]] = defaultdict(deque)

    def check(self, key: str) -> None:
        now = time.monotonic()
        hits = self._hits[key]
        while hits and now - hits[0] > self.window:
            hits.popleft()
        if len(hits) >= self.limit:
            retry = int(self.window - (now - hits[0])) + 1
            raise RateLimitExceeded(
                f"Too many new sessions. Please wait {retry} seconds and try again.", code="rate_limited"
            )
        hits.append(now)
