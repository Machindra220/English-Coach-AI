import re

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.schemas.common import ApiModel

# Practical email check (no extra dependency): one @, a dot in the domain, no spaces.
_EMAIL_RE = re.compile(r"^[^@\s]{1,64}@[^@\s]+\.[^@\s]{2,}$")


def normalize_email(value: str) -> str:
    return value.strip().lower()


def _email(value: str) -> str:
    value = normalize_email(value)
    if len(value) > 254 or not _EMAIL_RE.match(value):
        raise ValueError("Enter a valid email address, like name@example.com.")
    return value


class _StrictIn(BaseModel):
    # Unknown fields are rejected, so a client can't sneak in fields like "is_active".
    model_config = ConfigDict(extra="forbid")


class LoginIn(_StrictIn):
    email: str = Field(max_length=254)
    password: str = Field(min_length=1, max_length=256)
    remember: bool = False

    _norm = field_validator("email")(lambda cls, v: normalize_email(v))


class RegisterIn(_StrictIn):
    name: str = Field(min_length=1, max_length=120)
    email: str = Field(max_length=254)
    password: str = Field(max_length=256)
    invite_code: str | None = Field(default=None, max_length=100)
    remember: bool = False

    @field_validator("name")
    @classmethod
    def _name(cls, v: str) -> str:
        return _clean_name(v)

    @field_validator("email")
    @classmethod
    def _check_email(cls, v: str) -> str:
        return _email(v)


def _clean_name(v: str) -> str:
    v = " ".join(v.split())
    if not v:
        raise ValueError("Enter your name.")
    return v


class ProfileIn(_StrictIn):
    """Fields a user may change about themselves. Email is not editable here."""

    name: str = Field(min_length=1, max_length=120)

    _clean = field_validator("name")(lambda cls, v: _clean_name(v))


class PasswordChangeIn(_StrictIn):
    current_password: str = Field(min_length=1, max_length=256)
    new_password: str = Field(max_length=256)


class UserOut(ApiModel):
    id: int
    name: str
    email: str


class SessionUserOut(UserOut):
    # Send this back in the X-CSRF-Token header on every change (POST/PUT/DELETE).
    # The frontend keeps it in memory only.
    csrf_token: str


class AuthConfigOut(BaseModel):
    registration_mode: str
    # True when no account can log in yet (fresh install or the local user not claimed).
    needs_setup: bool
