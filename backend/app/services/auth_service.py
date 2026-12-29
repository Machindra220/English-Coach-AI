"""Accounts, login sessions and invite codes.

Login sessions are rows in `auth_sessions`. The browser holds a random 256-bit token in an
HttpOnly cookie; the database stores only its SHA-256 fingerprint. Logging out revokes the row,
so the token stops working immediately.
"""

import asyncio
import hashlib
import logging
import secrets
from dataclasses import dataclass
from datetime import datetime, timedelta

from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai_providers.registry import ProviderRegistry
from app.core.config import Settings
from app.core.errors import AppError, ConflictError, ForbiddenError, RateLimitExceeded
from app.core.single_flight import one_at_a_time
from app.core.passwords import DUMMY_HASH, PasswordPolicyError, check_password_rules, hash_password, needs_rehash, verify_password
from app.core.time import as_utc, utcnow
from app.models import AuthSession, Invite, LoginAttempt, User
from app.schemas.auth import normalize_email
from app.services.settings_service import create_default_settings

log = logging.getLogger("app.auth")

# Refresh last_seen_at at most this often, so every request doesn't write to the database.
_TOUCH_EVERY = timedelta(minutes=5)
INVALID_CREDENTIALS = "Email or password is incorrect."


def fingerprint(secret: str) -> str:
    return hashlib.sha256(secret.encode()).hexdigest()


def new_token() -> str:
    return secrets.token_urlsafe(32)


def new_invite_code() -> str:
    # 4 groups of 5 characters from an unambiguous alphabet: ~100 bits, easy to read out.
    alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
    raw = "".join(secrets.choice(alphabet) for _ in range(20))
    return "-".join(raw[i:i + 5] for i in range(0, 20, 5))


def _normalize_code(code: str) -> str:
    return code.strip().upper().replace(" ", "")


@dataclass
class LoginResult:
    user: User
    token: str
    session: AuthSession


