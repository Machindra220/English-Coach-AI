# AI Presentation Coach: architecture

The AI Presentation Coach (menu: **AI Presentation Coach**, route `/presentation`) helps you practise body language while speaking on camera. Phase 1 is the camera coach: posture, head position, framing and hands, with live tips and a summary. Phase 2 adds interview, presentation and business-meeting practice in which the existing voice coach talks with you while the camera runs, plus a combined report and an AI improvement plan (see "Phase 2: voice modes" below). Voice Practice, reports, writing and analytics work as before.

## Overview

```
Browser (everything that touches the camera)
  PresentationCoachPage
    useCamera ────────────── getUserMedia (video only), status, guaranteed track cleanup
    useBodyAnalysis ──────── VisionEngine (MediaPipe Tasks Vision, GPU, CPU fallback)
        │                      pose every frame · face every 2nd · hands every 3rd
        ▼
    signals.ts (pure geometry)  ─► BodySignals per frame
    calibration (first 5 s)     ─► your neutral head pitch, face size, neck ratio
    evaluateConditions          ─► looking_down / uneven_shoulders / ... (true, false or unknown)
    FeedbackEngine              ─► one live tip at a time (sustain + cooldowns)
    SessionAggregator           ─► time-weighted totals
    summary.ts                  ─► metrics, highlights, improvements, exercises, data quality
        │   numbers only, when the session ends
        ▼   POST /api/presentation/sessions
FastAPI ─ routes/presentation.py → PresentationService → SQLite presentation_sessions
```

No frame, image, landmark stream or video ever reaches the backend or an AI provider. Camera-only practice calls no AI provider and costs nothing. Voice modes send your voice to the selected provider exactly like Voice Practice; the camera still stays in the browser.

## Phase 2: voice modes

```
PresentationCoachPage
  useCamera + useBodyAnalysis (unchanged)
  usePresentationVoice ── useVoiceSession (existing OpenAI WebRTC / Gemini Live transport)
        │  starts when calibration ends; POST /api/sessions {topic_key: pc_*, presentation: {...}}
        │  End practice / time limit / leaving the page ends both
        ▼
  POST /api/presentation/sessions {…numbers…, mode, practice_session_id}
        │
Backend  PresentationService.create ─ validates the link (own session, matching pc_* topic, not linked twice)
         PresentationPlanService.prepare ─ makes sure the communication report exists (even if auto-analysis is off)
         AnalysisRunner jobs: ("report", id) then ("plan", id)
             report done ─► after_report() ─► plan queued
             voice session ended later (tab closed) ─► on_voice_end() ─► report + plan
         plan: one generate_json call (strict schema) on the session's provider with the report model
```

- **Coach roles** (`backend/app/prompts/presentation_coach.py`, prompt version `pcoach-v1`): interviewer (general or technical; classic questions in order with one follow-up each), audience (silent while you present, 2 or 3 questions when asked) and meeting stakeholder (5 scenarios, polite push-back). Each reuses the base persona and level guidance and says the coach cannot see the camera.
- **Hidden topics** `pc_interview`, `pc_presentation`, `pc_meeting` (`prompts/catalog.py`, `hidden=True`): excluded from the Voice Practice list and report topic suggestions, shown in Practice History as "Presentation Coach: …". A hidden topic needs matching `presentation` options and vice versa (422 `invalid_topic`).
- **Presentation mode, no interruptions:** with OpenAI the session is created with `turn_detection.create_response: false` and `interrupt_response: false` (locked into the client secret); the transcript is still produced. **Take questions** calls `transport.requestResponse(cue)`, which adds a system message and sends `response.create`. Gemini has no reliable equivalent (manual activity detection), so its prompt tells the coach to stay silent until you finish and the button sends the cue as text; the page warns that Gemini may occasionally say a short "go on".
- **Tips and voice together:** body-language tips are held while the coach is speaking. Pause pauses both. A hidden tab pauses only the camera analysis (the voice session behaves as in Voice Practice) and ends both after 2 minutes.
- **Durations:** interview and meeting 5/10/15 min; presentation 2/5/10 min talk + 3 min for questions. The camera timer (analysed time) ends the practice; the voice session gets one spare minute so it doesn't end first.

### Improvement plan
- Prompt and schema: `backend/app/analysis/presentation_plan_prompts.py` (`pplan-v1`). Input: the stored camera numbers (flattened keys such as `head.looking_down_pct`, "not measured" for nulls), the communication report's scores and up to 8 corrections, and the learner's transcript lines. Never any image.
- Output: summary, clarity, professional tone, 3 strengths, 3 improvements, body-language and speaking exercises, and a suggested next session (mode, topic, 2/5/10/15 min, reason).
- **Evidence filter** (`presentation_plan_service.filter_evidence`): every strength/improvement must cite a camera key that exists and was measured, a report key, or an exact transcript quote of at least 3 words (normalised, contiguous). Anything else is dropped before saving.
- Status: `none` (camera-only) → `waiting` (report or voice end pending) → `pending` → `running` → `completed` / `failed` / `skipped` (under 20 learner words, or the voice session was deleted). `POST /api/presentation/sessions/{id}/plan` retries. Model: the selected report model if the session's provider is the current provider, otherwise that provider's default; cost estimated with the existing text prices.

