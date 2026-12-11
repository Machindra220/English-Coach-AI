# Authentication architecture

English Coach AI uses **server-side sessions stored in the database**, identified by a random token in an **HttpOnly cookie**. Passwords are hashed with **Argon2id**. Registration is **invite-only** by default.

This document explains how it works, why it was chosen, and how to configure it.

## Why this design

| Option | Decision |
| --- | --- |
| Database sessions + HttpOnly cookie | **Chosen.** One server, frontend and backend on one address, and logout must take effect immediately. A session row can be revoked; the browser never sees anything it could leak. |
| JWT access token + refresh token | Not chosen. Real logout would still need a database table of revoked tokens, plus algorithm/issuer/audience checks and refresh rotation: more code and more ways to get it wrong, for no benefit here. |
| Tokens in localStorage | Rejected. Any script running on the page (for example after an XSS bug) could read and steal them. |
| External identity provider | Not needed for a self-hosted app; can be added later. |

Think of it like a cloakroom ticket: the browser holds a random ticket number; the server keeps the list of valid tickets. Logging out tears up the ticket on the server.

## The login flow

1. The login page sends email + password to `POST /api/auth/login`.
2. The backend checks throttling (see below), loads the user by email (stored lower-case) and verifies the password with Argon2id. If the email doesn't exist it still verifies against a dummy hash, so the response takes the same time and says the same thing: **"Email or password is incorrect."**
3. On success it creates a random 256-bit token (`secrets.token_urlsafe(32)`), stores only its **SHA-256 fingerprint** in `auth_sessions`, and returns the token in a cookie.
4. Every later request carries the cookie automatically. The `current_user` dependency (`app/api/deps.py`) looks up the fingerprint and checks the session is not revoked, not past `expires_at`, not idle too long, and that the user is active and has a password.
5. All routes except `/api/health` and `/api/auth/*` are mounted with `Depends(current_user)` in `app/api/router.py`, so a new route is protected automatically. Routes also use `current_user_id`, which comes **only** from the session, to scope every query to the user's own rows.
6. `POST /api/auth/logout` marks the session revoked, deletes the cookie and sends `Clear-Site-Data: "cache"`.

## Session lifecycle

| Event | What happens |
| --- | --- |
| Login without "Remember me" | Browser-session cookie (no `Max-Age`), server expiry `SESSION_HOURS` (12 h) |
| Login with "Remember me" | Cookie `Max-Age` = `REMEMBER_ME_DAYS` (30 days), same server expiry |
| Idle | Any session ends after `SESSION_IDLE_DAYS` (7) without requests. `last_seen_at` is refreshed at most every 5 minutes |
| New login | Always a new token; any session the browser already had is revoked first (prevents session fixation) |
| Logout | Session revoked on the server; replaying the old cookie returns 401 |
| Password reset | All of the user's sessions are revoked |
| User deactivated (`is_active = 0`) | All requests return 401 |
| Startup | Sessions that ended more than a day ago are deleted |

## Cookie configuration

| Attribute | Value | Why |
| --- | --- | --- |
| Name | `ec_session` (dev), `__Host-ec_session` (production) | The `__Host-` prefix makes the browser insist on `Secure`, `Path=/` and no `Domain` |
| `HttpOnly` | always | Page JavaScript can't read it (`document.cookie` is empty) |
| `SameSite` | `Lax` (`COOKIE_SAMESITE`) | Not sent on cross-site POSTs |
| `Secure` | `COOKIE_SECURE=auto` | Set when the browser uses HTTPS: the Cloudflare tunnel and production. Not set on plain `http://localhost`, where Safari would refuse a Secure cookie. Production always sets it |
| `Path` | `/` | |

How "auto" knows the browser uses HTTPS: uvicorn trusts `X-Forwarded-Proto` from `127.0.0.1` by default (the Vite proxy in development, Caddy in production), and the browser's own `Origin` header (`https://…`) is checked too. Through the Cloudflare tunnel both say HTTPS. This was tested end to end through the Vite proxy.

## Cross-site request protection (CSRF)

Three layers, all in `app/core/security.py`:

1. `SameSite=Lax` cookies: the browser doesn't send them on cross-site POSTs.
2. **Origin check:** for POST/PUT/PATCH/DELETE under `/api/`, a request is blocked with 403 `cross_site_blocked` if `Sec-Fetch-Site: cross-site`, or if an `Origin` header is present and is neither in `CORS_ORIGINS` nor the same host the browser sent the request to. Requests without these headers come from non-browser tools, which don't have the user's cookies.
3. **CSRF token:** when a session cookie is present, the request must carry `X-CSRF-Token`, which must equal an HMAC-SHA256 of the session token (key derived from `MASTER_KEY` with HKDF). The token comes back from login, register and `/api/auth/me`; the frontend keeps it in memory and adds it to every change, including the tab-close save (`fetch` with `keepalive`). Another website can make the browser send the cookie but can't read the token. Login and register are exempt (no session yet; the Origin check covers them). A stale token (session replaced in another tab) gets 403 `csrf_failed`; the frontend refreshes it from `/auth/me` once and retries.

## Passwords

- **Argon2id** via `argon2-cffi` 25.1 with its RFC 9106 "low memory" defaults (64 MiB, 3 passes, 4 lanes, random salt). Hashes are upgraded automatically on login if the parameters change.
- Rules (NIST SP 800-63B style): 10 to 128 characters; not a common password; not only repeated characters or a repeated short pattern; doesn't contain the email name; isn't the user's name. No forced symbols or digits: a short sentence is encouraged.
- Hashing runs in a worker thread so it doesn't block other requests.
- Passwords are never logged, returned or stored in plain text. The admin commands read them with hidden typing.

