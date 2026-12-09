# Development progress

## Phase 4: Gemini, provider switching and writing practice — implemented (2026-12-08)

### Implemented
- **Google Gemini Live voice.** Choose Gemini in Settings and voice sessions run on `gemini-4-live` (or `gemini-3.8-live`). The backend mints a **single-use ephemeral token** (`POST /v1beta/auth_tokens`) that is locked to the exact session setup (model, voice, coach instructions, transcription, turn detection), so the browser never sees your key and can't change the coach. The browser connects to Google over WebSocket, streams 16 kHz PCM from the microphone (AudioWorklet), plays the coach's 24 kHz audio without gaps, handles barge-in (`interrupted`), and saves both sides' transcripts as you talk. Token usage per turn (`usageMetadata`) is priced with Gemini's audio/text prices. Long sessions: context-window compression is on, and when Google sends `goAway` the app reconnects with the latest session-resumption handle.
- **Gemini for everything else too.** Sessions recorded with Gemini get their report from Gemini (`gemini-3.5-flash-lite` by default; `gemini-2.5-flash-lite` and `gemini-3.8-flash` selectable), practice sentences are read out with Gemini TTS (WAV), and practice recordings are transcribed by Gemini. Old sessions keep using the provider they were recorded with.
- **Practice recordings are now 16 kHz WAV** (converted in the browser), because Gemini doesn't accept WebM. Works for OpenAI too.
- **Provider switching.** Settings has an "AI provider" choice. Switching resets the model, voice and report model to that provider's defaults. Keys for both providers can be saved; each is validated with the provider before it is saved (Gemini: the key must list models and be able to mint a Live token).
- **Provider comparison** (Settings → Compare providers): connection type, default models, audio prices, voices, transcription, pronunciation support, and **your own numbers per provider** (sessions, speaking minutes, average score, writing checks, estimated cost). `GET /api/providers/compare`.
- **Writing Practice** (new menu item, was "coming in Phase 4"): choose sentence / paragraph / email / chat message, optionally say who it's for, and submit. You get the original **side by side** with Corrected, Natural and Professional versions (copy button), every change with a plain-English explanation and category, better word choices, and 3 rewriting exercises built from your own mistakes. Answers that match the model answer are accepted instantly; other answers are judged by the provider's small feedback model. History of your writing, delete, and **repeated writing mistakes** across texts. Uses your selected provider and report model.
- **How to Use guide** (menu item right below Settings, `/guide`): setup, choosing a provider, voice sessions, reports, mistake notebook, vocabulary, writing, progress tracking, a 20-minute daily routine, privacy and costs, and troubleshooting, with links into each page.

### Tests
- Backend: **156 passing** (`pytest`). New: Gemini key validation and error mapping, ephemeral token locked to the setup, Gemini analysis / truncated output / TTS (incl. fallback request shape) / WAV transcription, Gemini Live usage pricing, provider switching, writing endpoints (submit, exercises with and without AI, history, repeated mistakes, delete, validation, provider choice), provider comparison with real usage.
- Frontend: **87 passing** (Vitest). New: Gemini Live transport (setup, audio streaming, turn grouping, late transcripts, usage per turn, barge-in, pause, goAway resume, errors), PCM/WAV helpers, Settings provider switch and comparison, Writing Practice flows, guide page, menu order. Typecheck, lint and production build pass.
- **End-to-end in real Chrome** against a local stand-in for Google's API (Google isn't reachable from the build environment): invalid Gemini key rejected → valid key saved → switch to Gemini → full voice session over a real WebSocket (setup sent first, 16 kHz PCM streamed, 4 learner turns and coach replies transcribed in order, usage priced) → Gemini report → Gemini TTS → WAV practice recording → writing check with side-by-side versions, copy, exercises, repeated mistakes → comparison table → guide. The OpenAI flow (Phase 3 browser check) was re-run afterwards and still passes.

### Not yet verified
- Real Google Gemini calls (Live WebSocket, ephemeral tokens, generateContent, TTS). Request shapes follow Google's current documentation (checked 2026-12-08). First live run is yours: start with a short Gemini session.
- Real OpenAI calls remain unverified from here, as before.

### Known limitations
- Gemini doesn't report speaking time per turn, so speaking rate (part of fluency) shows "Not measured" for Gemini sessions; the other fluency numbers still work.
- Gemini Live's input transcript sometimes arrives a moment after the coach starts replying; the app waits ~1 s for it. Rarely, a late fragment may be shown as a separate turn.
- Reconnect after `goAway` uses Google's session resumption with the same token. If Google refuses it, the session ends as "connection lost" with everything said so far saved.
- Pronunciation is still not scored by either provider.
- Writing checks are not part of the voice-session analytics charts (they have their own history and repeated-mistakes list).

## Phase 3: Progress tracking — implemented (2026-12-08)

