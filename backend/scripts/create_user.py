"""Create an account, or claim the data that existed before login was added.

From the backend folder:

  python -m scripts.create_user --email you@example.com --name "Your Name"
  python -m scripts.create_user --email you@example.com --claim-existing

--claim-existing puts the email and password on the existing pre-login user, so its practice
history, reports, vocabulary, settings and saved API keys stay with you.
The password is asked for twice with hidden typing; it is never shown, logged or saved in plain text.
"""

import argparse
import getpass
import sys

from scripts._common import CommandError, PromptFn, ask_new_password, run_with_auth

from app.models import User
from app.schemas.auth import RegisterIn
from sqlalchemy import select


def main(argv: list[str] | None = None, *, settings=None, prompt: PromptFn = getpass.getpass) -> int:
    parser = argparse.ArgumentParser(prog="python -m scripts.create_user", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--email", required=True)
    parser.add_argument("--name", help="Display name (default: keep the existing name when claiming)")
    parser.add_argument("--claim-existing", action="store_true", help="Attach this login to the existing pre-login user and its data")
    args = parser.parse_args(argv)

    try:
        email = RegisterIn(name=args.name or "x", email=args.email, password="x").email
    except ValueError:
        print("That doesn't look like a valid email address.")
        return 2

    async def go(svc) -> str:
        if await svc.get_user_by_email(email):
            raise CommandError("An account with this email already exists. Use scripts.reset_password to change its password.")
        if args.claim_existing:
            unclaimed = (await svc.db.execute(select(User).where(User.email.is_(None)).order_by(User.id))).scalars().all()
            if not unclaimed:
                raise CommandError("There is no pre-login user to claim. Run without --claim-existing to create a new account.")
            if len(unclaimed) > 1:
                raise CommandError("More than one unclaimed user found; this command expects only one.")
            user = unclaimed[0]
            name = args.name or user.display_name
            password = ask_new_password(prompt, email=email, name=name)
            user.email = email
            user.display_name = name
            user.is_active = True
            await svc.set_password(user, password)
            await svc.db.commit()
            return f"Done. {email} now owns the existing data (user #{user.id}). Sign in at the app's login page."
        if not args.name:
            raise CommandError("Please give --name for a new account.")
        password = ask_new_password(prompt, email=email, name=args.name)
        user = await svc.create_user(name=args.name, email=email, password=password)
        await svc.db.commit()
        return f"Done. Account created for {email} (user #{user.id}). Sign in at the app's login page."

    try:
        print(run_with_auth(settings, go))
    except CommandError as exc:
        print(exc)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
