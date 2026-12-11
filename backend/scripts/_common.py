"""Shared helpers for the admin commands (run from the backend folder)."""

import asyncio
import getpass
import sys
from collections.abc import Awaitable, Callable
from pathlib import Path
from typing import TypeVar

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.ai_providers.registry import build_registry  # noqa: E402
from app.core.config import Settings, get_settings  # noqa: E402
from app.core.passwords import PasswordPolicyError, check_password_rules  # noqa: E402
from app.db.migrate import upgrade_to_head  # noqa: E402
from app.db.session import Database  # noqa: E402
from app.services.auth_service import AuthService  # noqa: E402

T = TypeVar("T")
PromptFn = Callable[[str], str]


class CommandError(Exception):
    pass


def run_with_auth(settings: Settings | None, fn: Callable[[AuthService], Awaitable[T]]) -> T:
    """Apply migrations (with backup), then run fn with an AuthService on the app database."""
    settings = settings or get_settings()
    upgrade_to_head(settings.resolved_database_url)

    async def go() -> T:
        db = Database(settings.resolved_database_url)
        try:
            async with db.sessionmaker() as session:
                return await fn(AuthService(session, settings, build_registry(settings)))
        finally:
            await db.dispose()

    return asyncio.run(go())


def ask_new_password(prompt: PromptFn = getpass.getpass, *, email: str | None, name: str | None, attempts: int = 3) -> str:
    """Ask twice with hidden typing until the two match and the password passes the rules."""
    for _ in range(attempts):
        first = prompt("New password (typing is hidden): ")
        try:
            check_password_rules(first, email=email, name=name)
        except PasswordPolicyError as exc:
            print(f"  {exc}")
            continue
        if prompt("Type it again: ") != first:
            print("  The two passwords don't match. Try again.")
            continue
        return first
    raise CommandError("No password set.")
