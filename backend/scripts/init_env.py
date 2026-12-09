"""Create backend/.env from .env.example with a freshly generated MASTER_KEY.

Usage (from the backend folder):  python -m scripts.init_env
Does nothing if .env already exists, so it never overwrites your master key.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.crypto import generate_master_key  # noqa: E402

BACKEND = Path(__file__).resolve().parents[1]


def main() -> int:
    env = BACKEND / ".env"
    if env.exists():
        print(".env already exists; leaving it unchanged.")
        return 0
    template = (BACKEND / ".env.example").read_text(encoding="utf-8")
    content = template.replace("MASTER_KEY=\n", f"MASTER_KEY={generate_master_key()}\n", 1)
    env.write_text(content, encoding="utf-8")
    print("Created backend/.env with a new MASTER_KEY. Keep this file private and out of git.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
