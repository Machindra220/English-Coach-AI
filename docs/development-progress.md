# Development progress

## Optimisation and final tests of the learning section (Phase 4 of 4) — implemented (2026-12-29)

- First practice of a topic is made from the saved lesson, faster revision page, detailed AI use in Analytics, unsent recordings survive leaving the page, heading order for screen readers on all pages.
- No migration, no new packages. Benchmark: [BENCHMARK_REPORT.md](BENCHMARK_REPORT.md), tests: [IMPLEMENTATION_PROGRESS.md](IMPLEMENTATION_PROGRESS.md).

## Learning analytics and goals (Phase 3 of 4) — implemented (2026-12-29)

- Analytics and Goals in the AI Learning Studio, today's goal on the Overview, one rule for levels with history, AI summary only after a click.
- Migration `0015`. No new packages. Details: [LEARNING_ANALYTICS.md](LEARNING_ANALYTICS.md), tests: [IMPLEMENTATION_PROGRESS.md](IMPLEMENTATION_PROGRESS.md).

## Voice Learning (Phase 2 of 4) — implemented (2026-12-29)

- Explain a topic in your own words and get one evaluation, technical understanding and English apart; listen to saved lessons section by section with spoken answers.
- The retiring models `gpt-4o-transcribe` and `gpt-4o-mini-transcribe` are no longer used, also not as a fallback.
- Migration `0014`. No new packages. Details: [VOICE_BASED_LEARNING.md](VOICE_BASED_LEARNING.md), tests: [IMPLEMENTATION_PROGRESS.md](IMPLEMENTATION_PROGRESS.md).

## Learning journal and activity (Phase 1 of 4) — implemented (2026-12-29)

- Journal with automatic entries (no AI), own entries with autosave, search and filters; Help me reflect; measured study time; Overview page.
- Migration `0013`. No new packages. Details, tests and token figures: [IMPLEMENTATION_PROGRESS.md](IMPLEMENTATION_PROGRESS.md).

## Listen buttons without OpenAI's speech model — implemented (2026-12-29)

- OpenAI switches off `gpt-4o-mini-tts` on 6 January 2027 and has no replacement for the same endpoint. Listen in the Mistake Notebook, Sentence Practice, Vocabulary and reports now uses the voice of the browser: free, no tokens, no key needed.
- With Gemini the coach's AI voice stays. The browser's voice takes over when it isn't available.
- New card **Settings → Reading voice**: choose a voice and test it. Only voices of this computer are used automatically; online voices send the text to the maker of the browser and are used only when chosen.
- No database change, no new package.

## AI Learning Studio, Phase 4: optimisation and hardening of the whole app — implemented (2026-12-28)

### Implemented
- Fewer tokens in the whole app, repeated requests without paying twice, limited voice context, usage overview in Settings (`TOKEN_AND_COST_OPTIMIZATION.md`, with before and after).
- Slow connections: pages load separately, long caching, Brotli and gzip, patient time limits, offline notice, voice reconnects by itself, less audio data (`LOW_BANDWIDTH_AND_AUDIO.md`).
- Automatic noise reduction (new default of the Microphone setting).
- Security review of the complete app: seven small findings fixed (`SECURITY_REVIEW.md`).
- Migration `0012` (Microphone "Laptop" becomes "Automatic"). No new packages. New setting `REALTIME_CONTEXT_TOKENS`.

### Tests
- Backend: **426 passing**. Frontend: **255 passing**. Typecheck, lint and build pass.
- Browser runs (Chrome, stand-ins for OpenAI, Gemini and GitHub): the full Phase 1 to 3 flows; a slow connection (400 kbit/s) with a lost reply and an offline moment; a voice session with fan noise and a dropped connection; 41 security checks.

### Not yet verified
- Real OpenAI, Gemini and GitHub, a real microphone, and the app on Windows.

### Next
- Learning journal and explaining back by voice. Separately: the production setup (login project, Phase 4).


## AI Learning Studio, Phase 3: practice and assessment — implemented (2026-12-27)

