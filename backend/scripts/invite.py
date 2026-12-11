"""Create invite codes for registration (REGISTRATION_MODE=invite, the default).

From the backend folder:

  python -m scripts.invite                      # one code, valid for 7 days
  python -m scripts.invite --days 2 --note "Priya"
  python -m scripts.invite --list               # show recent invites (codes themselves are not stored)

Each code works once. Send it privately; the person enters it on the Create account page.
"""

import argparse
import sys

from scripts._common import run_with_auth

from app.core.time import as_utc, utcnow
from app.models import Invite
from sqlalchemy import select


def main(argv: list[str] | None = None, *, settings=None) -> int:
    parser = argparse.ArgumentParser(prog="python -m scripts.invite", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--days", type=int, default=7, help="Days until the code expires (1-30, default 7)")
    parser.add_argument("--note", help="A reminder of who the code is for (stored; the code itself is not)")
    parser.add_argument("--list", action="store_true", help="List the 20 most recent invites")
    args = parser.parse_args(argv)
    if not 1 <= args.days <= 30:
        print("--days must be between 1 and 30.")
        return 2

    async def go(svc) -> str:
        if args.list:
            rows = (await svc.db.execute(select(Invite).order_by(Invite.id.desc()).limit(20))).scalars().all()
            if not rows:
                return "No invites yet."
            now = utcnow()
            lines = []
            for r in rows:
                state = "used" if r.used_at else ("expired" if as_utc(r.expires_at) <= now else "open")
                lines.append(f"#{r.id}  {state:<8} expires {as_utc(r.expires_at):%Y-%m-%d %H:%M} UTC  {r.note or ''}")
            return "\n".join(lines)
        code, invite = await svc.create_invite(days=args.days, note=args.note)
        mode = svc.settings.registration_mode
        extra = "" if mode == "invite" else f"\nNote: REGISTRATION_MODE is '{mode}', so this code isn't needed right now."
        return f"Invite code (works once, expires in {args.days} days):\n\n    {code}\n{extra}"

    print(run_with_auth(settings, go))
    return 0


if __name__ == "__main__":
    sys.exit(main())