class AuthService:
    def __init__(self, db: AsyncSession, settings: Settings, registry: ProviderRegistry | None = None):
        self.db = db
        self.settings = settings
        self.registry = registry

    # ---- users --------------------------------------------------------------------------
    async def get_user_by_email(self, email: str) -> User | None:
        return (await self.db.execute(select(User).where(User.email == normalize_email(email)))).scalar_one_or_none()

    async def any_login_user(self) -> bool:
        stmt = select(func.count()).select_from(User).where(User.password_hash.is_not(None), User.is_active.is_(True))
        return (await self.db.execute(stmt)).scalar_one() > 0

    async def create_user(self, *, name: str, email: str, password: str) -> User:
        """Create an account with default settings. Caller commits."""
        email = normalize_email(email)
        check_password_rules(password, email=email, name=name)
        if await self.get_user_by_email(email):
            raise ConflictError("An account with this email already exists. Sign in instead.", code="email_taken")
        now = utcnow()
        user = User(
            display_name=name,
            english_level="intermediate",
            email=email,
            password_hash=await asyncio.to_thread(hash_password, password),
            is_active=True,
            password_changed_at=now,
        )
        self.db.add(user)
        await self.db.flush()
        assert self.registry is not None, "registry needed to create default settings"
        await create_default_settings(self.db, self.registry, user.id)
        return user

    async def set_password(self, user: User, password: str) -> None:
        """Set a new password and sign the user out everywhere. Caller commits."""
        check_password_rules(password, email=user.email, name=user.display_name)
        user.password_hash = await asyncio.to_thread(hash_password, password)
        user.password_changed_at = utcnow()
        await self.revoke_all_sessions(user.id)

    async def update_profile(self, user: User, *, name: str) -> User:
        user.display_name = name
        await self.db.commit()
        log.info("profile updated", extra={"user_id": user.id})
        return user

    async def change_password(
        self, user: User, *, current_password: str, new_password: str, session_id: int | None, user_agent: str | None
    ) -> tuple[str, AuthSession]:
        """Check the current password, set the new one, sign out every session and start a fresh one.

        Returns the new session token for this browser. Other devices are signed out.
        """
        ok = bool(user.password_hash) and await asyncio.to_thread(verify_password, user.password_hash, current_password)
        if not ok:
            log.warning("password change: wrong current password", extra={"user_id": user.id})
            raise AppError("Your current password is incorrect.", code="wrong_password", status_code=400)
        if current_password == new_password:
            raise AppError("Choose a new password that is different from your current one.", code="weak_password", status_code=422)
        try:
            check_password_rules(new_password, email=user.email, name=user.display_name)
        except PasswordPolicyError as exc:
            raise AppError(str(exc), code="weak_password", status_code=422) from exc
        remember = False
        if session_id is not None:
            current = await self.db.get(AuthSession, session_id)
            remember = bool(current and current.remember)
        await self.set_password(user, new_password)
        token, session = await self._start_session(user, remember=remember, user_agent=user_agent)
        await self.db.commit()
        log.info("password changed", extra={"user_id": user.id})
        return token, session

    # ---- registration -------------------------------------------------------------------
    async def register(self, *, name: str, email: str, password: str, invite_code: str | None) -> User:
        mode = self.settings.registration_mode
        if mode == "closed":
            raise ForbiddenError("New accounts can't be created here. Ask the person who runs this app.", code="registration_closed")
        try:
            check_password_rules(password, email=email, name=name)
        except PasswordPolicyError as exc:
            raise AppError(str(exc), code="weak_password", status_code=422) from exc
        invite = None
        if mode == "invite":
            invite = await self._valid_invite(invite_code)
            if invite is None:
                log.warning("registration with invalid invite")
                raise AppError("This invite code isn't valid or has expired.", code="invalid_invite", status_code=400)
        # Says "this email is taken" only now, so without a code nobody can find out who has an account.
        user = await self.create_user(name=name, email=email, password=password)
        if invite is not None:
            # Mark used only if still unused (two people racing for one code: one wins).
            res = await self.db.execute(
                update(Invite).where(Invite.id == invite.id, Invite.used_at.is_(None)).values(used_at=utcnow(), used_by_user_id=user.id)
            )
            if res.rowcount != 1:
                await self.db.rollback()
                raise AppError("This invite code isn't valid or has expired.", code="invalid_invite", status_code=400)
        await self.db.commit()
        log.info("account created", extra={"user_id": user.id, "via": mode})
        return user

    async def _valid_invite(self, code: str | None) -> Invite | None:
        if not code:
            return None
        invite = (await self.db.execute(select(Invite).where(Invite.code_hash == fingerprint(_normalize_code(code))))).scalar_one_or_none()
        if invite is None or invite.used_at is not None or as_utc(invite.expires_at) <= utcnow():
            return None
        return invite

    async def create_invite(self, *, days: int = 7, note: str | None = None) -> tuple[str, Invite]:
        code = new_invite_code()
        invite = Invite(code_hash=fingerprint(_normalize_code(code)), note=note, expires_at=utcnow() + timedelta(days=days))
        self.db.add(invite)
        await self.db.commit()
        return code, invite

    # ---- login / logout -----------------------------------------------------------------
    async def login(self, *, email: str, password: str, remember: bool, ip: str, user_agent: str | None) -> LoginResult:
        # One at a time: many guesses sent at the same moment would otherwise all pass the failure count, and each
        # password check needs 64 MB of memory.
        async with one_at_a_time("login"):
            return await self._login(email=normalize_email(email), password=password, remember=remember, ip=ip, user_agent=user_agent)

    async def _login(self, *, email: str, password: str, remember: bool, ip: str, user_agent: str | None) -> LoginResult:
        email_key = fingerprint(email)
        await self._check_throttle(email_key, ip)

        user = await self.get_user_by_email(email)
        # Always run one Argon2 verification so the response time doesn't reveal whether the email exists.
        stored = user.password_hash if user and user.password_hash else DUMMY_HASH
        ok = await asyncio.to_thread(verify_password, stored, password)
        if not (ok and user and user.password_hash and user.is_active):
            self.db.add(LoginAttempt(email_hash=email_key, ip=ip[:64], created_at=utcnow()))
            await self.db.commit()
            log.warning("login failed", extra={"ip": ip, "known_account": user is not None})
            raise AppError(INVALID_CREDENTIALS, code="invalid_credentials", status_code=401)

        if needs_rehash(user.password_hash):
            user.password_hash = await asyncio.to_thread(hash_password, password)
        # A successful login clears this account's failure count.
        await self.db.execute(delete(LoginAttempt).where(LoginAttempt.email_hash == email_key))
        token, session = await self._start_session(user, remember=remember, user_agent=user_agent)
        user.last_login_at = utcnow()
        await self.db.commit()
        log.info("login succeeded", extra={"user_id": user.id, "remember": remember})
        return LoginResult(user=user, token=token, session=session)

    async def start_session_for(self, user: User, *, remember: bool, user_agent: str | None) -> tuple[str, AuthSession]:
        token, session = await self._start_session(user, remember=remember, user_agent=user_agent)
        await self.db.commit()
        return token, session

    async def _start_session(self, user: User, *, remember: bool, user_agent: str | None) -> tuple[str, AuthSession]:
        now = utcnow()
        lifetime = timedelta(days=self.settings.remember_me_days) if remember else timedelta(hours=self.settings.session_hours)
        token = new_token()
        session = AuthSession(
            user_id=user.id,
            token_hash=fingerprint(token),
            remember=remember,
            last_seen_at=now,
            expires_at=now + lifetime,
            user_agent=(user_agent or "")[:200] or None,
        )
        self.db.add(session)
        await self.db.flush()
        return token, session

    async def _check_throttle(self, email_key: str, ip: str) -> None:
        window = timedelta(minutes=self.settings.login_failure_window_minutes)
        since = utcnow() - window
        # Housekeeping: forget failures older than the window.
        await self.db.execute(delete(LoginAttempt).where(LoginAttempt.created_at < since))
        per_account = (
            await self.db.execute(select(func.count()).where(LoginAttempt.email_hash == email_key, LoginAttempt.created_at >= since))
        ).scalar_one()
        per_ip = (await self.db.execute(select(func.count()).where(LoginAttempt.ip == ip[:64], LoginAttempt.created_at >= since))).scalar_one()
        await self.db.commit()
        if per_account >= self.settings.login_max_failures_per_account or per_ip >= self.settings.login_max_failures_per_ip:
            minutes = self.settings.login_failure_window_minutes
            log.warning("login throttled", extra={"ip": ip, "per_account": per_account, "per_ip": per_ip})
            raise RateLimitExceeded(
                f"Too many sign-in attempts. Please wait up to {minutes} minutes and try again.", code="login_throttled"
            )

    async def resolve(self, token: str | None) -> tuple[User, AuthSession] | None:
        """Return the user and session for a cookie token, or None if missing, expired or revoked."""
        if not token or len(token) > 200:
            return None
        row = (
            await self.db.execute(
                select(AuthSession, User)
                .join(User, User.id == AuthSession.user_id)
                .where(AuthSession.token_hash == fingerprint(token))
            )
        ).first()
        if row is None:
            return None
        session, user = row
        now = utcnow()
        if (
            session.revoked_at is not None
            or as_utc(session.expires_at) <= now
            or as_utc(session.last_seen_at) + timedelta(days=self.settings.session_idle_days) <= now
            or not user.is_active
            or not user.password_hash
        ):
            return None
        if now - as_utc(session.last_seen_at) >= _TOUCH_EVERY:
            session.last_seen_at = now
            await self.db.commit()
        return user, session

    async def logout(self, token: str | None) -> int | None:
        if not token:
            return None
        session = (await self.db.execute(select(AuthSession).where(AuthSession.token_hash == fingerprint(token)))).scalar_one_or_none()
        if session is None or session.revoked_at is not None:
            return None
        session.revoked_at = utcnow()
        await self.db.commit()
        log.info("logout", extra={"user_id": session.user_id})
        return session.user_id

    async def revoke_all_sessions(self, user_id: int) -> None:
        await self.db.execute(
            update(AuthSession).where(AuthSession.user_id == user_id, AuthSession.revoked_at.is_(None)).values(revoked_at=utcnow())
        )

    async def prune_sessions(self) -> int:
        """Delete sessions that ended more than a day ago (keeps the table small)."""
        cutoff = utcnow() - timedelta(days=1)
        res = await self.db.execute(
            delete(AuthSession).where((AuthSession.expires_at < cutoff) | (AuthSession.revoked_at < cutoff))
        )
        await self.db.commit()
        return res.rowcount or 0


def session_expiry(session: AuthSession) -> datetime:
    return as_utc(session.expires_at)
