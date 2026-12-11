"""Authenticated encryption (AES-256-GCM) for API keys stored in the database.

The master key comes from the MASTER_KEY environment variable and is never stored
in the database. Each ciphertext is bound to its owner and provider through the
associated data, so a ciphertext copied to another row fails to decrypt.
"""

import base64
import binascii
import os

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

_VERSION = "v1"


class CryptoError(Exception):
    pass


def generate_master_key() -> str:
    return base64.urlsafe_b64encode(os.urandom(32)).decode()


def _load_key(master_key: str) -> bytes:
    if not master_key:
        raise CryptoError("MASTER_KEY is not set. Run `python -m scripts.init_env` in the backend folder.")
    try:
        key = base64.urlsafe_b64decode(master_key.encode())
    except (binascii.Error, ValueError) as exc:
        raise CryptoError("MASTER_KEY is not valid base64.") from exc
    if len(key) != 32:
        raise CryptoError("MASTER_KEY must decode to 32 bytes.")
    return key


class SecretBox:
    def __init__(self, master_key: str):
        self._aead = AESGCM(_load_key(master_key))

    def encrypt(self, plaintext: str, context: str) -> str:
        nonce = os.urandom(12)
        ct = self._aead.encrypt(nonce, plaintext.encode(), context.encode())
        return f"{_VERSION}:{base64.urlsafe_b64encode(nonce + ct).decode()}"

    def decrypt(self, token: str, context: str) -> str:
        try:
            version, data = token.split(":", 1)
            if version != _VERSION:
                raise CryptoError(f"Unsupported ciphertext version {version!r}")
            raw = base64.urlsafe_b64decode(data.encode())
            return self._aead.decrypt(raw[:12], raw[12:], context.encode()).decode()
        except (InvalidTag, ValueError, binascii.Error) as exc:
            raise CryptoError("Stored key could not be decrypted (wrong MASTER_KEY or tampered data).") from exc


def key_hint(api_key: str) -> str:
    return f"…{api_key[-4:]}" if len(api_key) >= 8 else "…"


def derive_key(master_key: str, purpose: str) -> bytes:
    """A separate 32-byte key for another purpose (e.g. CSRF tokens), derived from MASTER_KEY
    with HKDF, so one secret in .env serves several uses without reusing the same key."""
    return HKDF(algorithm=hashes.SHA256(), length=32, salt=None, info=f"english-coach:{purpose}".encode()).derive(
        _load_key(master_key)
    )
