"""Runs extract_worker in a separate process, with a time limit."""

import json
import os
import subprocess
import sys
import tempfile
import threading
from pathlib import Path

from app.core.config import BACKEND_DIR
from app.learning.extractors import Extracted, ExtractError, NoTextError

_running: set[subprocess.Popen] = set()
_lock = threading.Lock()

# Only what Python itself needs to start; nothing from this app's configuration.
_ENV_KEYS = ("PATH", "SYSTEMROOT", "SYSTEMDRIVE", "WINDIR", "TEMP", "TMP", "TMPDIR", "HOME", "USERPROFILE", "LANG", "LD_LIBRARY_PATH")


def extract_in_process(path: Path, kind: str, *, max_pages: int, max_chars: int, timeout: float) -> Extracted:
    """Blocking: call with asyncio.to_thread."""
    env = {k: v for k, v in os.environ.items() if k.upper() in _ENV_KEYS} | {"PYTHONIOENCODING": "utf-8"}
    with tempfile.TemporaryDirectory(prefix="learning-") as tmp:
        target = Path(tmp) / "result.json"
        process = subprocess.Popen(
            [sys.executable, "-m", "app.learning.extract_worker", kind, str(path), str(target), str(max_pages), str(max_chars)],
            cwd=BACKEND_DIR,
            env=env,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        with _lock:
            _running.add(process)
        try:
            process.wait(timeout)
        except subprocess.TimeoutExpired:
            raise ExtractError("This file took too long to read, so it was stopped. Try a smaller file.") from None
        finally:
            if process.poll() is None:
                process.kill()
                process.wait()
            with _lock:
                _running.discard(process)
        if not target.exists():
            raise ExtractError("This file could not be read.")
        result = json.loads(target.read_text(encoding="utf-8"))
    if "no_text" in result:
        raise NoTextError(result["no_text"])
    if "error" in result:
        raise ExtractError(result["error"])
    return Extracted.from_dict(result["ok"])


def stop_all() -> None:
    """End running readers when the app shuts down (the job starts again at the next start)."""
    with _lock:
        for process in _running:
            process.kill()
