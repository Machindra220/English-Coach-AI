"""Request-level hardening: security headers and request size limits (plain ASGI middleware)."""

import json
import logging
import re

from starlette.middleware.gzip import GZipMiddleware

from app.core.config import Settings

log = logging.getLogger("app.security")

_PRACTICE_UPLOAD = re.compile(r"^/api/(practice/items/\d+/attempts|learning/voice/sessions/\d+/clips)$")
_LEARNING_UPLOAD = re.compile(r"^/api/learning/collections/\d+/files$")
# Sign-in; starting or reconnecting a voice session; spoken audio.
_NOT_COMPRESSED = re.compile(r"^/api/(auth(/|$)|sessions$|sessions/\d+/reconnect$|.*/(speech|audio)$)")
DRAIN_BYTES = 60_000_000
_DOCS_PATHS = ("/docs", "/redoc", "/openapi.json")


class CompressionMiddleware:
    """Sends JSON compressed (usually a quarter to a tenth of the size), which matters on slow connections.

    Sign-in answers carry the CSRF token and voice-session answers a short-lived credential. Those stay
    uncompressed, so their size can never give away anything about the secret in them (BREACH). Audio is compressed already.
    """

    def __init__(self, app, minimum_size: int = 1000):
        self.app = app
        self.compressed = GZipMiddleware(app, minimum_size=minimum_size, compresslevel=5)

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http" and not _NOT_COMPRESSED.match(scope.get("path", "")):
            return await self.compressed(scope, receive, send)
        await self.app(scope, receive, send)


class SecurityHeadersMiddleware:
    """Adds security headers to every backend response.

    The backend only serves JSON (and audio), so its policy can be very strict: nothing may load
    from an API response, and it may not be framed. The web page's own policy (which must allow
    voice, camera and MediaPipe) is set by whoever serves the frontend: Vite in development
    (frontend/securityHeaders.ts) and Caddy in production.
    """

    def __init__(self, app, settings: Settings):
        self.app = app
        self.settings = settings

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        path = scope.get("path", "")
        https = scope.get("scheme") == "https"

        async def send_with_headers(message):
            if message["type"] == "http.response.start":
                headers = [(k, v) for k, v in message.get("headers", []) if k.lower() != b"server"]
                headers += [
                    (b"x-content-type-options", b"nosniff"),
                    (b"referrer-policy", b"no-referrer"),
                    (b"x-frame-options", b"DENY"),
                    (b"cross-origin-resource-policy", b"same-origin"),
                ]
                if not path.startswith(_DOCS_PATHS):  # Swagger UI (development only) needs scripts
                    headers.append((b"content-security-policy", b"default-src 'none'; frame-ancestors 'none'; base-uri 'none'"))
                if self.settings.is_production and https:
                    headers.append((b"strict-transport-security", b"max-age=31536000; includeSubDomains"))
                message["headers"] = headers
            await send(message)

        await self.app(scope, receive, send_with_headers)


class BodySizeLimitMiddleware:
    """Rejects request bodies over the limit with 413, before the app reads them all.

    MAX_REQUEST_BYTES (1 MB) for normal API calls; practice recordings may be up to
    MAX_PRACTICE_AUDIO_BYTES and learning material up to LEARNING_MAX_FILE_BYTES. Checks Content-Length first and also counts streamed bytes.
    """

    def __init__(self, app, settings: Settings):
        self.app = app
        self.settings = settings

    def _limit(self, path: str) -> int:
        if _PRACTICE_UPLOAD.match(path):
            return self.settings.max_practice_audio_bytes + 64_000
        if _LEARNING_UPLOAD.match(path):
            return self.settings.learning_max_file_bytes + 64_000
        return self.settings.max_request_bytes

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope.get("method") in ("GET", "HEAD", "OPTIONS"):
            return await self.app(scope, receive, send)
        limit = self._limit(scope.get("path", ""))
        for key, value in scope.get("headers", []):
            if key == b"content-length":
                try:
                    if int(value) > limit:
                        await self._drain(receive)
                        return await self._reject(send, scope)
                except ValueError:
                    pass
        received = 0
        started = False
        rejected = False

        async def counting_receive():
            nonlocal received, rejected
            if rejected:
                return {"type": "http.disconnect"}
            message = await receive()
            if message["type"] == "http.request":
                received += len(message.get("body", b""))
                if received > limit:
                    # Answer 413 now and tell the app the client went away, so it stops reading.
                    rejected = True
                    if not started:
                        await self._reject(send, scope)
                    return {"type": "http.disconnect"}
            return message

        async def tracking_send(message):
            nonlocal started
            if rejected:
                return  # we already answered 413
            if message["type"] == "http.response.start":
                started = True
            await send(message)

        await self.app(scope, counting_receive, tracking_send)

    async def _drain(self, receive):
        """Throws the body away before answering. Otherwise the connection breaks while the browser is still sending,
        and the learner sees "no connection" instead of "too large"."""
        seen = 0
        while seen < DRAIN_BYTES:
            message = await receive()
            seen += len(message.get("body", b""))
            if message["type"] != "http.request" or not message.get("more_body"):
                return

    async def _reject(self, send, scope):
        log.warning("request body too large", extra={"path": scope.get("path")})
        body = json.dumps({"error": {"code": "payload_too_large", "message": "This request is too large."}}).encode()
        await send({"type": "http.response.start", "status": 413, "headers": [(b"content-type", b"application/json"), (b"content-length", str(len(body)).encode())]})
        await send({"type": "http.response.body", "body": body})
