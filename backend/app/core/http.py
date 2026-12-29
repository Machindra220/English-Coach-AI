"""Shared HTTP client with timeouts and retry for transient failures."""

import asyncio
import logging
import random

import httpx

log = logging.getLogger("app.http")

RETRYABLE_STATUS = {429, 500, 502, 503, 504}


async def request_with_retry(
    client: httpx.AsyncClient,
    method: str,
    url: str,
    *,
    max_retries: int,
    retry_on_429: bool = True,
    resend_after_timeout: bool = True,
    **kwargs,
) -> httpx.Response:
    """Retry on network errors and 5xx (and 429 unless it's a quota error).

    resend_after_timeout=False: a request the provider received but answered too slowly is not sent
    again. The provider may still finish (and bill) the first one, so resending can cost twice.

    Never logs headers or bodies, so credentials can't leak through here.
    """
    attempt = 0
    while True:
        response: httpx.Response | None = None
        try:
            response = await client.request(method, url, **kwargs)
        except (httpx.TimeoutException, httpx.NetworkError) as exc:
            if attempt >= max_retries or (isinstance(exc, httpx.ReadTimeout) and not resend_after_timeout):
                raise
            log.warning(
                "transient network error, retrying",
                extra={"url": url, "attempt": attempt + 1, "error": type(exc).__name__},
            )
        else:
            retryable = response.status_code in RETRYABLE_STATUS
            if response.status_code == 429 and (not retry_on_429 or _is_quota_error(response)):
                retryable = False
            if not retryable or attempt >= max_retries:
                return response
            log.warning(
                "transient provider status, retrying",
                extra={"url": url, "status": response.status_code, "attempt": attempt + 1},
            )
        attempt += 1
        delay = _retry_after(response) or (0.5 * 2 ** (attempt - 1) + random.uniform(0, 0.25))
        await asyncio.sleep(min(delay, 8.0))


def _retry_after(response: httpx.Response | None) -> float | None:
    if response is None:
        return None
    value = response.headers.get("retry-after")
    try:
        return float(value) if value else None
    except ValueError:
        return None


def _is_quota_error(response: httpx.Response) -> bool:
    try:
        return response.json().get("error", {}).get("code") == "insufficient_quota"
    except Exception:
        return False
