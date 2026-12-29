# Setup guide

## Requirements

| Tool | Version | Check |
| --- | --- | --- |
| Python | 3.11 or newer | `python --version` |
| Node.js | 20 or newer (22 LTS recommended) | `node --version` |
| Browser | Chrome or Edge (Firefox and Safari also support WebRTC) | |
| OpenAI API key | With billing/credit enabled and Realtime model access | [platform.openai.com/api-keys](https://platform.openai.com/api-keys) |

An OpenAI API key is separate from a ChatGPT subscription; API usage is billed to your OpenAI platform account.

## 1. Backend

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1        # macOS/Linux: source .venv/bin/activate
pip install -r requirements-dev.txt   # or requirements.txt if you don't need tests
python -m scripts.init_env            # creates .env with a random MASTER_KEY
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

On first start the backend creates `backend/data/english_coach.db` and applies migrations automatically. Check it's running: http://127.0.0.1:8000/api/health should return `{"status":"ok","database":"ok"}`. Interactive API docs: http://127.0.0.1:8000/docs.

If PowerShell blocks `Activate.ps1`, run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once.

### Configuration (`backend/.env`)

| Variable | Default | Meaning |
| --- | --- | --- |
| `MASTER_KEY` | generated | 32-byte base64 key that encrypts stored API keys. **Keep it private. If you lose or change it, re-enter your API key.** |
| `DATABASE_URL` | `sqlite+aiosqlite:///./data/english_coach.db` | Relative paths are relative to `backend/` |
| `CORS_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` | Allowed browser origins |
| `OPENAI_API_BASE` | `https://api.openai.com/v1` | |
| `GEMINI_API_BASE` | `https://generativelanguage.googleapis.com/v1beta` | Google Gemini API |
| `GEMINI_LIVE_WS_URL` | Google's Live endpoint | Only for testing against a local stand-in; leave unset |
| `PROVIDER_TIMEOUT_SECONDS` | `20` | Timeout for provider calls |
| `PROVIDER_MAX_RETRIES` | `2` | Retries for network errors / 5xx / rate limits |
| `REALTIME_CLIENT_SECRET_TTL_SECONDS` | `600` | How long the browser has to open the voice connection (10 to 7200) |
| `REALTIME_CONTEXT_TOKENS` | `12000` | How much of a voice conversation the coach keeps in mind (5000 to 100000). Lower is cheaper in long sessions |
| `SESSION_CREATE_LIMIT_PER_MINUTE` | `6` | Protects your API budget |
| `STALE_SESSION_MINUTES` | `5` | Active sessions with no activity this long are marked interrupted |
| `AUTO_MIGRATE` | `true` | Run Alembic migrations at startup |
| `LOG_LEVEL` | `INFO` | JSON logs to stdout; keys are redacted |
| `ANALYSIS_TIMEOUT_SECONDS` | `120` | Timeout for one session analysis call |
| `MAX_PRACTICE_AUDIO_BYTES` | `5000000` | Largest accepted practice recording |
| `APP_ENV` | `development` | `production` forces secure `__Host-` cookies |
| `REGISTRATION_MODE` | `invite` | `invite`, `open` or `closed` (see [AUTHENTICATION_ARCHITECTURE.md](AUTHENTICATION_ARCHITECTURE.md)) |
| `SESSION_HOURS` | `12` | Sign-in length without "Remember me" |
| `REMEMBER_ME_DAYS` | `30` | Sign-in length with "Remember me" |
| `SESSION_IDLE_DAYS` | `7` | Sign-in ends after this many days unused |
| `COOKIE_SECURE` | `auto` | `auto` = Secure on HTTPS only; `true` in production |
| `COOKIE_SAMESITE` | `lax` | Keep `lax` when frontend and backend share one address |
| `LOGIN_MAX_FAILURES_PER_ACCOUNT` / `_PER_IP` | `5` / `20` | Failed sign-ins allowed in the window before a temporary pause |
| `LOGIN_FAILURE_WINDOW_MINUTES` | `15` | Throttling window |
| `REGISTER_LIMIT_PER_HOUR` | `5` | New accounts per hour from one address |
| `MAX_REQUEST_BYTES` | `1000000` | Largest JSON request body |
| `WRITE_LIMIT_PER_MINUTE` | `120` | Changes per minute from one address |

Security settings are explained in [SECURITY_CONFIGURATION.md](SECURITY_CONFIGURATION.md).

Manual migrations: `alembic upgrade head` (from `backend/`).

## 2. Frontend

```powershell
cd frontend
npm install
npm run vision:setup
npm run dev
```

Run `npm install` again after pulling a new phase (Phase 3 added Recharts; the AI Presentation Coach added `@mediapipe/tasks-vision`).

`npm run vision:setup` (once) copies the MediaPipe runtime from `node_modules` and downloads the three body-language models (about 17 MB, verified by SHA-256) from Google's model storage into `frontend/public/mediapipe/`. The folder is git-ignored. Run it again with `--force` to re-download. Without it, the AI Presentation Coach page shows the command instead of starting.

Open **http://localhost:5173**. The dev server proxies `/api` to `http://127.0.0.1:8000` (override with the `VITE_BACKEND_URL` environment variable).

Use `localhost` (not your LAN IP): browsers only allow microphone and camera access on `localhost` or HTTPS.

## 3. Create an account

The app needs a sign-in. In `backend/` (venv active):

```powershell
python -m scripts.create_user --email you@example.com --name "Your Name"
# upgrading from a version without sign-in: add --claim-existing to keep your data
python -m scripts.invite            # invite code for someone else
python -m scripts.reset_password --email you@example.com
```

Details: [LOCAL_SETUP.md](LOCAL_SETUP.md).

## 3b. First run

1. **Settings** → paste your OpenAI API key → **Verify & save**. The key is checked with OpenAI (including Realtime access) before it is stored.
2. Optionally choose the conversation model and voice. `GPT Realtime 2.1 mini` is the economical default; `GPT Realtime 2.1` sounds most natural but costs about 3x more.
3. **Voice Practice** → pick a topic and level → **Start practice** → allow the microphone.
4. The coach greets you. Speak naturally; you can interrupt the coach at any time.
5. Click **End session** (or let the timer finish). Review it in **Practice History**.

Use headphones if you can: it prevents the coach hearing itself through your speakers.

### Using Google Gemini (optional)

1. Create a key at https://aistudio.google.com/app/apikey (a free tier is available; Google may use free-tier data to improve its products, the paid tier does not).
2. In **Settings → Google Gemini API key**, paste it and press Verify & save. The app checks it can list models and start a Live session.
3. In **Settings → AI provider**, choose Google Gemini. New voice sessions and writing checks then use Gemini; old sessions keep their provider.

The in-app **How to Use** page (menu, below Settings) explains every feature.

## 4. Running tests

```powershell
# Backend (from backend/, venv active)
pytest                     # 82 tests, no network needed
$env:OPENAI_API_KEY="sk-..." ; pytest -m live   # optional real-API checks (mints a 30 s key, no conversation)

# Frontend (from frontend/)
npm test                   # Vitest: components, hooks, WebRTC transport
npm run typecheck
npm run build
```

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| "Can't reach the English Coach server" | Start the backend; check http://127.0.0.1:8000/api/health |
| Backend exits with `MASTER_KEY is not set` | Run `python -m scripts.init_env` in `backend/` |
| "Stored key could not be decrypted" | `MASTER_KEY` changed. Remove and re-add your key in Settings |
| "OpenAI rejected the API key" | Check the key is complete and not revoked |
| "doesn't have permission" | The key's project lacks Realtime model access, or the key is restricted. Use an unrestricted key or enable the model |
| "no remaining credit or quota" | Add credit at platform.openai.com → Billing |
| "Microphone access was blocked" | Click the lock/camera icon in the address bar → allow microphone → try again |
| "Microphone access needs a secure page" | Open `http://localhost:5173`, not an IP address |
| Coach can't hear you | Check the right input device is the system default; check Mute isn't on |
| Coach hears itself / talks to itself | Use headphones |
| Transcript misses or garbles words | Settings → Microphone: Automatic normally fits; otherwise pick the one you use. Try "GPT Live Transcribe". Speak at a steady volume about 20–30 cm from a laptop mic. If words get cut, try Microphone "No OpenAI noise reduction" |
| Report says "couldn't be created" | Open it and press Try again. Check your key has access to the analysis model chosen in Settings → Feedback reports, or pick another model |
| Report says "Not enough to analyse" | Speak a bit more next time (at least two answers, about 25 words) |
| Listen makes no sound or says no English voice is installed | Settings → Reading voice: choose a voice and press Test. On Windows, voices are added under Settings → Time & language → Speech |
| Practice says words you didn't say | Record closer to the mic in a quiet room. What was heard is always shown, so you can judge it yourself |
| Corporate network blocks the voice connection | WebRTC needs outbound UDP or TURN-friendly networks; try another network |