## Libraries

| Library | Version | Used for |
| --- | --- | --- |
| `@mediapipe/tasks-vision` (Apache 2.0) | 1.3.0 | Pose Landmarker (lite), Face Landmarker, Hand Landmarker, running in the browser (WebAssembly + WebGL) |
| Models (Google, Apache 2.0) | pose_landmarker_lite v1, face_landmarker v1, hand_landmarker v1 (float16) | Downloaded once by `npm run vision:setup`, checked by SHA-256, served from `frontend/public/mediapipe/` (git-ignored) |

No new backend dependencies. The models are loaded from your own app, never from a CDN at runtime.

## Frame pipeline

1. `requestVideoFrameCallback` (or `requestAnimationFrame`) delivers each video frame.
2. `VisionEngine.process()` runs Pose on every frame, Face on every 2nd and Hands on every 3rd, and returns the latest result of each (a result is reused until that model runs again; results older than 1.2 s count as "not seen"). About once a second it measures the average brightness of a 32×18 copy of the frame. Face blendshapes (expressions) are switched **off**.
3. If the average processing time is above 45 ms, hands run half as often; above 80 ms, hands pause ("Hands: paused (slow device)"). Pose and face always run.
4. `computeSignals()` turns landmarks into geometry (all in real pixels so 16:9 frames don't distort angles):
   - **Head roll**: angle of the line between the outer eye corners.
   - **Head yaw**: where the nose tip sits between the two face edges.
   - **Head pitch**: forehead-to-chin line tipped in depth (looking down moves the chin away from the camera).
   - **Shoulders**: angle from horizontal, width, centre; **neck ratio** (nose-to-shoulder-line height ÷ shoulder width), **side offset** (nose vs shoulder centre).
   - **Stance**: only when hips and knees are visible; otherwise "unknown".
   - **Hands**: count, wrists, fingertips inside the (expanded) face box.
5. **Calibration** (first 5 s): medians of head pitch, face width, neck ratio and side offset become your neutral position. The neutral pitch is clamped to ±12° so starting with your head down can't make "looking down" look normal.
6. `evaluateConditions()` decides each condition as `true`, `false` or `null` (cannot tell). Movement speeds come from `MotionTracker` (shoulder centre and wrists, in shoulder widths per second).
7. While running, `SessionAggregator` adds the frame's duration (gaps > 250 ms are not counted) to each condition's "available" and "active" time, and counts onsets (e.g. times you left the frame). `FeedbackEngine` decides whether to show a tip.

All thresholds are in `frontend/src/services/vision/config.ts`.

## Conditions and thresholds

| Condition | Rule (default) | Needs |
| --- | --- | --- |
| Out of frame | face missing ≥ 1.5 s | camera |
| Off centre | face centre > 20% from the middle, or very high/low | face |
| Too close / too far | face width > 42% / < 9% of the frame | face |
| Low light | whole-frame average brightness < 40/255 (never measured on the face, so skin tone doesn't matter) | camera |
| Looking down | pitch > 14° beyond your neutral | face |
| Head tilt | roll > 12° | face |
| Turned away / facing camera | yaw > 25° / yaw and relative pitch within 15° | face |
| Uneven shoulders | shoulder line > 7° from horizontal | both shoulders |
| Slumped | neck ratio < 80% of neutral | face/nose + shoulders + calibration |
| Leaning in | face 25% wider than at calibration | face + calibration |
| Leaning sideways | nose offset > 0.22 shoulder widths beyond neutral | nose + shoulders |
| Restless / very still | shoulder speed > 0.35 / < 0.03 widths per second | shoulders |
| Hands visible | hand detected | hand model running |
| Gesturing (experimental) | wrist speed > 0.6 widths per second | visible hands |
| Hand on face | fingertip inside the face box for ≥ 1 s | hands + face |

## Live feedback rules (`feedbackEngine.ts`, `tips.ts`)
- A tip appears only after its condition has lasted its sustain time (0–5 s, per tip). A missed frame (< 400 ms) doesn't reset the timer.
- At least 12 s between any two tips; the same tip waits 45 s; a tip is shown for 6 s.
- Priority order: out of frame, low light, too close, too far, off centre, looking down, slumped, leaning in, uneven shoulders, head tilt, leaning sideways, turned away, restless, hand on face.
- After 60 s with no problem, a positive note for something actually measured (facing the camera, level shoulders, visible hands), at most every 90 s.
- `null` (unknown) conditions never trigger anything.

## Summary (`summary.ts`)
- Each percentage = time the condition was true ÷ time it could be measured. If it was measurable for less than max(5 s, 10% of the session), it is reported as "Not measured".
- **Data quality**: *insufficient* if under 20 s analysed or face visible under 30%; *limited* if under 60 s or head or posture couldn't be measured; otherwise *good*. With insufficient data no strengths or suggestions are given.
- Strengths (up to 3) and improvements (up to 3, ranked by how far past the threshold) are chosen by fixed rules and always quote the measured number. Exercises are a fixed list per area.
- Limitations are listed in plain language (e.g. hands not visible, stance unknown, head direction is not eye contact).

## Illustrated coach
`components/presentation/CoachFigure.tsx` draws an original flat SVG figure from joint positions in `poses.ts` (front view, as the camera sees you). The male and female coach share the same pose data, so both always show the same posture. 20 poses + 4 framing diagrams; gentle gesture animation is a blend of two poses and respects "reduce motion". Colours are CSS variables (`--coach-*` in `styles/index.css`), ready for a dark theme.

## Backend
- Table `presentation_sessions` (migration `0006_presentation_coach`) and `user_settings.presentation_coach` (`female` default).
- `POST/GET /api/presentation/sessions`, `GET/DELETE /api/presentation/sessions/{id}`. Strict validation: allowed scenarios, ranges 0–100 for percentages, unknown metric fields dropped, text lengths limited. Rate-limited like practice attempts.

- Phase 2 (migration `0007_presentation_voice`): `mode`, `practice_session_id` (FK to `practice_sessions`, `SET NULL` on delete, indexed), `plan_status`, `plan_json`, `plan_error`, `plan_model`, `plan_input_tokens`, `plan_output_tokens`, `plan_cost_usd`. `GET` returns the plan, its status/cost and the linked report status; `POST /api/presentation/sessions/{id}/plan` retries.

## Phase 3: theme, illustrations, guidance, progress
- **Theme:** see `architecture.md` (Light and dark theme). Coach colours are `--coach-*` tokens with dark values, so the figure follows the theme.
- **Illustrations:** `poses.ts` adds `hands` (relaxed, open, point, count, pen, hidden), `prop: "slide"` and `chair`; 30 poses. `blendPoses` also blends scale. `CoachFigure.tsx` draws hands along the forearm, a chair back for seated poses, lapels, tie, ears and shading.
- **Guidance:** `BodyLanguageGuide.tsx` items have `id` and `why`; `TIP_GUIDE` maps live tip ids to guide items so the coach panel can show **Why?**; `GUIDE_SECTIONS` and `BEFORE_YOU_START` hold the extra sections and the setup checklist.
- **Progress:** `GET /api/presentation/progress?mode=&days=` (`PresentationService.progress`) returns totals and one point per usable session (insufficient-quality sessions excluded; head/posture values `null` when not measured; out-of-frame per minute only with ≥30 s analysed) plus the top 6 improvement areas. `PresentationProgress.tsx` draws the trend with Recharts (`connectNulls={false}`, one 0–100 axis, legend, tooltip, table view) and shows a message below 3 usable sessions.
- **Scenarios:** behavioural interview questions with a STAR instruction, 3 more presentation topics, 4 more meeting roles (`pcoach-v2`), 4 more camera-only scenarios. The scenario column is a string, so no migration.

## Code map

| Path | Purpose |
| --- | --- |
| `frontend/src/pages/PresentationCoachPage.tsx` | Setup, live session, summary, guide and history tabs; session lifecycle and cleanup |
| `frontend/src/hooks/useCamera.ts` | Camera permission, statuses, guaranteed track cleanup |
| `frontend/src/hooks/useBodyAnalysis.ts` | Analysis loop, calibration, pause/resume, finish |
| `frontend/src/services/vision/` | `visionEngine.ts` (MediaPipe), `signals.ts`, `feedbackEngine.ts`, `tips.ts`, `sessionAggregator.ts`, `summary.ts`, `config.ts` |
| `frontend/src/components/presentation/` | Coach figure + poses, coach panel, landmark overlay, signal chips, guide, summary, scenarios |
| `frontend/scripts/setup-vision.mjs` | Installs the WASM runtime and models into `public/mediapipe/` |
| `frontend/src/hooks/usePresentationVoice.ts` | Voice coach for the voice modes (wraps `useVoiceSession`): start with presentation options, stop and return the session id, Take questions, transcript lines |
| `frontend/src/components/presentation/modes.ts` | Modes, presentation topics, meeting scenarios, durations, Take-questions cue |
| `frontend/src/components/presentation/PresentationReport.tsx` | Combined report tabs and the improvement plan view |
| `frontend/src/components/presentation/PresentationProgress.tsx` | Progress tab: filters, totals, trend chart and table, frequent areas |
| `frontend/src/theme/` | Theme store, `useTheme`, `ThemeToggle` |
| `backend/app/{models,schemas,services,api/routes}/presentation*.py` | Storage and API |
| `backend/app/prompts/presentation_coach.py` | Interviewer / audience / stakeholder instructions |
| `backend/app/analysis/presentation_plan_prompts.py`, `backend/app/services/presentation_plan_service.py` | Improvement plan prompt, schema, evidence filter and scheduling |
