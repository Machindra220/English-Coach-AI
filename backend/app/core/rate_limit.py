"""Small in-memory sliding-window rate limiter (single-process local app)."""

import time
from collections import defaultdict, deque

from app.core.errors import RateLimitExceeded


class SlidingWindowLimiter:
    def __init__(self, limit: int, window_seconds: float = 60.0, message: str = "Too many new sessions. Please wait {retry} seconds and try again."):
        self.limit = limit
        self.window = window_seconds
        self.message = message
        self._hits: dict[str, deque[float]] = defaultdict(deque)

    def check(self, key: str) -> None:
        now = time.monotonic()
        hits = self._hits[key]
        while hits and now - hits[0] > self.window:
            hits.popleft()
        if len(self._hits) > 10_000:  # forget idle keys so memory stays small
            for k in [k for k, v in self._hits.items() if not v and k != key]:
                del self._hits[k]
        if len(hits) >= self.limit:
            retry = int(self.window - (now - hits[0])) + 1
            raise RateLimitExceeded(self.message.format(retry=retry), code="rate_limited")
        hits.append(now)
