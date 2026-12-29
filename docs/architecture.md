# Architecture

## Overview

```
Browser (React)                                      OpenAI Realtime API
  pages -> hooks -> useVoiceSession (state machine)          ^
                 |                \                          |  audio + events (WebRTC)
            React Query      VoiceTransport (OpenAI WebRTC) -+  using a short-lived ek_ key
                 | REST /api (Vite proxy)
FastAPI backend
  api (routers) -> services -> repositories -> SQLite (SQLAlchemy async, Alembic)
                     |
                ai_providers (interface + OpenAI implementation) --> OpenAI REST (permanent key)
```

## Key decisions

### 1. Audio goes browser to OpenAI directly; the backend only mints short-lived keys
The browser opens a WebRTC connection straight to `https://api.openai.com/v1/realtime/calls`. Before that, the backend calls `POST /v1/realtime/client_secrets` with the user's permanent key and returns a client secret (`ek_...`) that expires in 10 minutes (configurable). The coach instructions, voice, transcription model and turn detection are **locked into that secret on the server**, so the browser can't change the coach prompt and never sees the permanent key.

Why not proxy audio through the backend? It adds latency and server load for no benefit in a local app. WebRTC also gives echo cancellation and jitter handling for free.

### 2. Transcript is saved while you talk
The Realtime data channel emits final transcript events for both speakers. The frontend queues them in `TranscriptSync` and posts small batches to `/api/sessions/{id}/messages`. Saves are idempotent (unique `provider_item_id` per session) and failed saves are retried. On tab close a `keepalive` request saves what is left. A refresh therefore loses at most a few seconds.

**Ordering:** the learner's transcript is produced asynchronously and can arrive *after* the coach starts replying. The frontend assigns each item its position when `conversation.item.added` arrives and sends that `sequence` with the message, so stored transcripts are in true conversation order.

### 3. Provider independence
- Backend: `app/ai_providers/base.py` defines `RealtimeVoiceProvider` (`validate_key`, `create_realtime_credentials`), normalized errors (`InvalidApiKey`, `InsufficientPermissions`, `QuotaExceeded`, `ProviderRateLimited`, `ProviderUnavailable`) and `ProviderInfo` (models, voices, capabilities). `registry.py` maps provider ids to implementations. Nothing outside `ai_providers/openai/` knows OpenAI URLs or payloads.
- Frontend: `services/voice/types.ts` defines `VoiceTransport` and normalized `VoiceEvent`s (`user_speech_started`, `transcript_final`, `usage`, ...). `createTransport()` picks the implementation named by the backend (`transport: "openai-webrtc"`).
- Adding Gemini Live (Phase 4) = one backend provider class + one frontend transport, registered in each registry.

### 4. API key security
- Keys are validated with the provider before saving (`GET /models`, then a 10-second client secret for the selected realtime model to confirm Realtime access).
- Stored with **AES-256-GCM** (`app/core/crypto.py`). The 32-byte master key lives in `backend/.env` (`MASTER_KEY`), never in the database. The ciphertext is bound to `user:{id}:provider:{name}` as associated data, so copying it to another row fails.
- No endpoint ever returns a key; the UI shows only the last 4 characters.
- The JSON log formatter redacts `sk-...`, `ek_...`, Google keys, bearer tokens, and sensitive field names.
- The session-start response carries `Cache-Control: no-store`.

### 5. Session lifecycle and reliability
Frontend state machine (`hooks/useVoiceSession.ts`):
`idle -> requesting_mic -> connecting -> live (<-> paused) -> ending -> ended`, or `error`.

- Microphone permission is requested **before** a backend session is created, so a denied mic never creates a session or mints a key.
- Every exit path (End, time limit, error, connection lost, cancel while connecting, leaving the page, closing the tab) stops the mic tracks, closes the data channel and peer connection, flushes the transcript and ends the backend session.
- Network: brief WebRTC drops show "Connection unstable"; if not recovered in 10 s, or if the Gemini socket closes, the browser asks the backend for a new connection to the same session (5 tries). Only then does it end as `connection_lost`, keeping the transcript. See [LOW_BANDWIDTH_AND_AUDIO.md](LOW_BANDWIDTH_AND_AUDIO.md).
- Refresh: the active session id is kept in `sessionStorage`; on reload it is ended as `page_refresh` and the user is told.
- Backend safety nets: starting a new session marks any other active one `interrupted` (`superseded`); active sessions without activity (heartbeat every 60 s) for `STALE_SESSION_MINUTES` are marked `interrupted` at startup and when history is listed.
- Pause mutes the mic, cancels the coach's current reply and clears buffered audio. Paused time doesn't count toward the session timer.

