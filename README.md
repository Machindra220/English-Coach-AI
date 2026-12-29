# English Coach AI

**Your personal AI English speaking and writing coach.** Have real-time voice conversations with an AI trainer about everyday and workplace topics, get a detailed feedback report after every session, practise your own mistakes out loud, build your vocabulary, check your emails and messages, and watch your progress over time.

It runs on your own computer and uses **your own** OpenAI or Google Gemini API key ("bring your own key"), so you only pay the AI provider for what you use: usually a few cents per session.

![Stack](https://img.shields.io/badge/backend-FastAPI-009688) ![Stack](https://img.shields.io/badge/frontend-React%20%2B%20Vite%20%2B%20TypeScript-3178c6) ![AI](https://img.shields.io/badge/AI-OpenAI%20Realtime%20%7C%20Gemini%20Live-7c3aed)

---

## Contents

- [Features](#features)
- [How it works](#how-it-works)
- [Requirements](#requirements)
- [Installation](#installation)
- [First run: add your API key](#first-run-add-your-api-key)
- [Using the app](#using-the-app)
- [Costs](#costs)
- [Privacy and security](#privacy-and-security)
- [Troubleshooting](#troubleshooting)
- [Running the tests](#running-the-tests)
- [Project structure](#project-structure)
- [Documentation](#documentation)

---

## Features

| Area | What you get |
| --- | --- |
| **Voice Practice** | Real-time spoken conversation with an AI coach. 10 topics (daily conversation, office communication, meetings, interviews, presentations and more), 3 levels, adjustable length. Live transcript, mute, pause, volume, timer. |
| **Feedback reports** | After each session: grammar, vocabulary and fluency scores, an estimated CEFR level, every mistake with your **original sentence** next to corrected, natural and professional versions, plain-English explanations, better word choices, repeated mistakes, exercises and a suggested next topic. |
| **Mistake Notebook** | Every mistake from every session, searchable and filterable by type. Listen to the correct sentence, record yourself saying it, see a word-by-word comparison, and mark it as learned. |
| **Vocabulary** | Words and phrases your coach suggested, with a spoken example sentence. Mark them as learned. |
| **AI Presentation Coach** | Practise speaking on camera. On-device computer vision (MediaPipe, in your browser) checks posture, head position, framing and hands, gives calm live tips, and an illustrated male or female coach shows the recommended posture. A summary shows what went well and what to work on. Interview (general, technical, behavioural), presentation and business-meeting modes add the AI voice coach (interviewer, audience or stakeholder) and a combined report with an AI improvement plan. A Progress tab tracks your body language over time. **No video is recorded or sent anywhere.** |
| **AI Learning Studio** | Learn from your own PDF, Word, PowerPoint, Markdown and text files and from public GitHub repositories. Get a learning plan and step-by-step lessons with diagrams, quizzes, flashcards, a revision schedule, notes and hands-on tasks with a mentor, or start from a goal without any material. Read section by section and ask an AI tutor that answers from your material, with links to the source, token counts and estimated cost. Each question sends only a few matching passages. |
| **Writing Practice** | Paste a sentence, paragraph, email or chat message. See it side by side with corrected, natural and professional versions, with every change explained, plus three rewriting exercises built from your own mistakes. |
| **Progress Analytics** | Practice streak, weekly speaking time, grammar / vocabulary / fluency trends, recurring mistakes (improving or getting worse) and personalised recommendations. All numbers come from your own sessions. |
| **Two AI providers** | OpenAI Realtime or Google Gemini Live. Keep keys for both, switch any time, and compare them side by side with your own usage and costs. |
| **Light and dark theme** | Switch with the sun/moon button in the menu or in Settings. Follows your system theme until you choose, and remembers your choice. |
| **How to Use guide** | A step-by-step guide inside the app (menu → How to Use). |

> Pronunciation is shown as "Not assessed": neither provider gives a reliable pronunciation score, so the app doesn't invent one.

## How it works

```
 Browser (React)  ── microphone audio ──►  OpenAI Realtime (WebRTC)  or  Gemini Live (WebSocket)
       │                                   using a short-lived, single-use session key
       │  transcripts, settings, reports
       ▼
 Backend (FastAPI, on your computer) ──► OpenAI / Gemini APIs (reports, speech, transcription)
       │   your API keys are stored here, encrypted
       ▼
 SQLite database (backend/data/)
```

- Your API key **never reaches the browser**. For each voice session the backend asks the provider for a short-lived key that only works for that one session.
- Keys are encrypted (AES-256-GCM) with a `MASTER_KEY` that lives in `backend/.env`, outside the database.
- Audio is **not recorded or stored**. Only the text transcript is saved, on your computer.

## Requirements

| You need | Notes |
| --- | --- |
| **Python 3.11 or newer** | [python.org/downloads](https://www.python.org/downloads/). On Windows, tick "Add Python to PATH" in the installer. |
| **Node.js 20 or newer** | [nodejs.org](https://nodejs.org/) (LTS version). Includes `npm`. |
| **Git** | [git-scm.com](https://git-scm.com/) |
| **A modern browser with a microphone** | Chrome or Edge recommended. Earphones or a headset work best. |
| **An API key** | At least one of: an **OpenAI API key** with billing enabled ([platform.openai.com/api-keys](https://platform.openai.com/api-keys)), or a **Google Gemini API key** ([aistudio.google.com/app/apikey](https://aistudio.google.com/app/apikey)). An API key is separate from a ChatGPT or Gemini app subscription. |

Check your versions:

```bash
python --version     # Python 3.11+   (macOS/Linux: python3 --version)
node --version       # v20+
```

## Installation

### 1. Get the code

```bash
git clone https://github.com/<your-username>/english-coach-ai.git
cd english-coach-ai
```

### 2. Start the backend (terminal 1)

**Windows (PowerShell)**

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python -m scripts.init_env
uvicorn app.main:app --host 127.0.0.1 --port 8000
```

If PowerShell says running scripts is disabled, run this once and try again:
`Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`

**macOS / Linux**

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python -m scripts.init_env
uvicorn app.main:app --host 127.0.0.1 --port 8000
```

`python -m scripts.init_env` creates `backend/.env` with a new random `MASTER_KEY` (only the first time). The database is created and migrated automatically on start. When you see `Application startup complete`, the backend is ready. Leave this terminal open.

### 3. Start the frontend (terminal 2)

```bash
cd frontend
npm install
npm run vision:setup   # once: installs the AI Presentation Coach models (~17 MB) into public/mediapipe/
npm run dev
```

### 4. Create your account

In a new terminal, in the `backend` folder with the virtual environment active:

```bash
python -m scripts.create_user --email you@example.com --name "Your Name"
```

Type a password twice (typing is hidden). **Upgrading from a version without sign-in?** Add `--claim-existing` so your existing history, reports and saved API keys become yours, and run `pip install -r requirements.txt` first. See [docs/LOCAL_SETUP.md](docs/LOCAL_SETUP.md).

To let someone else use the app, create an invite code with `python -m scripts.invite` and send it to them; they enter it on the **Create an account** page.

### 5. Open the app

Go to **http://localhost:5173** and sign in.

Use `localhost`, not your computer's network address: browsers only allow microphone access on `localhost` or HTTPS.

**Next time**, you only need to start both servers again: `uvicorn ...` in `backend` (with the virtual environment activated) and `npm run dev` in `frontend`. After pulling new code, run `pip install -r requirements.txt` and `npm install` again.

## First run: add your API key

1. Open **Settings**.
2. Under **AI provider**, choose **OpenAI** or **Google Gemini**.
3. Paste your key into that provider's card and click **Verify & save**. The key is tested with the provider first and only saved if it works.
4. Set **Your English level**. **Microphone** can stay on Automatic: noise reduction then matches the microphone you use.
5. Open **Voice Practice**, pick a topic and click **Start practice**. Allow microphone access when the browser asks.

You can add keys for both providers and switch at any time. Past sessions keep working with the provider they were recorded on.

## Using the app

A good routine takes about 20 minutes a day:

1. **Dashboard**: check your streak and the top recommendation.
2. **Voice Practice**: have a 10-minute conversation on a topic you need. Answer in full sentences.
3. **Practice History**: open the session's feedback report (ready about a minute after the session ends).
4. **Mistake Notebook**: listen to 3 corrected sentences, say them aloud, and mark them learned when you get them right.
5. **Writing Practice**: check one real email or message before you send it.
6. **Progress Analytics**: once a week, see which mistakes are improving and which need more work.

The in-app **How to Use** page (menu, below Settings) explains every screen in more detail.

### Choosing a provider

| | OpenAI | Google Gemini |
| --- | --- | --- |
| Voice | Very natural voices | Good voices, lower price |
| Your speech is transcribed by | A separate transcription model | The Live model itself |
| Noise reduction (automatic) | At OpenAI, matched to your microphone | In your browser |
| Upload while you speak | up to 32 kbit/s, best on slow connections | about 360 kbit/s |
| Audio price (per 1M tokens, in / out) | about $10 / $20 (mini model) | about $3 / $12 |
| Free tier | No | Yes (Google may use free-tier data to improve its products) |

Settings → **Compare providers** shows this table with your own sessions, scores and costs.

## Costs

You pay your AI provider directly. The app shows an **estimated** cost for each session and report, calculated from the token counts the provider returns and a dated price table in `backend/app/services/pricing.py`. Estimates can differ from your bill; always check your provider's usage page:

- OpenAI: [platform.openai.com/usage](https://platform.openai.com/usage)
- Gemini: [aistudio.google.com](https://aistudio.google.com/)

Tip: set a monthly spending limit with your provider.

## Privacy and security

- **API keys** are encrypted in the local database with `MASTER_KEY` from `backend/.env`. They are never sent to the browser, never logged, and never stored in browser storage.
- **Keep `backend/.env` private.** It is listed in `.gitignore`, so it isn't committed. If you lose it or change `MASTER_KEY`, just enter your API keys again in Settings.
- **Audio** is never recorded or stored. Practice recordings are sent for transcription and then discarded; only the transcript is kept.
- **Camera (AI Presentation Coach):** analysed in your browser only. No video or images are recorded, stored or sent to any AI provider; only summary numbers are saved locally. In voice modes your voice goes to your AI provider as in Voice Practice, and the improvement plan sees only those summary numbers, your transcript and the report. See [camera privacy](docs/camera-privacy-and-security.md).
- **What is sent to the provider:** your voice during a session, transcripts for feedback reports, and text you submit in Writing Practice.
- **AI Learning Studio:** files stay on your computer. After you agree, separately for each collection, passages of the text, your questions, answers in your own words, work you hand in and, after a separate question, voice recordings are sent to your AI provider. See [security and privacy](docs/SECURITY_AND_PRIVACY.md).
- **Your data stays on your computer**, in `backend/data/` (also ignored by git). To delete everything, stop the backend and delete that folder.
- **Accounts:** every page and API needs a sign-in. Passwords are hashed with Argon2id; the sign-in lives in an HttpOnly cookie that page scripts can't read; each user only sees their own data and API keys. Registration needs an invite code by default. See [authentication architecture](docs/AUTHENTICATION_ARCHITECTURE.md).
- **Web security:** CSRF tokens on every change, a Content-Security-Policy and other security headers, request size and rate limits. See the [security review](docs/SECURITY_REVIEW.md).
- The backend listens only on `127.0.0.1` (this computer). Before putting it on the internet, follow the production deployment guide (coming in the final phase).

## Troubleshooting

| Problem | What to do |
| --- | --- |
| **"Key rejected"** | Create a new key. For OpenAI, check that billing is set up. For Gemini, make sure the key is from AI Studio and the Generative Language API is enabled. |
| **"Your quota is used up"** | Add credit (OpenAI) or check your plan and limits (Gemini). |
| **Microphone doesn't work** | Use `http://localhost:5173`. Allow the microphone in the browser's site settings (padlock icon in the address bar). Check the right microphone is selected in your system's sound settings. |
| **Presentation Coach: "model files are not installed"** | Run `npm run vision:setup` in `frontend`, then restart `npm run dev`. |
| **Presentation Coach: camera blocked or busy** | Allow the camera in the site settings (address bar) and close other apps using it (Teams, Zoom, another tab). |
| **The coach misses some of my words** | Use earphones or a headset. If words get cut off, choose your microphone yourself in Settings, or try the other provider. |
| **The voice connection drops** | The app reconnects by itself. On a slow line use OpenAI, which needs far less upload than Gemini. |
| **The page shows "Failed to fetch" / can't reach the backend** | Make sure the backend terminal is running and shows `Application startup complete` on port 8000. |
| **`MASTER_KEY` error on start** | Run `python -m scripts.init_env` in `backend` (with the virtual environment active). |
| **A feedback report failed** | Open the session in Practice History and press **Try again**. |
| **PowerShell won't activate the virtual environment** | `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`, then try again. |
| **Port 8000 or 5173 is in use** | Close the other program, or start uvicorn with `--port 8001` and the frontend with `$env:VITE_BACKEND_URL="http://127.0.0.1:8001"; npm run dev` (PowerShell) / `VITE_BACKEND_URL=http://127.0.0.1:8001 npm run dev` (macOS/Linux). |

More help: [docs/setup-guide.md](docs/setup-guide.md).

## Running the tests

The tests use mocked providers, so they need no API key and cost nothing.

```bash
# Backend (from backend/, virtual environment active)
pip install -r requirements-dev.txt
pytest

# Frontend (from frontend/)
npm test             # unit and component tests
npm run typecheck
npm run lint
npm run build        # production build
```

Optional checks against the real OpenAI API (small cost): set `OPENAI_API_KEY` in your shell, then run `pytest -m live` in `backend`.

## Project structure

```
backend/
  app/
    api/routes/      HTTP endpoints (sessions, reports, practice, vocabulary, analytics, writing, settings)
    services/        business logic
    ai_providers/    OpenAI and Gemini integrations behind one interface
    learning/        reading documents and repositories, search, tutor prompts
    analysis/        feedback prompts, schemas, fluency metrics, sentence comparison
    models/          database tables (SQLAlchemy)
    core/            config, encryption, logging with key redaction, rate limiting
  alembic/           database migrations
  tests/             pytest suite
frontend/
  src/
    pages/           one file per screen
    services/voice/  OpenAI WebRTC and Gemini Live voice transports
    components/      UI, charts, coaching and settings components
docs/                architecture, setup, API, database design, progress log
```

## Documentation

- [Architecture](docs/architecture.md)
- [Setup guide](docs/setup-guide.md)
- [API documentation](docs/api-documentation.md) (also live at http://127.0.0.1:8000/docs while the backend runs)
- [Database design](docs/database-design.md)
- [Authentication architecture](docs/AUTHENTICATION_ARCHITECTURE.md)
- [Local setup with sign-in](docs/LOCAL_SETUP.md)
- [Security review](docs/SECURITY_REVIEW.md) and [security configuration](docs/SECURITY_CONFIGURATION.md)
- [Development progress and known limitations](docs/development-progress.md)
- AI Learning Studio: [user guide](docs/AI_LEARNING_STUDIO_USER_GUIDE.md), [how the tutor teaches](docs/AI_TUTOR_LEARNING_WORKFLOW.md), [progress and assessment](docs/LEARNING_PROGRESS_AND_ASSESSMENT.md), [learning journal](docs/LEARNING_JOURNAL.md), [voice learning](docs/VOICE_BASED_LEARNING.md), [analytics and goals](docs/LEARNING_ANALYTICS.md), [architecture](docs/AI_LEARNING_STUDIO_ARCHITECTURE.md), [documents and retrieval](docs/DOCUMENT_INGESTION_AND_RAG.md), [GitHub repositories](docs/GITHUB_REPOSITORY_LEARNING.md), [tokens and costs](docs/TOKEN_AND_COST_OPTIMIZATION.md), [benchmark](docs/BENCHMARK_REPORT.md), [slow connections and noise reduction](docs/LOW_BANDWIDTH_AND_AUDIO.md), [security and privacy](docs/SECURITY_AND_PRIVACY.md)
- AI Presentation Coach: [architecture](docs/body-language-coach-architecture.md), [feature guide](docs/body-language-feature-guide.md), [camera privacy](docs/camera-privacy-and-security.md), [future enhancements](docs/future-enhancements.md)
