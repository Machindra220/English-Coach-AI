"""Checks that a web address found by the AI really answers.

The address comes from outside, so this must not be usable to reach this computer or its network:
only https on the normal port, every address of the host must be public, the connection goes to the
address that was checked (a second DNS answer can't change it), and each redirect is checked again.
Nothing from the page is read, saved or shown.
"""

import asyncio
import ipaddress
import socket
from urllib.parse import urlsplit, urlunsplit

import httpx

MAX_REDIRECTS = 4
_HEADERS = {"User-Agent": "Mozilla/5.0 (compatible; link-check)", "Accept": "text/html,*/*;q=0.8"}


def same_page(url: str) -> str:
    """Form used to compare two addresses: tracking parameters, fragment and final slash don't matter."""
    try:
        p = urlsplit(url.strip())
    except ValueError:
        return ""
    query = "&".join(q for q in p.query.split("&") if q and not q.lower().startswith("utm_"))
    return urlunsplit(("https", (p.hostname or "").lower().removeprefix("www."), p.path.rstrip("/"), query, ""))


def is_plain_https(url: str) -> bool:
    try:
        p = urlsplit(url)
        return p.scheme == "https" and bool(p.hostname) and "." in p.hostname and p.port in (None, 443) and p.username is None and len(url) <= 2000
    except ValueError:
        return False


async def _public_address(host: str) -> str | None:
    infos = await asyncio.get_running_loop().getaddrinfo(host, 443, type=socket.SOCK_STREAM)
    addresses = [i[4][0].split("%")[0] for i in infos]
    if not addresses or not all(_is_public(a) for a in addresses):
        return None
    # IPv4 first: many home networks have no working IPv6.
    return sorted(addresses, key=lambda a: ":" in a)[0]


def _is_public(address: str) -> bool:
    ip = ipaddress.ip_address(address)
    mapped = getattr(ip, "ipv4_mapped", None) or getattr(ip, "sixtofour", None)
    return ip.is_global and not ip.is_multicast and (mapped is None or mapped.is_global)


async def check_link(url: str, *, timeout: float = 8.0, transport: httpx.AsyncBaseTransport | None = None) -> str:
    """"ok", "missing" (the page doesn't exist) or "unknown" (the site didn't let us check)."""
    try:
        async with asyncio.timeout(timeout):
            return await _check(url, transport)
    except (TimeoutError, OSError, httpx.HTTPError, httpx.InvalidURL, UnicodeError, ValueError):
        return "unknown"


async def _check(url: str, transport: httpx.AsyncBaseTransport | None) -> str:
    # trust_env=False: a proxy from the environment would look the name up again, without our check.
    async with httpx.AsyncClient(transport=transport, trust_env=False, follow_redirects=False) as client:
        for _ in range(MAX_REDIRECTS + 1):
            if not is_plain_https(url):
                return "unknown"
            target = httpx.URL(url)
            address = await _public_address(target.host)
            if address is None:
                return "missing"
            request = client.build_request(
                "GET", target.copy_with(host=address), headers={**_HEADERS, "Host": target.host}, extensions={"sni_hostname": target.host}
            )
            response = await client.send(request, stream=True)
            await response.aclose()
            if response.is_redirect:
                url = str(target.join(response.headers.get("location", "")))
                continue
            if response.is_success:
                return "ok"
            return "missing" if response.status_code in (404, 410) else "unknown"
    return "unknown"