Backend: provider calls use timeouts and retry with backoff for network errors, 5xx and 429 (except `insufficient_quota`). Session creation is rate limited (default 6/minute). Every write is a single transaction.

### 6. The coach
`app/prompts/coach.py` holds a versioned system prompt (`PROMPT_VERSION`, stored on each session). It tells the model to behave like a friendly trainer: short turns, follow-up questions, no correction of every slip, brief corrections of important mistakes at natural moments, level-appropriate vocabulary. Topic and level blocks come from `app/prompts/catalog.py`. Speech speed is slightly slower for Beginner. Turn detection uses `semantic_vad` with low eagerness so learners can pause to think mid-sentence.

### 7. Cost control
- Default models are the lower-cost `gpt-realtime-2.1-mini` and `gpt-transcribe`; both selectable in Settings.
- The browser forwards `response.done` usage to the backend, which stores tokens and an **estimated** cost from a dated price table (`app/services/pricing.py`). Models without a verified price show no estimate rather than a guess.
- Sessions have a planned duration and end automatically.
- The voice context is limited (`REALTIME_CONTEXT_TOKENS`), and text calls are never repeated after a timeout. See [TOKEN_AND_COST_OPTIMIZATION.md](TOKEN_AND_COST_OPTIMIZATION.md).

### 8. Single local user (Phase 1)
All tables carry `user_id`, but there is no login yet: the backend creates one local user at startup and binds to `127.0.0.1`. Add authentication before exposing the backend on a network.

### 9. Database portability
SQLAlchemy 2.0 async with only portable types; Alembic migrations (`render_as_batch` for SQLite). Switching to PostgreSQL means setting `DATABASE_URL=postgresql+asyncpg://...` and installing `asyncpg`. Migrations run automatically at startup (`AUTO_MIGRATE=true`) or manually with `alembic upgrade head`.

### 10. Feedback analysis (Phase 2)
- `TextAIProvider` (in `ai_providers/base.py`) has three operations: `generate_json` (structured output), `transcribe`, `synthesize_speech`. `OpenAITextProvider` implements them with the Responses API (`text.format` = strict JSON schema, `store: false`), `/audio/transcriptions` and `/audio/speech`.
- `POST /sessions/{id}/end` queues a report. `AnalysisRunner` is a single in-process worker (asyncio task) started in the app lifespan; it re-queues pending/running reports at startup. No extra infrastructure (Redis, Celery) is needed for a local single-user app.
- Scores are split by what can honestly be measured: grammar from counted sentences, fluency from measured numbers (`analysis/fluency.py`), vocabulary from the model's judgement, pronunciation not assessed.
- Sentence practice compares what was heard with the target deterministically (`analysis/compare.py`), so "correct" never depends on an AI opinion. The AI is only used to word the guidance when the attempt is wrong.
- The transcription prompt for practice attempts never includes the target sentence, so the recogniser isn't nudged into "hearing" the right answer.

### 11. Progress analytics (Phase 3)
`AnalyticsService` computes streaks, weekly totals, score trends, recurring mistakes and recommendations on request from sessions, reports, corrections and vocabulary. The browser sends its time-zone offset so days and weeks are local. Charts are Recharts with a table alternative.

### 12. Google Gemini (Phase 4)
- **Voice:** the backend calls `POST /v1beta/auth_tokens` with your key and gets a single-use ephemeral token whose `liveConnectConstraints` lock the model and the whole setup (voice, coach instructions, transcription, turn detection, context compression, session resumption). The browser receives the token and the same setup, opens `BidiGenerateContentConstrained` over WebSocket, sends the setup first, then streams 16 kHz PCM from an AudioWorklet and plays 24 kHz PCM through Web Audio. `GeminiLiveTransport` maps Gemini's messages to the same `VoiceEvent`s as OpenAI, so the session logic, transcript saving and UI didn't change.
- **Text:** `GeminiTextProvider` implements structured JSON (`responseJsonSchema`), transcription of short recordings and TTS (WAV). Each session's reports and practice use the provider the session was recorded with; the selected provider is used for new sessions and writing.
- **Switching:** `preferred_provider` in settings. Switching resets models/voice to the provider's defaults.

