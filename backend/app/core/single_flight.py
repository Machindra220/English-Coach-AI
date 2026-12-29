"""One paid job at a time per key. Works because the app runs as one process."""

import asyncio
from weakref import WeakValueDictionary

_locks: WeakValueDictionary[tuple, asyncio.Lock] = WeakValueDictionary()


def one_at_a_time(*key) -> asyncio.Lock:
    """The same paid work is done once, also after a double click, in two tabs, or when a slow connection sends a request again."""
    return _locks.setdefault(key, asyncio.Lock())
