# Security review

## Second review: the complete application (2026-12-28)

Done after AI Learning Studio Phase 4. It covers everything: sign-in, voice, reports, writing, Presentation Coach, Learning Studio, API keys, files, the web page and the preview server.

**Result: no serious hole was found.** Seven smaller findings were fixed, and one report about a library doesn't affect the app.

### Findings

| # | Finding | Severity | Status |
| --- | --- | --- | --- |
| 17 | Many password guesses sent at the same moment could all pass the limit of 5 failures, and each needs 64 MB of memory | Medium | Fixed: sign-ins are checked one at a time |
| 18 | If the web server is started for the whole network (`--host`), a visitor could avoid the limits per address with a made-up `X-Forwarded-For` header. Not possible with the default start (this computer only) | Medium | Fixed: the proxy adds the real address |
| 19 | The registration form said "this email is taken" before checking the invite code, so a stranger could find out who has an account | Low | Fixed: the code is checked first |
| 20 | Key checks and repeated reports had only the general limit of 120 per minute | Low | Fixed: 10 per minute per user |
| 21 | An absurdly large id in an address caused a server error (without details) | Low | Fixed: "not found" |
| 22 | Too large requests broke the connection instead of answering "too large" | Low | Fixed |
| 23 | Spoken example sentences stayed on disk for ever, also after deleting a session. `Server: uvicorn` was still sent to the browser | Low | Fixed: removed after 90 days without use; header removed by the proxy |
| 24 | `pip-audit`: CVE-2026-137940 in Pillow 13.0.0 (installed by python-pptx). A crash in `ImageMath` with prepared pictures | None for this app | The app never opens pictures. No fixed version exists yet; update when it does |

### How it was checked

- **Attack run:** 41 checks against a running copy, through the web server as a browser would: requests without or with a wrong token, from other sites, unknown hosts, reading files outside the build (10 ways), internal addresses as repository links, 2 MB bodies, SQL text, absurd ids, made-up addresses, an old cookie after sign-out. All pass after the fixes.
- **Separation between users:** a second user calls every address that takes an id. All answer "not found". A new test fails when someone adds such an address without adding it to these tests. It found two addresses the tests had missed (recordings and web resources); both were already safe.
- **Sign-in required:** a test calls every address of the API without a session.
- **New in Phase 4:** repeated questions are remembered per user; reconnecting a voice session works only for the owner of an active session; the usage page shows only your own numbers; answers with secrets are not compressed (BREACH).
- **Hostile documents:** instructions in uploads stay data, file names can't leave their folder, files are read in a separate process without keys.
- **Code scan:** `bandit` on the backend: nothing of medium or high severity. No secrets in the code or in the built web page. No `dangerouslySetInnerHTML`, no source maps.
- **Packages:** `npm audit`: 0. `pip-audit`: only number 24.

### Still true

- Not tested with the real OpenAI, Gemini and GitHub, on Windows, or by an outside tester.
- Uploaded files and the database aren't encrypted on disk. Use disk encryption (BitLocker) for private material.
- Prompt injection can't be excluded completely; the AI has no tools here, so the worst case is a wrong answer.
- Everything under "Known limitations" at the end. The production setup (HTTPS server, backups) is still a separate step: don't put the app on the internet permanently before it.

# First review (2026-12-11)

Review of English Coach AI after login (Phase 1) and hardening (Phase 2), dated 2026-12-11. It lists what was checked, what was found, and what was done. Configuration details are in [SECURITY_CONFIGURATION.md](SECURITY_CONFIGURATION.md); the login design is in [AUTHENTICATION_ARCHITECTURE.md](AUTHENTICATION_ARCHITECTURE.md).

## Findings