### Implemented
- Quizzes with six kinds of questions; open answers checked point by point by AI; understanding per topic that needs several questions on several days.
- Flashcards (generated and your own), configurable revision intervals, Revision page and dashboard card, recap from saved content.
- Notes, and **Save to notes** for answers and explanations.
- Hands-on tasks with hints one at a time, review of handed-in work, solution only on request. Code is never run.
- Roadmap from a goal without material.
- Migration `0011` (five new tables, nullable columns on `learning_topics`). No new packages. New setting `LEARNING_REVIEW_DAYS`.

### Tests
- Backend: **397 passing** (+20). Frontend: **255 passing** (+12). Typecheck, lint and build pass.
- Browser run (Chrome, stand-ins for OpenAI and GitHub): all new screens and the full Phase 2 run again; 1366 and 390 px wide, light and dark; all existing pages open.

### Not yet verified
- Real OpenAI and Gemini calls and the app on Windows.

### Known limitations
- See `AI_LEARNING_STUDIO_ARCHITECTURE.md`. Learning journal and voice explain-back come after Phase 4.


## AI Learning Studio, Phase 2: guided lessons — implemented (2026-12-27)

### Implemented
- Learning plan made by AI or from the outline (free); "Teach me this" for one section; edit, reorder, new plan without losing progress.
- Step-by-step lessons with sources, diagram, exercise and check questions; Explain again, Simplify, More examples, Draw it, Explain the code, Deep dive. All saved and reused.
- Web resources on request (OpenAI only) with checked links. Progress and resume on the dashboard.
- Ask AI follows the open topic and accepts pasted code and errors (8,000 characters).
- Migration `0010` (five new tables, one nullable column). No new packages.

### Tests
- Backend: **377 passing** (+21). Frontend: **255 passing** (+15). Typecheck, lint and build pass.
- Browser run (Chrome, stand-ins for OpenAI): plan, lesson, reload and resume, explanations, resources, completion, new plan; 1366 and 390 px wide, both themes; all existing pages open.

### Not yet verified
- Real OpenAI and Gemini calls, real web search, and the app on Windows.


## AI Learning Studio, Phase 1: foundation — implemented (2026-12-27)

### Implemented
- New menu item **AI Learning Studio**: dashboard, new collection, learning page (outline, reader, Ask AI; tabs on phones), light and dark.
- PDF, DOCX, PPTX, Markdown, TXT and public GitHub repositories, read in the background with progress, retry, update and delete.
- Keyword search plus embeddings, at most 6 passages per question, answers with clickable sources, conversation memory, resume.
- Consent per collection and provider, keyword-only mode, tokens and estimated cost for every call.
- Migration `0009` (new tables only). New packages: `pypdf`, `python-docx`, `python-pptx`, `markdown-it-py`, `numpy`; `react-markdown`, `remark-gfm`.
- **Fix:** OpenAI prices for `gpt-6.1-terra` and `gpt-6-luna` were the half-price Batch rates. New estimates use the standard rates; saved ones are unchanged.

### Tests
- Backend: **356 passing** (+80). Frontend: **255 passing** (+12). Typecheck, lint and build pass.
- Browser run (Chrome, stand-ins for OpenAI and GitHub): upload, read, ask, open a source, reload and resume, add a repository; 1366 and 390 px wide, both themes; all existing pages open.

### Not yet verified
- Real OpenAI, Gemini and GitHub calls, and reading files on Windows. See "First check with your own key" in `AI_LEARNING_STUDIO_USER_GUIDE.md`.

### Known limitations
- See `AI_LEARNING_STUDIO_ARCHITECTURE.md`.


## Login and security, Phase 3: motivational sign-in page and account — implemented (2026-12-11)

