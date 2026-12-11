"""Set a new password for an account and sign it out everywhere.

From the backend folder:

  python -m scripts.reset_password --email you@example.com

Use this when someone forgets their password (the app has no email service yet).
"""

import argparse
import getpass
import sys

from scripts._common import CommandError, PromptFn, ask_new_password, run_with_auth


def main(argv: list[str] | None = None, *, settings=None, prompt: PromptFn = getpass.getpass) -> int:
    parser = argparse.ArgumentParser(prog="python -m scripts.reset_password", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--email", required=True)
    args = parser.parse_args(argv)

    async def go(svc) -> str:
        user = await svc.get_user_by_email(args.email)
        if user is None:
            raise CommandError("No account with that email.")
        password = ask_new_password(prompt, email=user.email, name=user.display_name)
        await svc.set_password(user, password)
        await svc.db.commit()
        return f"Password changed for {user.email}. Every existing sign-in for this account has been ended."

    try:
        print(run_with_auth(settings, go))
    except CommandError as exc:
        print(exc)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
