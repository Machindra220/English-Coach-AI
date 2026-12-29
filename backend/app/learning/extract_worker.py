"""Reads one file in its own process: python -m app.learning.extract_worker <kind> <file> <output.json> <max pages> <max characters>

A damaged or hostile file can crash or hang this process without affecting the app; the app ends it
after a time limit. It gets no settings, API keys or database access.
"""

import json
import sys
from pathlib import Path

from app.learning.extractors import ExtractError, NoTextError, extract_file


def main(argv: list[str]) -> int:
    kind, source, target, max_pages, max_chars = argv
    try:
        import resource  # Linux/macOS only: cap memory

        resource.setrlimit(resource.RLIMIT_AS, (2_000_000_000, 2_000_000_000))
    except (ImportError, ValueError, OSError):
        pass
    try:
        result = {"ok": extract_file(Path(source), kind, max_pages=int(max_pages), max_chars=int(max_chars)).to_dict()}
    except NoTextError as exc:
        result = {"no_text": str(exc)}
    except ExtractError as exc:
        result = {"error": str(exc)}
    except (MemoryError, RecursionError):
        result = {"error": "This file is too complex to read."}
    Path(target).write_text(json.dumps(result, ensure_ascii=True), encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