| # | Finding | Severity | Status |
| --- | --- | --- | --- |
| 1 | No login: every page and API open to anyone who could reach the app (including through a tunnel link) | Critical | Fixed (Phase 1) |
| 2 | Anyone with a tunnel link could spend the owner's AI credit | Critical | Fixed (Phase 1) |
| 3 | No CSRF protection; two endpoints accept `text/plain` bodies | Medium | Fixed: SameSite cookie, Origin check, CSRF token (Phases 1 and 2) |
| 4 | No security headers on the page or the API | Medium | Fixed (Phase 2) |
| 5 | `/docs` and `/openapi.json` always available | Low | Fixed: off when `APP_ENV=production` |
| 6 | Validation errors echoed the submitted value (a password or API key could come back in the response) | Medium | Fixed: values are never echoed |
| 7 | No general request size limit | Low | Fixed: 1 MB (5 MB for recordings) |
| 8 | Rate limits only on voice sessions, practice and writing | Medium | Fixed: sign-in throttling, registration limit, 120 changes/minute per address |
| 9 | Log redaction didn't cover passwords, cookies, tokens | Medium | Fixed (Phase 1) |
| 10 | `APP_ENV` had no effect | Medium | Fixed: production forces secure `__Host-` cookies, HSTS, docs off, refuses unsafe settings |
| 11 | Inline script in `index.html` would need `'unsafe-inline'` | Low | Fixed: moved to `public/theme-init.js` |
| 12 | `Server: uvicorn` header revealed the server software | Info | Fixed: removed |
| 13 | Wildcard CORS would be possible by configuration | Low | Fixed: `*` is refused at startup |
| 14 | No dependency scanning | Low | Fixed: Dependabot config; manual audit clean (below) |
| 15 | Production setup (HTTPS, process manager, backups) not documented | Needed before deploy | Phase 4 |
| 16 | Shared text-to-speech cache across users | Info | Accepted: keyed by a hash of the sentence; only served after an ownership check. Since 29 Dec 2026 used only with Gemini; with OpenAI the browser reads aloud and picks a voice of this computer unless you choose an online one |

## Area by area

### A. Passwords
Argon2id (`argon2-cffi` 25.1, RFC 9106 defaults), 10 to 128 characters, common-password list, no email name or name, no repeated patterns, confirmation on registration and in the admin commands. Hashes are upgraded on login if parameters change. No email-based reset (no email service): admin command `scripts.reset_password`, which signs the account out everywhere. Passwords are never logged or echoed.

### B. Login abuse
Database-backed throttling (5 failures per account, 20 per address, 15-minute window), never a permanent lockout. Registration limited to 5 per hour per address. Generic error message and equal timing for unknown emails. Rate-limit events are logged.

### C. Sessions and cookies
Server-side sessions; random 256-bit token; only its SHA-256 stored. HttpOnly, SameSite=Lax, Secure on HTTPS (automatic), `__Host-` prefix in production. 12 h / 30 days ("Remember me"), 7-day idle limit, new token on every login, revoked on logout and password reset. Tested on localhost and through tunnel-style HTTPS headers.

### D. API
Every route except health and sign-in requires a session (router-level dependency, plus a test that walks every route). Every query is scoped by the session's user id; a test checks user B gets 404 or no effect on all of user A's records. Pydantic validation with length limits; sign-in bodies reject unknown fields; other schemas ignore unknown fields, so there is no mass assignment. Only the ORM is used (no SQL strings). Responses never include API keys (only a 4-character hint).

### E. CORS and CSRF
Same-origin by default (Vite proxy in development, Caddy in production), so CORS is not needed. `CORS_ORIGINS` lists exact addresses; `*` is refused; credentials are only allowed in the split-origin mode (`COOKIE_SAMESITE=none`). CSRF: SameSite + Origin/Sec-Fetch-Site check + HMAC CSRF token on every change.

### F. API keys and secrets
Provider keys are encrypted with AES-256-GCM; the key (`MASTER_KEY`) lives in `backend/.env`, not in the database or code; each ciphertext is bound to its user and provider. Keys are masked in the UI and can be replaced or removed. The browser never receives a permanent provider key: voice sessions use short-lived credentials created by the backend (OpenAI client secret, Gemini ephemeral token, 10 minutes, locked to the session settings). Secrets are redacted in logs. `.env` files, the database and backups are git-ignored.

