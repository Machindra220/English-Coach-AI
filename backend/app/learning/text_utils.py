"""Small helpers shared by the ingestion steps. No AI calls, no settings, no database."""

import hashlib
import math
import re

# API keys, tokens and private keys that people leave in files by accident. Pattern matching can't
# find every secret; files that usually hold secrets (.env, *.pem, ...) are skipped altogether.
_SECRETS = [
    re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----.*?(?:-----END [A-Z ]*PRIVATE KEY-----|\Z)", re.S),
    re.compile(r"\bsk-(?:proj-|ant-|svcacct-)?[A-Za-z0-9_\-]{20,}"),
    re.compile(r"\bAIza[0-9A-Za-z_\-]{30,}"),
    re.compile(r"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b"),
    re.compile(r"\bgh[pousr]_[A-Za-z0-9]{30,}\b"),
    re.compile(r"\bgithub_pat_[A-Za-z0-9_]{30,}\b"),
    re.compile(r"\bglpat-[A-Za-z0-9_\-]{20,}"),
    re.compile(r"\bxox[abprs]-[A-Za-z0-9\-]{10,}"),
    re.compile(r"\beyJ[A-Za-z0-9_\-]{10,}\.eyJ[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}"),
]
# password = "..." / api_key: '...' with a literal, quoted value. Short values and obvious placeholders stay readable.
_ASSIGNED = re.compile(
    r"""(?i)\b([\w.\-]{0,40}(?:password|passwd|secret|api[_-]?key|access[_-]?key|auth[_-]?token|access[_-]?token)["']?\s{0,5}[:=]\s{0,5})(["'])([^"'\s]{12,200})\2"""
)
_PLACEHOLDER = re.compile(r"(?i)your|example|change|placeholder|xxxx|\.\.\.|<|\$\{|\{\{|dummy|sample")
MASK = "[SECRET REMOVED]"


def mask_secrets(text: str) -> tuple[str, int]:
    count = 0
    for pattern in _SECRETS:
        text, n = pattern.subn(MASK, text)
        count += n

    def assigned(m: re.Match) -> str:
        nonlocal count
        if _PLACEHOLDER.search(m.group(3)):
            return m.group(0)
        count += 1
        return f"{m.group(1)}{m.group(2)}{MASK}{m.group(2)}"

    return _ASSIGNED.sub(assigned, text), count


def estimate_tokens(text: str) -> int:
    """Rough size used only to stay inside our own limits (about 4 characters per English token,
    fewer for other scripts). Real usage always comes from the provider."""
    ascii_chars = sum(1 for c in text if ord(c) < 128)
    return max(1, math.ceil(ascii_chars / 4 + (len(text) - ascii_chars) / 1.5))


def sha256(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8", "surrogatepass")).hexdigest()


def clean_text(text: str) -> str:
    """Drops control characters (except tab and newline) and characters that can't be stored."""
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    text = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]", "", text)
    return text.encode("utf-8", "ignore").decode("utf-8")


def decode_text(data: bytes) -> str | None:
    """Text file contents, or None when it isn't text."""
    if data[:2] in (b"\xff\xfe", b"\xfe\xff"):
        try:
            return data.decode("utf-16")
        except UnicodeDecodeError:
            return None
    if b"\x00" in data:
        return None
    try:
        return data.decode("utf-8-sig")
    except UnicodeDecodeError:
        return data.decode("cp1252", "replace")


def passage_label(c) -> str:
    place = ""
    if c.page_start:
        place = f", page {c.page_start}" if c.page_end in (None, c.page_start) else f", pages {c.page_start}-{c.page_end}"
    elif c.line_start:
        place = f", lines {c.line_start}-{c.line_end}" if c.line_end and c.line_end != c.line_start else f", line {c.line_start}"
    return " ".join(c.heading.split()) + place


def excerpt(text: str) -> str:
    text = " ".join(text.split())
    return text if len(text) <= 240 else text[:240].rsplit(" ", 1)[0] + " …"