### Implemented
- **Mistake Notebook** (was Sentence Practice; old links redirect): every correction from every report, with search, mistake-type filters with counts, filter by session, "Show more" paging, plus everything from Phase 2 (listen, record, compare, mark learned).
- **Vocabulary notebook**: suggested words and phrases from all reports, To learn / Learned / All, search, listen to the example sentence, mark learned.
- **Progress Analytics**: practice streak (local time), speaking time, mistakes corrected, words learned, improvement since your first reports, weekly practice chart, grammar / vocabulary / fluency trend chart (with a table view), recurring mistakes with trend (improving / getting worse / steady), practice recommendations, weekly table.
- **Dashboard**: streak, words learned, weekly chart, score trend, top recommendations, most frequent mistakes.
- **Practice History**: filter by topic.
- All numbers are computed from your saved sessions, reports and practice; nothing is estimated or invented. Empty states explain what to do first.

### Tests
- Backend: 10 new tests (analytics, streaks, recurrence, recommendations, vocabulary, filters). Frontend: notebook search/filter/paging, vocabulary, analytics page. Browser check: two analysed sessions → filters, search, vocabulary listen, analytics tiles and chart tooltip, recommendations, history filter.

### Notes
- Charts use Recharts: run `npm install` in `frontend/` after updating.

## Phase 2: Feedback reports and sentence practice — implemented (2026-12-08)