### G. Frontend
No `dangerouslySetInnerHTML`; React escapes all text. Nothing about the login is stored in localStorage/sessionStorage (only the theme and the id of an active voice session). Protected pages don't render until the sign-in is confirmed. `next=` redirects only accept paths on this site. No sensitive data in console logs. The CSRF token is kept in memory only.

### H. Security headers
API responses: `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Cross-Origin-Resource-Policy: same-origin`, `Cache-Control: no-store`, HSTS in production over HTTPS.
Page: a Content-Security-Policy that allows only the app's own files, WebAssembly for MediaPipe, blob audio worklets, and connections to `api.openai.com` and `wss://generativelanguage.googleapis.com`; `Permissions-Policy` limiting camera and microphone to this site; frame protection; `Cross-Origin-Opener-Policy`.
**Tested in Chrome** with both the development and the production policy: sign-in, CSRF-protected logout, the camera with real MediaPipe models (pose detection ran, no violations), an AudioWorklet from a blob, a request to the OpenAI address and a WebSocket to the Gemini address (allowed; the test network blocks the hosts themselves), and a request to another site (blocked by the policy).

### I. Database
SQLite file in `backend/data/` (git-ignored); automatic backup before every migration (newest 5 kept). Migrations only add columns and tables, tested up and down with data. Recommendation: back up `backend/data/` and `backend/.env` together and keep them private (see SECURITY_CONFIGURATION.md).

### J. Logging and errors
JSON logs with redaction of keys, passwords, cookies, tokens and invite codes. Logged events: account created, login succeeded/failed/throttled, logout, cross-site request blocked, CSRF failure, rate limit hit, request too large, invalid invite. Errors return a code and a friendly message; unexpected errors return "Something went wrong" without stack traces, SQL or paths.

### K. Dependencies and configuration
- `pip-audit -r requirements.txt` (2026-12-11): **no known vulnerabilities**.
- `npm audit` (2026-12-11): **0 vulnerabilities** (including dev dependencies).
- Outdated but not vulnerable: FastAPI 0.165.2 (0.167.0 available) and a few minor frontend dev packages. Not upgraded, to avoid unrelated changes; Dependabot will propose them.
- Backend versions are pinned; frontend uses `package-lock.json` (install with `npm ci` in production).
- No Docker in this project. The backend listens on `127.0.0.1` only; in production only Caddy (ports 80/443) is exposed.

## How to re-run the checks

```powershell
# backend (venv active)
pip install pip-audit
pip-audit -r requirements.txt
pytest
# frontend
npm audit
npm test
```

## Known limitations

- No email-based password reset or email verification.
- No two-factor authentication.
- In-memory limits (registration, writes) reset when the backend restarts; sign-in throttling is in the database and survives.
- The per-address limits treat everyone behind one network address as one user.
- `style-src` allows inline styles (needed by Radix UI and Recharts); scripts do not.
- Real voice sessions with OpenAI/Gemini could not be run from the test environment (network blocks). The policy explicitly allows both providers' addresses; please confirm with a real session.

## Future improvements

- Email-based reset and verification once email is set up.
- Two-factor authentication or passkeys; "sign out of all devices".
- CSP violation reporting (`report-to`) in production.
- Run `pip-audit`/`npm audit` automatically in a GitHub Actions workflow.

## Check of the learning journal, voice learning and analytics (2026-12-29)

- Every new address that takes an id is tested with a second account: it answers "not found" and changes nothing.
- Recordings are only in memory: on the server while they are written down, in the browser until they are sent or discarded. Signing out drops them.
- Saved lessons, transcripts and your own texts go to the AI marked as data between random lines, so text in them can't give orders.
- A summary uses only courses you agreed to share. Practice needs the same agreement as before.
- `npm audit`: 0 findings. `pip-audit`: one, Pillow `CVE-2026-137940`, already assessed as not reachable in this app; no fixed version was listed on this day.
