import json
import logging

import pytest

from app.core.crypto import CryptoError, SecretBox, generate_master_key, key_hint
from app.core.logging import JsonFormatter, redact


def test_encrypt_round_trip():
    box = SecretBox(generate_master_key())
    token = box.encrypt("sk-secret-value-123456", "user:1:provider:openai")
    assert "sk-secret" not in token
    assert box.decrypt(token, "user:1:provider:openai") == "sk-secret-value-123456"


def test_ciphertext_bound_to_context():
    box = SecretBox(generate_master_key())
    token = box.encrypt("sk-secret-value-123456", "user:1:provider:openai")
    with pytest.raises(CryptoError):
        box.decrypt(token, "user:2:provider:openai")


def test_tampering_detected():
    box = SecretBox(generate_master_key())
    token = box.encrypt("sk-secret-value-123456", "ctx")
    tampered = token[:-4] + ("AAAA" if not token.endswith("AAAA") else "BBBB")
    with pytest.raises(CryptoError):
        box.decrypt(tampered, "ctx")


def test_wrong_master_key_fails():
    token = SecretBox(generate_master_key()).encrypt("sk-secret-value-123456", "ctx")
    with pytest.raises(CryptoError):
        SecretBox(generate_master_key()).decrypt(token, "ctx")


@pytest.mark.parametrize("bad", ["", "not-base64!!", "c2hvcnQ="])
def test_invalid_master_key_rejected(bad):
    with pytest.raises(CryptoError):
        SecretBox(bad)


def test_key_hint_shows_last_four_only():
    assert key_hint("sk-proj-abcdefgh1234") == "…1234"


def test_redaction_patterns():
    text = "key sk-proj-ABCDEF1234567890 and ek_abcdef123456789 and Bearer abc.def.ghi123"
    out = redact(text)
    assert "ABCDEF" not in out and "ek_abc" not in out and "abc.def" not in out


def test_json_formatter_redacts_message_and_extras():
    record = logging.LogRecord("t", logging.INFO, __file__, 1, "got sk-proj-ABCDEFGHIJKL1234", (), None)
    record.api_key = "sk-proj-ABCDEFGHIJKL1234"
    record.detail = {"authorization": "Bearer xyzxyzxyzxyz", "note": "fine"}
    payload = json.loads(JsonFormatter().format(record))
    dumped = json.dumps(payload)
    assert "ABCDEFGHIJKL" not in dumped and "xyzxyz" not in dumped
    assert payload["detail"]["note"] == "fine"