### Implemented
- **Session analysis.** When a session ends (and you said at least 25 words over 2+ turns), a background job sends the transcript (text only) to your provider's Responses API with a strict JSON schema. Default model `gpt-6.1-terra`; `gpt-6-luna` (cheaper) and `gpt-6.2-sol` (strongest) can be picked in Settings. Auto-analysis can be turned off; "Analyse this session" runs it on demand. Pending jobs resume after a restart. Failed reports can be retried.
- **Report** on the session page: summary, strengths, top 5 areas to improve, every correction with the **original sentence kept** next to corrected / natural / professional versions and an explanation, better word choices, repeated mistakes (2+ times), 3 exercises, vocabulary to practise, and a recommended next topic (one click starts it).
- **Scores, without overclaiming:**
  - Grammar = share of your sentences with no grammar error (naturalness suggestions don't lower it).
  - Vocabulary = the AI trainer's estimate, with a rough CEFR level.
  - Fluency = measured from your own data: words per turn, filler words, repeated words and, when timing is available, speaking rate. Speaking time per turn now comes from OpenAI's voice-activity events (`speech_ms` on each of your messages).
  - Pronunciation = **Not assessed.** OpenAI gives no reliable pronunciation score, so none is shown.
  - Overall = average of the assessed scores. Each score card says how it was calculated.
- **Sentence Practice** page (new menu item): To practise / Learned / All, filter by session. For each sentence: Listen (OpenAI `gpt-4o-mini-tts` in your coach's voice, generated once and cached in `backend/data/tts_cache/`), choose corrected / natural / professional, **record yourself** (up to 20 s), see what was heard with a word-by-word comparison, and get guidance. An attempt counts as correct only if every word matches (ignoring case, punctuation, contractions and "um/uh"). If you repeat the original mistake you get targeted guidance (from `gpt-6-luna`, with a built-in fallback message). Mark as Learned / Practise Again. Attempts and status are kept as history.
- **Privacy:** practice recordings are transcribed and discarded; only the transcript of each attempt is stored. No raw audio is stored anywhere. Settings explains what is sent to the provider.
- Dashboard shows average grammar / vocabulary / fluency over the last 10 reports and sentences to practise. History shows each session's report score.
- Analysis cost is estimated per report from the token counts OpenAI returns.

### Tests
- Backend: **118 passing** (26 new for analysis, scoring, report endpoints, auto-analysis, restart recovery, sentence practice, speech cache, recording validation). `pytest`.
- Frontend: **61 passing** (report page states, sentence practice recording flow with a fake MediaRecorder, speaking-time capture). Typecheck, lint and production build pass.
- End-to-end in real Chrome against a simulated OpenAI: session → automatic report → listen → record → "same mistake" guidance → mark learned → dashboard and history updated.

### Not yet verified
- The real OpenAI calls for analysis, speech and transcription of practice recordings (OpenAI isn't reachable from the build environment). First live run is yours. Request shapes follow OpenAI's current docs.

### Known limitations
- Pronunciation is not scored (by design, see above).
- Speaking rate needs speaking-time data; sessions recorded before Phase 2 show "Not measured".
- Re-analysing a report is blocked once you've practised its sentences (it would replace them and lose your practice history).
- Practice recognition depends on the transcription model: if it "hears" a word you didn't say, the attempt can be marked wrong. What was heard is always shown.
- Mistake Notebook search/filters across all sessions, Vocabulary module and progress charts are Phase 3.

## Phase 1.1: Speech recognition accuracy (2026-12-08)

Feedback from the first live session: about half of the learner's sentences were transcribed incorrectly.

Changes:
- Default transcription model is now **`gpt-transcribe`** (OpenAI's newer model, better with accents and noise). The old default `gpt-4o-mini-transcribe` is less accurate and is being retired in Feb 2027. Migration `0002` moves existing settings off it. `gpt-live-transcribe` is offered as an alternative.
- The transcription model now gets context: the speaker is an English learner, and it must transcribe **verbatim, keeping grammar mistakes** (needed for Phase 2 corrections).
- Language hint uses the right field per model (`languages: ["en"]` for the new models, `language: "en"` for older ones).
- New **Microphone** setting (Laptop/desk, Headset, Off) chooses OpenAI's noise reduction (`far_field` / `near_field` / none). Phase 1 always used `near_field`, which is meant for headsets and can swallow words on a laptop mic.
- Browser noise suppression is now off by default (OpenAI's noise reduction does that job; running both can clip quiet syllables). Echo cancellation and auto gain stay on.
- If OpenAI rejects a transcription option, the backend retries with a simpler config, then with `gpt-4o-transcribe`, so practice never fails because of it.
- Coach prompt `coach-v2`: if the coach didn't catch something, it asks the learner to repeat instead of guessing.

Tests: backend 92 passing, frontend 50 passing.

Note: the coach model listens to your audio directly. The on-screen transcript comes from a separate speech-to-text model, so the coach can understand you correctly even when the transcript shows a mistake.

## Phase 1: Foundation and voice conversation MVP — implemented (2026-12-08)

### Implemented
- [x] Monorepo structure, README, docs, `.gitignore`, `.env.example`, `scripts/init_env.py`
- [x] FastAPI backend: config, JSON logging with secret redaction, error model, CORS, rate limiting, HTTP retries and timeouts
- [x] SQLite + SQLAlchemy async + Alembic (initial migration, auto-migrate on startup)
- [x] BYOK OpenAI key: validate (incl. Realtime access), AES-256-GCM encryption, status, test, replace, remove
- [x] Provider abstraction (backend `RealtimeVoiceProvider`, frontend `VoiceTransport`) with OpenAI implementations
- [x] Ephemeral client secrets with server-side coach instructions, voice, transcription and turn detection
- [x] Coach system prompt (versioned), 10 topics, 3 levels
- [x] Session lifecycle: start, live transcript capture (ordered, idempotent, retried), usage capture, heartbeat, end, refresh/close/crash recovery
- [x] React app: layout and sidebar (future modules shown as disabled), Dashboard (real data only), Voice Practice (setup + live screen), Practice History, Session detail, Settings
- [x] Voice screen: animated mic orb with listening / you speaking / coach speaking / thinking states, connection badge, timer with auto-end, mute, pause, end, volume, live transcript
- [x] Cost estimates from reported usage with a dated price table

### Tests
- Backend: 82 passing (`pytest`) — crypto/tampering, log redaction, key validation paths (valid/401/403/quota/5xx/timeout), settings validation, session start/messages/usage/end, ordering, idempotency, late flush, stale and superseded recovery, rate limits, stats, retry logic, coach prompt for every topic and level. 3 optional live tests (`pytest -m live`).
- Frontend: 48 passing (`npm test`) — WebRTC transport (SDP exchange, auth/rate-limit/network errors, disconnect cleanup, mute, interrupt, unstable/failed connection), server-event mapping, transcript sync (retry, de-dup, unload), session state machine (happy path, mic denied, start failure, connect failure, connection lost, fatal/non-fatal errors, pause excluded from timer, auto-end, usage, refresh recovery, tab close, leaving page, cancel while connecting), Settings and Practice pages, layout, API client.
- Browser end-to-end (headless Chrome, fake microphone): real backend + real WebRTC connection to a simulated Realtime peer: save key (bad key rejected, good key saved), start session, coach greeting, live transcript in correct order, pause, end, history detail and dashboard. Verified no keys appear in backend logs.

### Not yet verified
- A conversation against the **real** OpenAI Realtime API. The development environment could not reach api.openai.com, so this needs one run with your key (see setup guide, "First run"). `pytest -m live` checks key validation and client-secret minting against the real API.

### Known limitations
- Single local user, no login; backend must stay bound to localhost.
- Pronunciation is not assessed (Phase 2, only where a provider supports it reliably).
- Duration is wall-clock time from start to end (pause time included in the stored duration; the on-screen timer excludes it).
- If the connection drops, the session ends; start a new one to continue (no automatic reconnect into the same conversation).
- Transcription quality depends on the selected transcription model; the coach hears your audio directly, so it may understand you even when the transcript shows a small error.
- Price table must be updated by hand when OpenAI changes prices.
- Learning Mode (transcribe → analyse → TTS) is designed for but not built in Phase 1.

### Next (Phase 2, on request) — done, see above
Session analysis report: grammar, sentence improvements (basic / natural / professional), vocabulary, fluency, corrected-sentence practice.
