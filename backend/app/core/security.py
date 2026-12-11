"""Session cookie handling and request-level protections.

Cookie choices (see docs/AUTHENTICATION_ARCHITECTURE.md):
- HttpOnly: page JavaScript can't read the token (limits damage from XSS).
- SameSite=Lax (default): the browser doesn't send it on cross-site POSTs (CSRF defence).
- Secure: COOKIE_SECURE=auto sets it whenever the browser is on HTTPS (Cloudflare tunnel,
  production) and leaves it off on plain http://localhost, where browsers like Safari would drop it.
- In production the name gets the __Host- prefix: the browser then insists on Secure, Path=/
  and no Domain, so subdomains can't set or read it.
"""

import base64
import hashlib
import hmac
import logging
from urllib.parse import urlsplit

from fastapi import Request, Response
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import JSONResponse

from app.core.config import Settings
from app.core.errors import RateLimitExceeded
from app.models import AuthSession

UNSAFE_METHODS = {"POST", "PUT", "PATCH", "DELETE"}
CSRF_HEADER = "x-csrf-token"
# Sign-in and sign-up create the session, so there is no token yet; the Origin check covers them.
CSRF_EXEMPT = {"/api/auth/login", "/api/auth/register"}

log = logging.getLogger("app.security")


def csrf_token_for(session_token: str, key: bytes) -> str:
    """The CSRF token for a session: an HMAC of the session token.

    Only pages of this app learn it (it is returned by /api/auth/me and the sign-in calls, and kept
    in memory by the frontend). Another website can make the browser send the cookie, but it can't
    read the token, so its forged requests fail. Nothing extra is stored in the database.
    """
    digest = hmac.new(key, f"csrf:{session_token}".encode(), hashlib.sha256).digest()
    return base64.urlsafe_b64encode(digest).decode().rstrip("=")


def cookie_name(settings: Settings) -> str:
    return "__Host-ec_session" if settings.is_production else "ec_session"


def browser_uses_https(request: Request) -> bool:
    """True when the browser's own connection is HTTPS.

    request.url.scheme already honours X-Forwarded-Proto from trusted local proxies (uvicorn's
    proxy-headers default trusts 127.0.0.1: the Vite proxy in dev, Caddy in production).
    The Origin header, set by the browser itself, covers proxies that don't pass the scheme on.
    """
    if request.url.scheme == "https":
        return True
    origin = request.headers.get("origin", "")
    return origin.startswith("https://")


def cookie_secure(request: Request, settings: Settings) -> bool:
    if settings.cookie_secure == "true" or settings.is_production:
        return True
    if settings.cookie_secure == "false":
        return False
    return browser_uses_https(request)


def set_session_cookie(response: Response, request: Request, settings: Settings, token: str, session: AuthSession) -> None:
    response.set_cookie(
        cookie_name(settings),
        token,
        # Without "Remember me" it is a browser-session cookie (gone when the browser closes);
        # the server also ends it after SESSION_HOURS.
        max_age=settings.remember_me_days * 86400 if session.remember else None,
        path="/",
        httponly=True,
        secure=cookie_secure(request, settings),
        samesite=settings.cookie_samesite,
    )


def clear_session_cookie(response: Response, request: Request, settings: Settings) -> None:
    response.delete_cookie(
        cookie_name(settings),
        path="/",
        httponly=True,
        secure=cookie_secure(request, settings),
        samesite=settings.cookie_samesite,
    )


def read_session_token(request: Request, settings: Settings) -> str | None:
    return request.cookies.get(cookie_name(settings))


def _origin_allowed(origin: str, request: Request, settings: Settings) -> bool:
    if origin in settings.cors_origin_list:
        return True
    # Same origin: the page's address matches the host the browser sent this request to.
    # Works on localhost, through the Vite proxy and the Cloudflare tunnel, and behind Caddy.
    parts = urlsplit(origin)
    host = request.headers.get("host", "")
    return bool(parts.scheme in ("http", "https") and parts.netloc and parts.netloc.lower() == host.lower())


def _blocked(code: str, message: str) -> JSONResponse:
    return JSONResponse(status_code=403, content={"error": {"code": code, "message": message}})


class SameOriginMiddleware(BaseHTTPMiddleware):
    """CSRF protection for state-changing API requests (POST/PUT/PATCH/DELETE under /api/).

    1. Origin / Sec-Fetch-Site: browsers send these on such requests; another website's origin is
       blocked. Requests without them come from non-browser tools, which have no user cookies.
    2. CSRF token: when a session cookie is present, the X-CSRF-Token header must match the token
       derived from that cookie (see csrf_token_for).
    Also marks every API response Cache-Control: no-store.
    """

    def __init__(self, app, settings: Settings):
        super().__init__(app)
        self.settings = settings

    async def dispatch(self, request: Request, call_next):
        path = request.url.path
        if request.method in UNSAFE_METHODS and path.startswith("/api/"):
            site = request.headers.get("sec-fetch-site")
            origin = request.headers.get("origin")
            if site == "cross-site" or (origin is not None and not _origin_allowed(origin, request, self.settings)):
                log.warning("cross-site request blocked", extra={"path": path, "origin": origin, "sec_fetch_site": site})
                return _blocked("cross_site_blocked", "This request came from another website and was blocked.")
            limiter = getattr(request.app.state, "write_limiter", None)
            if limiter is not None:
                client = request.client.host if request.client else "unknown"
                try:
                    limiter.check(f"write:{client}")
                except RateLimitExceeded as exc:
                    log.warning("write rate limit hit", extra={"path": path, "ip": client})
                    return JSONResponse(status_code=429, content={"error": {"code": exc.code, "message": exc.message}})
            token = read_session_token(request, self.settings)
            if token and path not in CSRF_EXEMPT:
                expected = csrf_token_for(token, request.app.state.csrf_key)
                sent = request.headers.get(CSRF_HEADER, "")
                if not hmac.compare_digest(sent.encode(), expected.encode()):
                    log.warning("csrf token missing or wrong", extra={"path": path, "sent": bool(sent)})
                    return _blocked("csrf_failed", "Your page is out of date. Please reload it and try again.")
        response = await call_next(request)
        if path.startswith("/api/") and "cache-control" not in response.headers:
            # Personal data must not be kept in the browser cache (e.g. shown again with Back after logout).
            response.headers["Cache-Control"] = "no-store"
        return response
