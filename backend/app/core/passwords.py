"""Password hashing (Argon2id) and password rules.

Argon2id is the algorithm recommended by OWASP and RFC 9106. argon2-cffi's defaults follow the
RFC 9106 "low memory" profile (64 MiB, 3 passes, 4 lanes) and a random salt per password.
Hashing is deliberately slow (~50-100 ms), so callers run it in a worker thread.
"""

import re

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError

_hasher = PasswordHasher()

MIN_LENGTH = 10
MAX_LENGTH = 128  # long enough for passphrases, short enough to stop huge inputs

# A small list of very common passwords (and patterns people use to reach 10 characters).
# Checked case-insensitively against the whole password.
_COMMON = {
    "password", "password1", "password12", "password123", "password1234", "passw0rd", "p@ssw0rd", "p@ssword123",
    "123456", "1234567", "12345678", "123456789", "1234567890", "0123456789", "0987654321", "1111111111",
    "qwerty", "qwerty123", "qwertyuiop", "qwerty12345", "asdfghjkl", "asdfghjkl1", "zxcvbnm123", "1q2w3e4r5t",
    "1qaz2wsx3edc", "qazwsxedc", "iloveyou", "iloveyou123", "welcome", "welcome1", "welcome123", "welcome@123",
    "letmein", "letmein123", "admin", "admin123", "admin12345", "administrator", "changeme", "changeme123",
    "football", "baseball", "superman", "batman123", "dragon", "monkey123", "sunshine", "princess", "trustno1",
    "abc123", "abcdefghij", "abcd1234", "abcd123456", "aaaaaaaaaa", "secret123", "master123", "computer",
    "internet", "starwars", "whatever", "freedom", "michael", "jennifer", "hello123", "hello12345",
    "english", "english123", "englishcoach", "english coach", "englishcoachai", "coach12345", "learnenglish",
    "india123", "india@123", "pakistan123", "bangladesh", "zaq12wsx", "q1w2e3r4t5", "987654321", "qwer1234",
}


class PasswordPolicyError(ValueError):
    pass


def check_password_rules(password: str, *, email: str | None = None, name: str | None = None) -> None:
    """Raise PasswordPolicyError with a friendly message if the password is too weak.

    Follows NIST SP 800-63B: a minimum length and a block list, no forced symbol/digit mix.
    """
    if len(password) < MIN_LENGTH:
        raise PasswordPolicyError(f"Use at least {MIN_LENGTH} characters. A short sentence works well.")
    if len(password) > MAX_LENGTH:
        raise PasswordPolicyError(f"Use at most {MAX_LENGTH} characters.")
    lowered = password.lower()
    if lowered in _COMMON or lowered.strip() in _COMMON:
        raise PasswordPolicyError("This password is too common. Choose something harder to guess.")
    if len(set(lowered)) <= 2:
        raise PasswordPolicyError("This password is too easy to guess. Avoid repeating the same characters.")
    if re.fullmatch(r"(.{1,4})\1+", lowered):
        raise PasswordPolicyError("This password is too easy to guess. Avoid repeating patterns.")
    if email:
        local = email.split("@", 1)[0].lower()
        if lowered == email.lower() or (len(local) >= 4 and local in lowered):
            raise PasswordPolicyError("Don't use your email address in your password.")
    if name and len(name.strip()) >= 4 and lowered == name.strip().lower():
        raise PasswordPolicyError("Don't use your name as your password.")


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password_hash: str, password: str) -> bool:
    try:
        return _hasher.verify(password_hash, password)
    except (VerifyMismatchError, VerificationError, InvalidHashError):
        return False


def needs_rehash(password_hash: str) -> bool:
    try:
        return _hasher.check_needs_rehash(password_hash)
    except InvalidHashError:
        return True


# Used when the email is unknown, so a failed sign-in takes the same time either way.
DUMMY_HASH = _hasher.hash("not-a-real-password-just-for-timing")