## Sign-in throttling

Failed logins are stored in `login_attempts` (email fingerprint, network address, time). Within `LOGIN_FAILURE_WINDOW_MINUTES` (15), more than `LOGIN_MAX_FAILURES_PER_ACCOUNT` (5) failures for one email, or `LOGIN_MAX_FAILURES_PER_IP` (20) from one address, returns 429 "Too many sign-in attempts". It clears by itself when the window passes, and a successful login clears the account's count. There is **no permanent lockout**, so nobody can lock a real user out for good. It is database-backed, so it survives restarts and needs no Redis.

The network address comes from uvicorn's proxy-header handling (real client address via `X-Forwarded-For` from a trusted local proxy).

## Registration

`REGISTRATION_MODE`:

| Mode | Behaviour |
| --- | --- |
| `invite` (default) | The Create account page needs an invite code. Create one with `python -m scripts.invite`. Codes are random (~100 bits), single-use, expire after 7 days (1 to 30 with `--days`), and only their fingerprint is stored. A failed registration does not use up the code |
| `open` | Anyone who can reach the app can register |
| `closed` | No Create account page; accounts only via `python -m scripts.create_user` |

New-account attempts are limited to `REGISTER_LIMIT_PER_HOUR` (5) per network address. Registration requests with unknown fields are rejected (no "mass assignment").

A duplicate email gets "An account with this email already exists". In invite mode this can only be seen by someone holding a valid code. Login never reveals whether an email exists.

There are **no default accounts or passwords** in the code.

## Account page

Signed-in users open **Account settings** from the menu under their name (bottom of the sidebar) or go to `/account`.

- **Change name:** `PATCH /api/auth/me`. The email is shown read-only, because it is the sign-in name; an admin changes it if needed.
- **Change password:** `POST /api/auth/password` checks the current password, applies the same rules as registration, refuses the same password again, revokes **every** session of the account and starts a fresh session (new cookie and CSRF token) for this browser. Other devices are signed out on their next request. Limited to 5 attempts per 15 minutes per account. The "remember me" choice of the current session is kept.

## Sign-in page design

`/login` and `/register` use a split screen (`src/components/auth/AuthCard.tsx` and `AuthHero.tsx`): a photo with a dark gradient, the headline and a motivational message on the left, the form on the right. On phones and tablets the photo becomes a short banner above the form. The message rotates every 7 seconds and stays still when the system asks for reduced motion. Text on the photo is white on a dark overlay, so it reads the same in light and dark themes.

**Photo credit:** "Person presenting on a stand-up desk" by Flipsnack on Unsplash, https://unsplash.com/photos/vKhHs0ZUP5Q, free to use under the [Unsplash License](https://unsplash.com/license) (attribution appreciated, not required; shown in small print on the page). It is stored in `frontend/src/assets/login/` as two WebP files (1200 px, 78 KB and 720 px, 36 KB) with metadata removed, so the page loads nothing from another site. To use a different photo, replace those two files with the same names and, if the face is elsewhere, change `HERO_FOCUS` in `AuthHero.tsx`.

## Admin commands (run in `backend/`)

| Command | What it does |
| --- | --- |
| `python -m scripts.create_user --email you@example.com --claim-existing` | Puts an email and password on the user that existed before login was added, so its data stays yours |
| `python -m scripts.create_user --email you@example.com --name "Your Name"` | Creates a new account |
| `python -m scripts.invite [--days 7] [--note "Priya"]` | Prints a new invite code |
| `python -m scripts.invite --list` | Recent invites and whether they are open, used or expired |
| `python -m scripts.reset_password --email you@example.com` | Sets a new password and signs the account out everywhere |

Each command applies pending migrations first (with a backup).

## Data isolation

Every user-owned table has `user_id`, and every service looks records up by id **and** `user_id`, returning 404 when the record belongs to someone else. Provider API keys are encrypted with a context that includes the user id, so a key row copied to another user can't be decrypted. `tests/test_isolation.py` checks that user B can't read, change or delete user A's sessions, reports, corrections, vocabulary, writing, presentation sessions, settings or keys.

## Frontend

- `AuthProvider` (`src/auth/`) asks `GET /api/auth/me` when the app loads. Until it answers, protected pages show a loading screen, so they never flash for a signed-out visitor.
- `RequireAuth` wraps every page except `/login` and `/register` and redirects to `/login?next=/where-you-were`. `next` only accepts paths on this site (`safeNextPath`), so it can't redirect to another website.
- Any API call that returns 401 `not_authenticated` signs the app out and shows "Your session ended".
- The account menu (click your name) has Account settings and Log out; it works with the keyboard (arrow keys, Escape).
- Logout calls the API, clears all cached data (`queryClient.clear()`) and goes to `/login`. API responses are `Cache-Control: no-store`, and a page restored with Back re-checks the session.
- Nothing about the login is stored in localStorage or sessionStorage.

## Database

Migration `0008_authentication` only adds: user columns `email` (unique), `password_hash`, `is_active`, `last_login_at`, `password_changed_at`, and tables `auth_sessions`, `invites`, `login_attempts`. Before any migration runs, the SQLite file is copied to `backend/data/backups/` (newest 5 kept).

## Known limitations

- No password reset by email (there is no email service). An admin resets passwords with a command.
- Users can't change their own email (it is the sign-in name); an admin can.
- No roles: invites and resets are server commands, which is enough for a small, self-hosted app.
- The per-address throttle sees all users behind one network (for example one office) as one address; the per-account limit still applies.

## Future improvements

- Email-based password reset and email verification once an email service is configured.
- "Sign out of all devices" and a list of active sessions in the account page.
- Optional two-factor authentication (TOTP) or passkeys.
