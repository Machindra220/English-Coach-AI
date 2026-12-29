"""The learner's calendar day. The browser sends its offset with every request; without one, UTC is used."""

from datetime import date, datetime, timedelta, timezone

from fastapi import Request

from app.core.time import utcnow

HEADER = "X-Time-Offset"  # minutes as in JavaScript's getTimezoneOffset(): India is -330


def time_offset(request: Request) -> int:
    try:
        minutes = int(request.headers.get(HEADER, "0"))
    except ValueError:
        return 0
    return minutes if -840 <= minutes <= 840 else 0


def local_day(moment: datetime, offset: int) -> date:
    aware = moment if moment.tzinfo else moment.replace(tzinfo=timezone.utc)
    return (aware.astimezone(timezone.utc) - timedelta(minutes=offset)).date()


def today(offset: int) -> date:
    return local_day(utcnow(), offset)
