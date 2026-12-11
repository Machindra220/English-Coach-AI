"""Run Alembic migrations programmatically (used at startup, by the admin scripts and in tests)."""

import logging
import sqlite3
from datetime import datetime
from pathlib import Path

from alembic import command
from alembic.config import Config
from alembic.script import ScriptDirectory

from app.core.config import BACKEND_DIR

log = logging.getLogger("app.db")

SQLITE_PREFIX = "sqlite+aiosqlite:///"
KEEP_BACKUPS = 5


def alembic_config(database_url: str) -> Config:
    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    cfg.attributes["database_url"] = database_url
    return cfg


def sqlite_path(database_url: str) -> Path | None:
    if database_url.startswith(SQLITE_PREFIX) and ":memory:" not in database_url:
        return Path(database_url[len(SQLITE_PREFIX):])
    return None


def ensure_sqlite_dir(database_url: str) -> None:
    path = sqlite_path(database_url)
    if path:
        path.parent.mkdir(parents=True, exist_ok=True)


def _current_revision(path: Path) -> str | None:
    con = sqlite3.connect(path)
    try:
        row = con.execute("select version_num from alembic_version").fetchone()
        return row[0] if row else None
    except sqlite3.Error:
        return None
    finally:
        con.close()


def backup_before_migration(database_url: str) -> Path | None:
    """Copy an existing SQLite database to data/backups/ when migrations are about to change it.

    Uses SQLite's online backup API, so the copy is consistent even with WAL files present.
    Keeps the newest KEEP_BACKUPS copies. Returns the backup path, or None when nothing was needed.
    """
    path = sqlite_path(database_url)
    if path is None or not path.exists() or path.stat().st_size == 0:
        return None
    current = _current_revision(path)
    head = ScriptDirectory.from_config(alembic_config(database_url)).get_current_head()
    if current is None or current == head:
        return None
    backups = path.parent / "backups"
    backups.mkdir(parents=True, exist_ok=True)
    target = backups / f"{path.stem}-before-{head}-{datetime.now().strftime('%Y%m%d-%H%M%S')}.db"
    src, dst = sqlite3.connect(path), sqlite3.connect(target)
    try:
        src.backup(dst)
    finally:
        dst.close()
        src.close()
    for old in sorted(backups.glob(f"{path.stem}-before-*.db"))[:-KEEP_BACKUPS]:
        old.unlink(missing_ok=True)
    log.info("database backed up before migration", extra={"backup": target.name, "from_revision": current, "to_revision": head})
    return target


def upgrade_to_head(database_url: str) -> None:
    ensure_sqlite_dir(database_url)
    backup_before_migration(database_url)
    command.upgrade(alembic_config(database_url), "head")