### Implemented
- **Split-screen sign-in and create-account pages:** photo with dark gradient, "English Coach AI", the headline "Speak Better. Think Clearly. Grow Confidently.", supporting line and a rotating motivational message (still when reduced motion is on). Compact photo banner on phones and tablets. Works in light and dark themes.
- **Photo:** royalty-free (Unsplash License, by Flipsnack), saved locally as optimized WebP (78 KB desktop, 36 KB mobile, responsive `srcset`), credit in `AUTHENTICATION_ARCHITECTURE.md` and on the page.
- **Account menu:** click your name in the sidebar (or the phone menu) for your name and email, Account settings and Log out. Keyboard friendly.
- **Account page (`/account`):** change your name; email shown read-only; change password (current password, live hints, confirm). Changing the password signs out every other device and keeps this browser signed in with a fresh session.
- **Backend:** `PATCH /api/auth/me` and `POST /api/auth/password` (CSRF protected, strict bodies, 5 attempts per 15 minutes).
- **Fix:** the "Create an account" link on the sign-in page could disappear right after the page loaded (the first "who am I" check cleared the page's cached settings). It now stays.
- **How to Use** guide and `LOCAL_SETUP.md` explain the account page.

### Tests
- Backend: **276 passing** (+8): name change, blank name and extra fields refused, login and CSRF required, password change signs out other devices and keeps this one, wrong current password, password rules, rate limit, password never echoed.
- Frontend: **255 passing** (+6): account menu (keyboard and Escape), save name, local password checks, password change switches to the new CSRF token, wrong current password shown on the field, sign-in page shows the headline, message and a local decorative photo. Typecheck, lint and build pass.
- **Browser run** (Chrome): sign-in page at 1440, 1920, 820 (tablet) and 390 (phone) wide in light and dark, no sideways scrolling, right image size picked; message rotates and stays still with reduced motion; full account flow with two devices (the other device was signed out after the password change); phone menu; logout from the menu; no Content-Security-Policy violations in development and production builds.

### Not yet verified
- On your own phone and browser (please open the sign-in page once in each theme).


## Login and security, Phase 2: security hardening — implemented (2026-12-11)

### Implemented
- **CSRF tokens:** every POST/PUT/DELETE made with a session cookie must send `X-CSRF-Token` = HMAC-SHA256 of the session token (key derived from `MASTER_KEY` with HKDF; nothing new in the database). Returned by login, register and `/auth/me`, kept in memory by the frontend, sent automatically (including the tab-close save, now `fetch` keepalive only). A stale token is refreshed once and the request retried. Login/register exempt (Origin check covers them).
- **Security headers:** backend responses get a strict CSP (`default-src 'none'`), nosniff, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, CORP, no `Server` header, HSTS only in production over HTTPS. The page gets a Content-Security-Policy, Permissions-Policy (camera/microphone for this site only), frame protection and COOP from `frontend/securityHeaders.ts`, served by Vite dev and `vite preview`. The inline theme script moved to `public/theme-init.js`, so production needs no inline scripts.
- **Limits:** 1 MB request bodies (5 MB for practice recordings), checked by header and while streaming; 120 changes per minute per address.
- **Errors:** validation errors use the standard error shape and never echo submitted values; 404/405 in the same shape; rate-limit events logged.
- **Production mode:** API docs and OpenAPI off; `CORS_ORIGINS=*` refused; credentials in CORS only in split-origin mode.
- **Dependencies:** `pip-audit` and `npm audit` clean; `.github/dependabot.yml` for weekly pip and npm checks.
- **Docs:** `SECURITY_REVIEW.md`, `SECURITY_CONFIGURATION.md`; updated architecture, API docs, setup guide, README, `.env.example`.

### Tests
- Backend: **268 passing** (+15): CSRF required, wrong, per-session, exempt sign-in, logout and tab-close save; headers and HSTS; docs off in production; size limit by header and streamed; recordings allowed; write rate limit; validation errors don't echo values; 404/405 shape; wildcard CORS refused.
- Frontend: **255 passing** (+6): CSRF header on changes and the keepalive save, stale-token refresh, page policy contents, theme script loaded from a file. Typecheck, lint and build pass.
- **Browser run under the real policies** (Chrome, development and production builds): sign-in; a change without the token is refused; logout through the app sends the token; AI Presentation Coach camera with the real MediaPipe models ran (pose detection started, no policy violations); Gemini audio worklet from a blob loads; requests to `api.openai.com` and the Gemini WebSocket are allowed by the policy (the test network itself blocks those hosts); a request to another site is blocked.

### Not yet verified
- Real OpenAI/Gemini voice sessions and the real webcam (please run one of each).

## Login and security, Phase 1: authentication foundation — implemented (2026-12-11)

### Implemented
- **Sign-in for every page and API.** Database-backed sessions with a random token in an HttpOnly, SameSite=Lax cookie (`Secure` automatically on HTTPS, `__Host-` name in production). Only the token's SHA-256 fingerprint is stored. All routes except `/api/health` and `/api/auth/*` are mounted behind `Depends(current_user)`; `current_user_id` now comes from the session instead of a fixed local user.
- **Passwords:** Argon2id (`argon2-cffi` 25.1, RFC 9106 defaults), 10 to 128 characters, common-password list, no email name, no repeats. Generic "Email or password is incorrect" with equal timing for unknown emails.
- **Sessions:** 12 h (browser session) or 30 days with "Remember me", 7-day idle limit, new token on every login, revoked on logout and on password reset, expired rows pruned at startup.
- **Throttling:** database-backed, 5 failures per account / 20 per address in 15 minutes, then a temporary 429; no permanent lockout. Registration limited to 5 per hour per address.
- **Registration:** `REGISTRATION_MODE=invite` (default), `open` or `closed`. Single-use, 7-day invite codes stored as fingerprints. Unknown request fields rejected.
- **Cross-site protection:** Origin / Sec-Fetch-Site check on all state-changing API calls (works on localhost, through the Vite proxy, the Cloudflare tunnel and behind Caddy). `Cache-Control: no-store` on API responses. Passwords, cookies, tokens and invite codes added to log redaction.
- **Migration 0008** (adds only): user email/password columns, `auth_sessions`, `invites`, `login_attempts`. The SQLite database is backed up to `backend/data/backups/` before any migration. The app no longer creates a default user.
- **Admin commands:** `scripts.create_user` (with `--claim-existing` to keep pre-login data), `scripts.invite`, `scripts.reset_password`. Hidden password typing; no default credentials anywhere.
- **Frontend:** `AuthProvider` + `RequireAuth` (loading screen until the sign-in is known, redirect to `/login?next=…` with a same-site-only check), Sign in page (show/hide password, Remember me, validation, loading state), Create account page (password hints, confirm, invite code), name/email and Log out at the bottom of the menu, automatic sign-out on any 401 with a "session ended" note, cache cleared on logout, Back after logout re-checks. The motivational design comes in Phase 3.
- **Docs:** `AUTHENTICATION_ARCHITECTURE.md`, `LOCAL_SETUP.md`; README, setup guide, API and database docs, How to Use (new "Your account and signing in" section), `.env.example`.

### Tests
- Backend: **253 passing** (217 existing, all still passing, + 36 new). New: every protected route returns 401 without a sign-in (walks the whole API, so new routes can't be missed); cookie flags in dev, through HTTPS and in production; wrong password vs unknown email identical; throttling and its expiry; logout and cookie replay; new token per login; expired, idle and deactivated sessions; invite single use, expiry, not used up by a failed attempt; validation and duplicate email; closed/open modes; registration rate limit; cross-site writes blocked; no-store; claiming pre-login data (saved API key still decrypts); admin commands; migration 0008 up/down with backup; log redaction; Argon2id unit tests; **user isolation**: user B gets 404 or no effect on every one of user A's sessions, reports, messages, corrections, vocabulary, writing, presentation sessions, keys and settings.
- Frontend: **255 passing** (+14): redirect and return to the wanted page, no flash before the sign-in check, field validation, generic error, show/hide password, setup notice, logout, 401 during use, register flow and errors, closed mode, `next` safety. Typecheck, lint and production build pass.
- **Browser run** (Chrome, real backend and Vite): protected URL redirects to sign in; wrong password message; sign in returns to the page; pre-login practice session visible after claiming; cookie is HttpOnly/Lax and `document.cookie` is empty; nothing in local/session storage; Voice Practice, Presentation Coach and Settings load; logout then Back shows the sign-in page; a new invited user sees none of the first user's data and gets 404 for its session. Through the Vite proxy with tunnel-style headers the cookie is `Secure`; a cross-site POST is blocked.

### Not yet verified
- A real voice session (OpenAI/Gemini) and the real webcam after this change. Voice and camera code was not changed; the tab-close save carries the cookie (same-origin `fetch` keepalive / `sendBeacon`), covered by tests.
- Phone use through your Cloudflare tunnel (simulated with the same headers).

## AI Presentation Coach, Phase 3: theme, illustrations, guidance, progress and scenarios — implemented (2026-12-10)

### Implemented
- **App-wide light/dark theme.** Sun/moon toggle at the bottom of the sidebar, in the mobile header and drawer, plus Settings → Appearance (System / Light / Dark). The choice is saved in `localStorage` (`english-coach.theme`); with no choice the app follows the system theme and changes with it. A tiny inline script in `index.html` sets the theme before the first paint (no flash), and switching uses a short 250 ms colour transition (off with "reduce motion"). Built on the existing colour tokens: a `.dark` class on `<html>` swaps their values and Tailwind's `dark:` variant points at it; there was no earlier theme system, so there is only one now. Hard-coded colours were replaced with tokens (alerts, danger button, mic orb). Charts get theme-aware colours (`useChartTheme`), checked with a colour-vision validator against the dark surface. A few light colours were darkened slightly so all text passes WCAG AA contrast.
- **Improved coach illustrations:** chair for seated poses, shaped hands (open palms, pointing, counting, pen, hidden), lapels and tie, ears, eyebrows and shading; 10 new poses (open palms, steepled hands, leaning back, fidgeting, nodding, counting on fingers, pointing at a slide, hands in pockets, weight shift). All colours are theme tokens.
- **More guidance:** every guide card has a "Why it matters" line; 6 new guide items in 4 sections (camera setup, opening and closing, listening and answering, video-call habits); live tips have a **Why?** button; a collapsible **Before you start** checklist on the setup page.
- **Progress over time:** new **Progress** tab in AI Presentation Coach with filters (mode; 30 days / 90 days / all time), totals (sessions, practice time, this month vs last month, facing-camera average), a trend chart of facing the camera, shoulders level and head down (lower is better) on one 0–100% axis with a legend, tooltip and table view, and the most frequent areas to work on. "Not enough data" sessions are left out of the chart and missing values are gaps, not zeros. Fewer than 3 usable sessions shows a message instead of a trend. Progress Analytics links to it. Backend: `GET /api/presentation/progress`.
- **How to Use guide** expanded: start-up steps (`npm install`, `npm run vision:setup`), Presentation Coach camera setup, all modes and scenarios, the report, the Progress tab, the light/dark theme, camera privacy in voice modes, and new troubleshooting entries.
- **More scenarios:** behavioural interview (STAR follow-ups); presentation topics client pitch, product demo and short speech; meeting scenarios daily stand-up, giving feedback, negotiating a deadline and client call; camera-only scenarios client presentation, product demo, short speech and stand-up update. Prompt version `pcoach-v2`. No migration needed.

### Tests
- Backend: **217 passing**. New: progress endpoint (totals, months, gaps, insufficient sessions excluded, mode/days filters, frequent areas), prompts for every new scenario, behavioural STAR instruction only for behavioural interviews, new scenarios accepted and unknown ones rejected, new camera scenarios saved.
- Frontend: **255 passing**. New: theme store (system default, saved choice, following the system, blocked storage, toggle) and the no-flash script; Progress tab (totals, gaps shown as "not measured", fewer-than-3 message, filters sent); modes (behavioural STAR points, every topic and meeting maps to a known scenario). Typecheck and production build pass.
- **Browser checks** (Chrome): automated WCAG colour-contrast scan (axe-core) of every page, including the Progress tab and its table view, in light and dark at desktop and phone widths: 0 issues. Dark theme is already set when the page first loads (no flash). Presentation and interview voice modes and Voice Practice still work (local Gemini stand-in).

### Not yet verified
- Real OpenAI and Gemini voice sessions in the new scenarios, and real-webcam accuracy (checklists in `body-language-feature-guide.md`).

## AI Presentation Coach, Phase 2: interview, presentation and meeting practice with the voice coach — implemented (2026-12-10)

### Implemented
- **Practice modes** on the setup page: Interview (general or technical, optional job role; 5/10/15 min), Presentation (5 topics; 2/5/10 min talk + 3 min questions), Business meeting (5 scenarios; 5/10/15 min) and Free practice (camera only, as in Phase 1). Voice modes need the selected provider's API key (link to Settings); without one only Free practice starts.
- **Voice coach while the camera runs:** the existing voice session (OpenAI WebRTC or Gemini Live) with new coach roles: interviewer, silent audience, meeting stakeholder (`prompts/presentation_coach.py`, `pcoach-v1`). Sessions use hidden topics `pc_interview` / `pc_presentation` / `pc_meeting`, so they don't appear in Voice Practice but do appear in Practice History as "Presentation Coach: …" with transcript, cost and report. The coach joins after calibration; one **End practice** stops camera and microphone; leaving the page, closing the tab, time limit, mic or connection errors are all handled (before connecting: the practice stops with the reason; after: the practice ends and is saved).
- **Presentation mode:** OpenAI sessions have `create_response: false` / `interrupt_response: false`, so the coach is silent while you present; **Take questions** sends a cue + `response.create`. Gemini gets the same instruction in its prompt (no reliable manual turn control), with a note on the page.
- **Session screen:** Mic on indicator, voice status, Mute, the coach's last question in large text, collapsible live transcript, talking points. Body-language tips are held while the coach is speaking. Pause pauses both.
- **Combined report** with tabs: **Improvement plan**, **Body language** (Phase 1 summary), **Communication** (the existing feedback report, requested automatically even when auto-analysis is off).
- **AI improvement plan** (`pplan-v1`): summary, clarity, professional tone, 3 strengths, 3 improvements, body-language and speaking exercises, and a suggested next session that **Set it up** fills in. Input is only the stored camera numbers, the report and the transcript. Every point must cite a measured camera key, a report key or an exact transcript quote (≥3 words); unverifiable points are removed. Runs in the existing background runner after the report; Try again on failure; cost shown. Skipped under 20 learner words.
- Past sessions show a mode badge and open the combined report.
- Backend: migration `0007_presentation_voice` (mode, link, plan fields), `POST /sessions` `presentation` options, linking checks, `POST /presentation/sessions/{id}/plan`, runner jobs for plans (also resumed at startup), plan resumes when a voice session is closed later by the tab-close beacon.

### Tests
- Backend: **198 passing**. New: coach prompts per mode, hidden topics excluded from the catalog, OpenAI presentation mode's `create_response: false` in the locked client-secret request, topic/mode validation, link validation (camera-only, wrong mode, missing, already linked), plan after the report with evidence filtering (invented quote and unmeasured/unknown camera keys dropped), plan waiting for a voice session closed later, too little speech skipped, failure and retry, deleting the conversation keeps the camera summary, evidence filter unit tests; migration 0007 up/down checked.
- Frontend: **255 passing**. New: no-key setup, full voice-mode session (coach waits for calibration, presentation options sent, coach line shown, Take questions, End stops camera and mic and saves the linked summary, plan status shown), microphone blocked, OpenAI `requestResponse`, `useVoiceSession` presentation options, plan view and retry. Typecheck and production build pass.
- **Browser run** (Chrome, fake camera video + fake microphone, local stand-in for Gemini REST + Live WebSocket): presentation mode (greeting, three learner turns with the coach silent, Take questions → audience question, End → communication report then improvement plan with the invented quote removed), interview mode (coach follow-ups, leaving the page mid-session still saved and linked the summary and wrote the plan), and Voice Practice still working.

### Not yet verified
- Real OpenAI and Gemini voice sessions in these modes (the test environment can't reach the providers). In particular: that OpenAI stays silent during a real presentation, and how well Gemini follows the "stay silent" instruction.
- Real-webcam accuracy from Phase 1 (checklist in `body-language-feature-guide.md`, which now also has a voice-mode checklist).

## AI Presentation Coach, Phase 1: camera and basic body-language coach — implemented (2026-12-10)

### Implemented
- New menu item **AI Presentation Coach** (`/presentation`, Lucide `Presentation` icon, right after Voice Practice).
- **Camera practice:** permission only after Start, video only, live mirrored preview, red "Camera on" indicator, Pause, Camera off, End practice, 2/5/10-minute timer that ends the session automatically. Clear messages for blocked permission, no camera, camera in use, unsupported browser, insecure address, camera disconnected and missing model files. All tracks stop and the models close on every exit path (end, time limit, camera off, leaving the page, closing the tab, hidden tab for 2 minutes, start failure).
- **On-device computer vision** with MediaPipe Tasks Vision 1.3.0: Pose Landmarker (lite), Face Landmarker (expressions off), Hand Landmarker. GPU with CPU fallback; hands slow down or pause automatically on slow devices. Models are self-hosted via `npm run vision:setup` (SHA-256 checked, git-ignored).
- **5-second calibration** of your neutral head position, face size and posture, so camera height doesn't count against you.
- **Detected:** out of frame, off centre, too close/far, low light, looking down, head tilt, turned away, facing the camera, uneven shoulders, slumping, leaning in, leaning sideways, a lot of movement / very still, hands visible, hand on face, gesture amount (experimental), sitting/standing (only when hips and knees are visible). Each is "unknown" when the needed landmarks aren't visible, and unknowns never produce tips.
- **Live tips** with sustain times, a 12-second minimum gap, 45-second per-tip cooldown, one tip at a time, occasional positive notes for measured good behaviour, and a mute option.
- **Illustrated male/female coach** (original SVG, same pose data for both) that shows the recommended posture and switches to the pose that fixes the current tip; gentle gesture animation (respects reduced motion). **Body language guide** tab with 8 good-vs-avoid comparisons, usable without the camera. Coach choice saved in Settings.
- **Session summary:** what went well, up to three things to work on (each quoting the measured number), every measured value, exercises, data quality (good / limited / insufficient) and plain-language limitations. Saved (numbers only) and listed under **Past sessions**, with delete.
- Scenarios: self-introduction, interview answer, project status update, technical explanation, business idea, production incident, free practice, each with talking points.
- How to Use guide section, Settings option, docs: `body-language-coach-architecture.md`, `body-language-feature-guide.md`, `camera-privacy-and-security.md`, `future-enhancements.md`.
- Backend: `presentation_sessions` table + `user_settings.presentation_coach` (migration `0006`), `POST/GET/DELETE /api/presentation/sessions`.
- Also fixed a pre-existing type error in the unused `SentencePracticePage.tsx` that made `npm run build` fail.

### Tests
- Backend: **175 passing** (`pytest`). New: create/get/list/delete, validation of every field, unknown metric fields dropped, analysed time capped, beacon (text/plain) saves, coach setting, migration 0006 up and down.
- Frontend: **255 passing** (`npm test`). New: head-pose, shoulder, stance and condition geometry; calibration; motion speed; feedback timing (sustain, grace, cooldowns, gap, positive notes, mute); summary percentages, data quality and limitations; camera hook (video only, every error type, stop, unmount, late grant, disconnect); page (coach choice saved, guide, blocked camera, missing models, full session saving a numbers-only summary with the camera stopped). Typecheck, lint and production build pass.
- **Real MediaPipe run in headless Chrome** with a fake camera playing a test video (upright, tilted 16°, dark, empty frame): models loaded from `public/mediapipe`, face/shoulders detected, the right tips fired (uneven shoulders, head tilted, low light, out of frame), and the summary matched the video (≈20% head tilt, ≈21% uneven shoulders, 17% low light, left the frame 3 times). Camera tracks were `ended` after End practice and after navigating away mid-session, and the left-page summary was saved.

### Not yet verified
- Accuracy on a real person with a real laptop webcam and lighting. Please run the 5-minute checklist in `body-language-feature-guide.md`; thresholds live in `frontend/src/services/vision/config.ts` and can be tuned from your results.
- Speed on your laptop: in the test environment (software graphics) hand tracking paused itself; on a normal laptop GPU it should keep running.

### Known limitations
- Laptop webcams usually see only head and shoulders, so sitting/standing and hand feedback often show "not visible".
- Head direction is not eye contact. No emotion, confidence or personality assessment (by design).
- Gesture amount is experimental. Repetitive-gesture detection is not implemented (see `future-enhancements.md`).
- Light/dark theme is Phase 3; new components use the existing colour tokens and `--coach-*` variables so they will follow it.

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
- Frontend: **255 passing** (Vitest). New: Gemini Live transport (setup, audio streaming, turn grouping, late transcripts, usage per turn, barge-in, pause, goAway resume, errors), PCM/WAV helpers, Settings provider switch and comparison, Writing Practice flows, guide page, menu order. Typecheck, lint and production build pass.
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
- Frontend: **255 passing** (report page states, sentence practice recording flow with a fake MediaRecorder, speaking-time capture). Typecheck, lint and production build pass.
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
- If OpenAI rejects a transcription option, the backend retries with a simpler config, then with the other current model, so practice never fails because of it. (Until 2026-12-29 this was `gpt-4o-transcribe`.)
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