### 13. Writing practice (Phase 4)
`WritingService` sends the text (with its type and audience) to the selected provider with a strict schema and stores the original, three improved versions, explained changes, word suggestions and exercises. Exercise answers equal to the model answer (ignoring case and punctuation) are accepted without an AI call; others are judged by the provider's small feedback model.

### 14. AI Presentation Coach (body language)
A camera-only module (`/presentation`) that runs MediaPipe Pose, Face and Hand Landmarker **in the browser**, turns landmarks into observable conditions (head direction, shoulder level, slumping, leaning, framing, light, hands), shows live tips with sustain times and cooldowns, and saves a numbers-only summary to `presentation_sessions`. No frames or images leave the browser. Phase 2 voice modes (interview, presentation, meeting) run the normal voice session alongside with hidden `pc_*` topics, link it via `practice_session_id`, reuse its communication report, and add an evidence-checked AI improvement plan written by the background runner from the stored numbers, report and transcript. Details: [body-language-coach-architecture.md](body-language-coach-architecture.md).

### 15. Light and dark theme
One theme system for the whole app (`frontend/src/theme/`). Colours are CSS variables in `styles/index.css`; a `.dark` class on `<html>` swaps their values, and Tailwind's `dark:` variant is mapped to that class (`@custom-variant dark`). The preference (`light`, `dark` or `system`) is stored in `localStorage` under `english-coach.theme`; `system` follows `prefers-color-scheme` live. An inline script in `index.html` applies the class and `color-scheme` before React loads, so there is no flash. Components use tokens only (no hard-coded colours); charts read their colours from `useChartTheme()`. New UI should use the tokens (`bg-surface`, `text-muted-foreground`, `border-border`, …) so it works in both themes.

## Adding another provider
Add `ai_providers/<name>/` implementing `RealtimeVoiceProvider` and `TextAIProvider`, register it in `registry.py`, add prices to `pricing.py`, and (if the browser protocol differs) a transport in `frontend/src/services/voice/` selected by `connection.transport`.

## Code map

| Path | Purpose |
| --- | --- |
| `backend/app/main.py` | App factory, lifespan (migrations, default user, stale-session recovery), CORS |
| `backend/app/api/routes/` | Thin routers: health, catalog, settings/providers, sessions (+ report), practice, stats |
| `backend/app/services/` | Settings, provider keys, session lifecycle, pricing |
| `backend/app/ai_providers/` | Provider interface, registry, OpenAI implementation |
| `backend/app/prompts/` | Coach prompt, topics, levels |
| `backend/app/core/` | Config, crypto, logging/redaction, HTTP retry, rate limiter, errors |
| `frontend/src/services/voice/` | Transport interface, OpenAI WebRTC transport, Gemini Live transport (`gemini/`), transcript sync |
| `backend/app/ai_providers/gemini/` | Gemini Live tokens + setup, Gemini text/transcription/TTS |
| `backend/app/services/analytics_service.py`, `vocabulary_service.py` | Phase 3 analytics and vocabulary notebook |
| `backend/app/services/writing_service.py`, `comparison_service.py` | Phase 4 writing practice and provider comparison |
| `frontend/src/hooks/useVoiceSession.ts` | Session state machine |
| `frontend/src/pages/` | Dashboard, Voice Practice, History, Session detail (report), Mistake Notebook, Vocabulary, Progress Analytics, Writing Practice, Settings, How to Use |
| `backend/app/analysis/` | Analysis prompt + schema, fluency metrics, attempt comparison, background runner |
| `backend/app/services/analysis_service.py`, `practice_service.py` | Reports; sentence practice (speech, attempts, status) |
| `frontend/src/components/coaching/` | Report view, correction card, listen button, report badge |
| `frontend/src/hooks/useRecorder.ts` | Records one short practice clip in memory |
| `frontend/src/pages/PresentationCoachPage.tsx`, `hooks/useCamera.ts`, `hooks/useBodyAnalysis.ts` | AI Presentation Coach page, camera and analysis loop |
| `frontend/src/services/vision/`, `components/presentation/` | On-device body-language analysis, live tips, summary; illustrated coach |
| `backend/app/services/presentation_service.py`, `api/routes/presentation.py` | Stores presentation summaries |
