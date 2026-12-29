"""Application error types and their HTTP mapping."""

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse


class AppError(Exception):
    status_code = 400
    code = "app_error"

    def __init__(self, message: str, *, code: str | None = None, status_code: int | None = None):
        super().__init__(message)
        self.message = message
        if code:
            self.code = code
        if status_code:
            self.status_code = status_code


class NotFoundError(AppError):
    status_code = 404
    code = "not_found"


class ConflictError(AppError):
    status_code = 409
    code = "conflict"


class ConfigurationError(AppError):
    status_code = 400
    code = "not_configured"


class AuthenticationError(AppError):
    status_code = 401
    code = "not_authenticated"


class ForbiddenError(AppError):
    status_code = 403
    code = "forbidden"


class RateLimitExceeded(AppError):
    status_code = 429
    code = "rate_limited"


def register_error_handlers(app: FastAPI) -> None:
    import logging

    from fastapi.exceptions import RequestValidationError
    from starlette.exceptions import HTTPException as StarletteHTTPException

    from app.ai_providers.base import ProviderError

    log = logging.getLogger("app.errors")

    @app.exception_handler(AppError)
    async def _app_error(_: Request, exc: AppError) -> JSONResponse:
        return JSONResponse(
            status_code=exc.status_code,
            content={"error": {"code": exc.code, "message": exc.message}},
        )

    @app.exception_handler(ProviderError)
    async def _provider_error(_: Request, exc: ProviderError) -> JSONResponse:
        log.warning("provider error", extra={"code": exc.code, "provider": exc.provider})
        return JSONResponse(
            status_code=exc.http_status,
            content={"error": {"code": exc.code, "message": exc.message, "provider": exc.provider}},
        )

    @app.exception_handler(RateLimitExceeded)
    async def _rate_limited(request: Request, exc: RateLimitExceeded) -> JSONResponse:
        log.warning("rate limit hit", extra={"path": request.url.path, "code": exc.code})
        return JSONResponse(status_code=429, content={"error": {"code": exc.code, "message": exc.message}})

    @app.exception_handler(RequestValidationError)
    async def _validation(_: Request, exc: RequestValidationError) -> JSONResponse:
        # Never echo the submitted values back (they may contain a password or an API key).
        fields = [
            {"field": ".".join(str(p) for p in e.get("loc", ()) if p not in ("body", "query", "path")), "message": e.get("msg", "Invalid value")}
            for e in exc.errors()
        ]
        first = fields[0] if fields else {"field": "", "message": "Invalid request."}
        message = first["message"].removeprefix("Value error, ")
        return JSONResponse(status_code=422, content={"error": {"code": "validation_error", "message": message, "fields": fields}})

    @app.exception_handler(StarletteHTTPException)
    async def _http(_: Request, exc: StarletteHTTPException) -> JSONResponse:
        codes = {404: "not_found", 405: "method_not_allowed"}
        message = {404: "Not found.", 405: "Method not allowed."}.get(exc.status_code, "Request failed.")
        return JSONResponse(
            status_code=exc.status_code,
            content={"error": {"code": codes.get(exc.status_code, "http_error"), "message": message}},
            headers=getattr(exc, "headers", None),
        )

    @app.exception_handler(OverflowError)
    async def _too_large_id(_: Request, exc: OverflowError) -> JSONResponse:
        # An id in the address that is larger than any the database can hold.
        return JSONResponse(status_code=404, content={"error": {"code": "not_found", "message": "Not found."}})

    @app.exception_handler(Exception)
    async def _unhandled(_: Request, exc: Exception) -> JSONResponse:
        log.exception("unhandled error")
        return JSONResponse(
            status_code=500,
            content={"error": {"code": "internal_error", "message": "Something went wrong on the server."}},
        )
