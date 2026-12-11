# Local setup with sign-in

This is the short version for running the app on your own computer with accounts. The full guide is [setup-guide.md](setup-guide.md).

## First time after updating to the version with sign-in

1. Stop the backend if it is running.
2. In `backend/` (virtual environment active), install the new package:
   ```powershell
   pip install -r requirements.txt
   ```
3. Start the backend as usual. It backs up your database to `backend/data/backups/` and applies migration `0008`:
   ```powershell
   uvicorn app.main:app --host 127.0.0.1 --port 8000
   ```
   The log will say that no account can sign in yet. That's expected.
4. In a second terminal in `backend/` (virtual environment active), claim your existing data:
   ```powershell
   python -m scripts.create_user --email you@example.com --name "Your Name" --claim-existing
   ```
   Type your password twice (the typing is hidden). Your history, reports, notebooks, settings and saved API keys stay yours.
5. Start the frontend (`npm run dev` in `frontend/`), open http://localhost:5173 and sign in.

## Fresh install (no earlier data)

Follow the README, then create the first account:

```powershell
python -m scripts.create_user --email you@example.com --name "Your Name"
```

## Inviting someone

```powershell
python -m scripts.invite --note "Priya"
```

Send them the printed code privately. They open the app, choose **Create an account** and enter it. Each code works once and expires after 7 days.

## Changing your name or password

Click your name at the bottom of the menu and choose **Account settings**. Changing your password signs you out on every other device (you stay signed in where you made the change).

## Forgotten password

```powershell
python -m scripts.reset_password --email you@example.com
```

## Using a phone through the Cloudflare tunnel

Nothing extra is needed: the sign-in cookie automatically becomes `Secure` over the tunnel's HTTPS address. Everyone using the tunnel link must sign in. Keep `REGISTRATION_MODE=invite` (the default) while the tunnel is running.

## Settings

All sign-in settings are in `backend/.env` and explained in `backend/.env.example` and [AUTHENTICATION_ARCHITECTURE.md](AUTHENTICATION_ARCHITECTURE.md). The defaults are right for local use.

## If something goes wrong

| Problem | Fix |
| --- | --- |
| `ModuleNotFoundError: argon2` | Run `pip install -r requirements.txt` with the virtual environment active |
| "Too many sign-in attempts" | Wait 15 minutes, or reset the password |
| Signed out straight after signing in on a phone | Make sure you opened the `https://…trycloudflare.com` address, not `http://` |
| Need to undo the update | Stop the backend, delete `english_coach.db-wal` and `english_coach.db-shm` in `backend/data/`, then copy the newest file from `backend/data/backups/` over `backend/data/english_coach.db` |
