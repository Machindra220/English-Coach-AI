# API documentation (Phases 1–4)

Base URL: `http://127.0.0.1:8000/api` (the frontend calls `/api` through the Vite proxy). OpenAPI/Swagger UI: `http://127.0.0.1:8000/docs`.

All errors use one shape:

```json
{ "error": { "code": "invalid_api_key", "message": "OpenAI rejected the API key...", "provider": "openai" } }
```

| Code | HTTP | Meaning |
| --- | --- | --- |
| `api_key_missing` / `api_key_invalid` | 400 | No usable key saved |
| `invalid_api_key` | 400 | Provider rejected the key (401) |
| `insufficient_permissions` | 400 | Key lacks access to the endpoint/model (403) |
| `quota_exceeded` | 402 | Provider account has no credit |
| `provider_rate_limited` | 429 | Provider rate limit |
| `rate_limited` | 429 | Too many sessions started from this app |
| `provider_unavailable` | 503 | Provider down, timeout or network error |
| `provider_bad_request` | 400 | Provider rejected the request (e.g. unknown model) |
| `invalid_topic`, `invalid_setting`, `unknown_provider` | 422/400 | Bad input |
| `session_ended` | 409 | Writing to a session that ended more than 5 minutes ago |
| `not_found` | 404 | |
| `session_active` | 409 | Can't analyse a session that is still running |
| `practice_started` | 409 | Re-analysis refused because you already practised this report's sentences |
| `unsupported_audio` / `audio_too_large` / `empty_recording` | 415 / 413 / 422 | Bad practice recording |

## Authentication

Every endpoint except `/api/health` and `/api/auth/*` needs a valid sign-in cookie and returns `401 {"error":{"code":"not_authenticated"}}` without one.

**CSRF:** login, register and `/auth/me` return `csrf_token`. Every POST/PUT/DELETE made with a session cookie (except login and register) must send it as the `X-CSRF-Token` header, or gets `403 csrf_failed`. State-changing requests from another website are rejected with `403 cross_site_blocked`.

**Limits and errors:** bodies over 1 MB (recordings: 5 MB) get `413 payload_too_large`; more than 120 changes a minute from one address get `429 rate_limited`. Validation errors are `422 {"error":{"code":"validation_error","message","fields":[{field,message}]}}` and never include the submitted values. Unknown paths: `404 not_found`. API responses carry `Cache-Control: no-store` and security headers.

| Method | Path | Body | Result |
| --- | --- | --- | --- |
| GET | `/api/auth/config` | | `{registration_mode, needs_setup}` |
| POST | `/api/auth/login` | `{email, password, remember}` | `200 {id, name, email, csrf_token}` + `Set-Cookie`. Wrong email or password: `401 invalid_credentials` (same for both). Too many failures: `429 login_throttled` |
| POST | `/api/auth/register` | `{name, email, password, invite_code?, remember}` | `201 {id, name, email, csrf_token}` + cookie. Errors: `400 invalid_invite`, `403 registration_closed`, `409 email_taken`, `422 weak_password` / validation, `429 rate_limited` |
| POST | `/api/auth/logout` | | `204`, session revoked, cookie cleared |
| GET | `/api/auth/me` | | `{id, name, email, csrf_token}` or `401` |
| PATCH | `/api/auth/me` | `{name}` | `200 {id, name, email, csrf_token}`. Only the name can change here (email and other fields: `422`) |
| POST | `/api/auth/password` | `{current_password, new_password}` | `200 {id, name, email, csrf_token}` + a new session cookie. Every other session of the account is revoked. Errors: `400 wrong_password`, `422 weak_password`, `429 rate_limited` (5 attempts per 15 minutes) |

Unknown fields in login, register, profile and password bodies are rejected with 422. Profile and password changes need the CSRF token like any other change.

## Health and catalog

- `GET /health` → `{"status":"ok","database":"ok"}`
- `GET /catalog` → topics (10), levels (3), durations, providers (models, voices, defaults, capabilities), price table used for estimates.

## Settings

- `GET /settings` → `{preferred_provider, realtime_model, transcription_model, voice, default_level, default_duration_min, mic_type, store_audio}` (`mic_type`: `headset` | `laptop` | `off`)
- `PUT /settings` with any subset of those fields. Models and voices are validated against the provider catalog.

## Provider keys

- `GET /providers` → `[{provider, name, configured, key_hint, status: valid|invalid|unchecked|not_configured, last_validated_at, last_error}]`. Never includes the key.
- `PUT /providers/{provider}/key` body `{"api_key": "sk-..."}` → validates with the provider, then encrypts and saves. Invalid keys are not saved.
- `POST /providers/{provider}/test` → re-validates the stored key. A rejected key is marked `invalid`.
- `DELETE /providers/{provider}/key` → removes it.

## Practice sessions

- `POST /sessions` body `{"topic_key":"office","level":"intermediate","duration_min":10}` → 201

  ```json
  {
    "session": { "id": 1, "status": "active", "topic_title": "Office Communication", ... },
    "connection": {
      "provider": "openai", "transport": "openai-webrtc",
      "client_secret": "ek_...", "expires_at": "2026-12-08T17:10:00Z",
      "connect_url": "https://api.openai.com/v1/realtime/calls", "model": "gpt-realtime-2.1-mini"
    }
  }
  ```
  `Cache-Control: no-store`. Rate limited. Any other active session of the user is marked `interrupted`.

- AI Presentation Coach voice modes add `"presentation": {"mode": "interview"|"presentation"|"meeting", "interview_type": "general"|"technical", "role": "≤120", "presentation_topic": "self_introduction"|"technical_project"|"business_idea"|"production_incident"|"status_update", "meeting_scenario": "project_update"|"technical_issue"|"delay"|"stakeholder_questions"|"risks", "topic": "≤200"}` with the hidden `topic_key` `pc_interview` / `pc_presentation` / `pc_meeting` (they must match, otherwise 422 `invalid_topic`). Presentation mode with OpenAI creates the session with `turn_detection.create_response: false` and `interrupt_response: false`. Hidden topics are not listed by `GET /catalog`.
- `POST /sessions` also takes `"microphone": "headset"|"laptop"` (what the browser found), used when `mic_type` is `auto`.
- `POST /sessions/{id}/reconnect` body `{"presentation"?, "microphone"?}` → a new `connection` for the same active session after the voice connection was lost. The coach gets the last messages. 409 if the session is over. Rate limited.
- `POST /sessions/{id}/messages` body `{"messages":[{"provider_item_id":"item_1","role":"user","text":"...","is_complete":true,"sequence":2,"spoken_at":"..."}]}` (1–100 messages) → `{"saved": n}`. Idempotent per `provider_item_id`; a later, longer or completed version replaces an earlier one. Empty text is ignored. Allowed while active and for 5 minutes after the end.
- `POST /sessions/{id}/usage` body `{"provider_response_id":"resp_1","kind":"response"|"transcription","input_text_tokens":..,"input_audio_tokens":..,"input_cached_tokens":..,"output_text_tokens":..,"output_audio_tokens":..,"audio_seconds":..}` → 204. Idempotent.
- `POST /sessions/{id}/heartbeat` → 204 (409 if ended).
- `POST /sessions/{id}/end` body `{"reason":"user_ended"|"time_limit"|"page_closed"|"page_refresh"|"connection_lost"|"error","error_message":null}` → session detail. Accepts `application/json` or `text/plain` (for unload beacons). Idempotent. Status: `user_ended`/`time_limit` → `completed`; `page_*`/`connection_lost` → `interrupted`; `error` → `failed`.
- `GET /sessions?limit=20&offset=0` → `{items: [...], total}` newest first.
- `GET /sessions/{id}` → session plus `messages` (in conversation order) and `usage` `{responses, input_tokens, output_tokens, estimated_cost_usd, cost_complete, price_table_version}`.

## Stats

- `GET /usage?days=30` (1 to 366) → `{days, areas: [{key: "voice"|"reports"|"writing"|"presentation"|"learning", label, calls, input_tokens, cached_input_tokens, output_tokens, estimated_cost_usd}], total_tokens, estimated_cost_usd, note}`. Only what providers reported.

- `GET /stats/summary` → `{total_sessions, completed_sessions, total_speaking_minutes, total_user_messages, current_level, recent_sessions}`. Computed from saved data only.

## Feedback reports (Phase 2)

- `GET /sessions/{id}/report` → the report, or `null` if none was requested. Poll while `status` is `pending` or `running`.
  Fields: `status` (pending / running / completed / failed / insufficient), `model`, `error_message`, `scores: [{key, label, value|null, methodology}]` (keys overall, grammar, vocabulary, fluency, pronunciation), `cefr_estimate`, `metrics` (measured fluency numbers), `content` (summary, strengths, improvement_areas, repeated_mistakes, exercises, vocabulary_to_practice, fluency_observations, next_topic `{topic_key, title, reason}`, grammar_counts), `corrections[]`, `vocabulary[]`, `estimated_cost_usd`.
- `POST /sessions/{id}/report?force=false` → 202 with the report (queued). Retries a failed/insufficient report. `force=true` re-analyses a completed one (409 `practice_started` once its sentences were practised).
- Reports are created automatically on `POST /sessions/{id}/end` when `auto_analyze` is on and you spoke at least once.
- Session list/detail items include `report_status` and `overall_score`. `GET /stats/summary` adds `analysed_sessions`, `avg_grammar_score`, `avg_vocabulary_score`, `avg_fluency_score` (last 10 reports), `sentences_to_practice`, `sentences_learned`.
- `POST /sessions/{id}/messages` items accept `speech_ms` (0–600000).

## Sentence practice (Phase 2)

- `GET /practice/items?status=to_practice|learned|all&session_id=&limit=100` → `{items: [correction + session_topic, session_started_at], counts: {to_practice, learned}}`.
- `PUT /practice/items/{id}/status` body `{"status": "learned"|"to_practice"}` → the correction.
- `GET /practice/items/{id}/speech?variant=corrected|natural|professional` → `audio/mpeg`. Generated with your key once, then served from the local cache.
- `POST /practice/items/{id}/attempts?variant=corrected` with the raw recording as the body (`Content-Type: audio/webm`, `audio/ogg`, `audio/mp4`, `audio/mpeg`, `audio/wav`, `audio/m4a`; 1 KB to 5 MB) → `{id, transcript, similarity, is_correct, repeated_original_mistake, feedback, tokens: [{text, status: match|missing|extra}], item}`. The audio is transcribed and discarded. Limited to 20 attempts a minute.

## Settings additions (Phase 2)

`GET/PUT /settings` include `analysis_model` (one of the provider's `analysis_models` in `/catalog`) and `auto_analyze` (bool).

## Phase 3: notebooks and analytics

- `GET /practice/items` also accepts `category`, `q` (search in original/corrected text) and `offset`; the response adds `total` and `categories: [{key, label, count}]`.
- `GET /sessions?topic_key=office` filters history by topic.
- `GET /vocabulary?status=new|learned|all&q=&limit=&offset=` → `{items: [suggestion + status, learned_at, session_id, session_topic, session_started_at], counts: {new, learned}, total}`.
- `PUT /vocabulary/{id}/status` body `{"status": "new"|"learned"}`.
- `GET /vocabulary/{id}/speech` → the example sentence as audio (cached).
- `GET /analytics?weeks=12&tz_offset_minutes=-330` → `{streak, totals, weeks[], score_history[], recurring_mistakes[], mistake_totals, improvement, recommendations[]}`. All values are computed from saved data.

## Phase 4: Gemini, provider comparison, writing

### Gemini
- Provider id `gemini` in `/catalog`, `/providers`, `PUT /providers/gemini/key` (body `{"api_key": "AIza..."}`; validated with Google before saving).
- `PUT /settings {"preferred_provider": "gemini"}` switches provider (models, voice and report model reset to Gemini defaults).
- `POST /sessions` with Gemini selected returns:

  ```json
  "connection": {
    "provider": "gemini", "transport": "gemini-live-ws",
    "client_secret": "auth_tokens/...", "expires_at": "...",
    "connect_url": "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained",
    "model": "gemini-4-live",
    "setup": { "model": "models/gemini-4-live", "generationConfig": {...}, "systemInstruction": {...}, ... }
  }
  ```
  The browser connects to `connect_url?access_token=<client_secret>` and sends `{"setup": setup}` first. The token is single use and locked to that setup.
- Practice speech for Gemini sessions is `audio/wav`; for OpenAI sessions `audio/mpeg`.

### Provider comparison
- `GET /providers/compare` → `{providers: [{id, name, key_status, is_preferred, realtime_transport, default_realtime_model, default_analysis_model, voices, built_in_transcription, pronunciation_assessment, audio_in_per_million, audio_out_per_million, notes[], usage: {sessions, speaking_minutes, estimated_cost_usd, average_overall_score, reports, writing_submissions, last_used_at}}], price_note}`.

### Writing practice
- `POST /writing` body `{"kind": "sentence"|"paragraph"|"email"|"message", "context": "My manager" (optional, ≤300), "text": "..." (3–4000 chars)}` → 201 with the full result: `{id, kind, preview, mistake_count, created_at, provider, model, context, original_text, corrected_text, natural_text, professional_text, summary, changes: [{original, improved, explanation, category, category_label, is_mistake}], vocabulary: [{original, suggestion, why}], exercises: [{index, instruction, sentence, model_answer, attempts, solved}], estimated_cost_usd}`. Uses the selected provider. Limited to 10 a minute.
- `GET /writing?limit=20&offset=0` → `{items: [{id, kind, preview, mistake_count, created_at}], total, repeated_mistakes: [{key, label, count, submissions}]}` (categories found in 2+ texts).
- `GET /writing/{id}`, `DELETE /writing/{id}` (204).
- `POST /writing/{id}/exercises/{index}/attempts` body `{"answer": "..."}` → `{is_correct, feedback, suggestion, model_answer, exercise}`.

## AI Presentation Coach

Only numeric summaries are sent: no images, video or landmarks.

- `POST /presentation/sessions` → 201. Body:
  ```json
  {
    "scenario": "self_introduction",          // free | self_introduction | interview_answer | project_update | technical_explanation | business_idea | incident_explanation | client_presentation | product_demo | short_speech | standup_update
    "topic": "New team intro",                 // optional, ≤200
    "posture_mode": "sitting",                 // sitting | standing
    "coach": "female",                         // female | male
    "planned_duration_sec": 120, "duration_sec": 118, "analysed_sec": 110.5,
    "end_reason": "time_limit",                // completed | time_limit | user_ended | camera_stopped | left_page | error
    "data_quality": "limited",                 // good | limited | insufficient
    "started_at": "2026-12-10T08:00:00Z",
    "metrics": {
      "framing": {"face_visible_pct": 96, "centered_pct": 88, "too_close_pct": 0, "too_far_pct": 3, "out_of_frame_events": 1, "low_light_pct": 0},
      "head": {"available": true, "facing_camera_pct": 81, "looking_down_pct": 12, "head_tilt_pct": 4, "looking_away_pct": 5},
      "posture": {"available": true, "shoulders_level_pct": 90, "uneven_shoulders_pct": 6, "leaning_in_pct": 8, "slumped_pct": 2, "leaning_side_pct": 1, "stance": "unknown"},
      "movement": {"available": true, "level": "natural", "restless_pct": 4, "still_pct": 30},
      "hands": {"available": false, "visible_pct": 6, "gesture_level": null, "active_gesture_pct": null, "hand_on_face_events": 0}
    },
    "highlights": ["..."],                     // ≤5, each ≤300 chars
    "improvements": [{"area": "head", "observation": "...", "suggestion": "..."}],   // ≤6; area: framing|head|posture|movement|hands|lighting
    "exercises": ["..."],                      // ≤8
    "tips_shown": 3, "client_version": "pc-2.0",
    "mode": "interview",                       // camera_only (default) | interview | presentation | meeting
    "practice_session_id": 12                  // optional: the voice session recorded alongside
  }
  ```
  `practice_session_id` must be your own session with the matching hidden topic (422 `invalid_link`, 404 if missing) and not already linked (409 `already_linked`); camera-only practice can't have one. With a link, the communication report is requested if needed (even with auto-analysis off) and the improvement plan is queued after it.
  Percentages are 0–100 or `null` (not measured). Unknown metric fields are dropped. `analysed_sec` is capped at `duration_sec`. Rate limited (20/minute). Also accepted as `text/plain` JSON via `keepalive`/`sendBeacon` when the page closes.
- `GET /presentation/sessions?limit=20&offset=0` → `{items: [{id, scenario, topic, posture_mode, coach, duration_sec, analysed_sec, data_quality, end_reason, started_at, created_at, mode, practice_session_id, plan_status}], total}` (newest first).
- `GET /presentation/sessions/{id}` → the full session (as posted, plus `id`, `created_at`, `plan_status` (`none|waiting|pending|running|completed|failed|skipped`), `plan`, `plan_error`, `plan_model`, `plan_cost_usd`, `report_status` of the linked communication report). `plan`: `{summary, clarity, professionalism, did_well: [{point, evidence_type: camera|transcript|report, evidence}], improve: [{…, suggestion}], body_language_exercises, speaking_exercises, next_session: {mode, topic, duration_min, reason}, camera_limited: [metric keys not measured], communication_available}`. Points whose evidence can't be checked are removed before saving.
- `POST /presentation/sessions/{id}/plan` → 202, writes the plan again (409 `no_voice` for camera-only sessions). Returns the session.
- `DELETE /presentation/sessions/{id}` → 204.
- `GET /presentation/progress?mode=&days=` (Phase 3) → `{sessions, usable_sessions, practice_minutes, this_month_minutes, last_month_minutes, points: [{id, started_at, mode, data_quality, duration_sec, facing_camera_pct, looking_down_pct, shoulders_level_pct, out_of_frame_per_min}], frequent_areas: [{area, sessions}]}`. `mode` is optional (`camera_only|interview|presentation|meeting`), `days` 1–3650 (omit for all time). Points are oldest first and leave out sessions with `insufficient` data; a value is `null` when it wasn't measured. `frequent_areas`: top 6 improvement areas by number of sessions.
- Voice sessions (`POST /sessions` `presentation` object, Phase 3 values): `interview_type` `general|technical|behavioural`; `presentation_topic` adds `client_pitch|product_demo|public_speech`; `meeting_scenario` adds `daily_standup|giving_feedback|negotiation|client_call`.
- `GET/PUT /settings` include `presentation_coach` (`female` | `male`).

## AI Learning Studio

All under `/learning`. Other users' records answer 404.

| Method and path | Purpose |
| --- | --- |
| `GET /learning/collections` | Collections with sources, status, consent and reading position |
| `POST /learning/collections` | `{title, description?, search_mode: "hybrid"\|"keyword", consent}` → 201 |
| `GET`, `PUT`, `DELETE /learning/collections/{id}` | Read; change title, search mode or consent; delete with files and conversations |
| `POST /learning/collections/{id}/files?filename=book.pdf` | Raw file as the body → 201. Errors: `unsupported_file` 415, `invalid_file` / `empty_file` 422, `duplicate_file` 409, `file_too_large` / `storage_full` 413 |
| `POST /learning/github/preview` | `{url}` → branch, commit, files, suggested files. Saves nothing. 10 per minute |
| `POST /learning/collections/{id}/github` | `{url, branch, commit_sha, paths}` → 201 |
| `GET /learning/collections/{id}/outline` | Documents and sections without text |
| `POST /learning/collections/{id}/session` | `{fresh}`: continue the latest conversation, or start a new one |
| `GET`, `DELETE /learning/sources/{id}` | Status and progress; remove |
| `POST /learning/sources/{id}/reprocess`, `/refresh` | Read again; move a repository to its latest commit |
| `GET /learning/sections/{id}` | Text of one section |
| `PUT /learning/sessions/{id}/position` | `{section_id}` → 204 |
| `POST /learning/sessions/{id}/ask` | `{question, section_id?, topic_id?, scope: "auto"\|"section", deep, request_id?}` (the same `request_id` again returns the first answer) → question and answer with citations and usage. Errors: `consent_required`, `no_material` 409. The limit of 15 per minute counts all AI requests of the Learning Studio |
| `GET /learning/collections/{id}/plan` | Topics with progress, level, goal, current topic, sections not in the plan |
| `POST /learning/collections/{id}/plan` | `{method: "ai"\|"outline"\|"goal", level, goal?}`: make or replace the plan; progress is kept. Errors: `no_material`, `no_plan`, `consent_required` 409 |
| `PUT /learning/collections/{id}/plan` | `{level}` |
| `POST /learning/collections/{id}/topics` | `{section_id}` → the topic for this section, made if needed |
| `PUT /learning/collections/{id}/topics/order` | `{topic_ids}`: all ids of the plan. `plan_changed` 409 |
| `PUT`, `DELETE /learning/topics/{id}` | `{title?, status?: "in_progress"\|"completed", part?, step?, felt?: "easy"\|"ok"\|"hard"}`; remove |
| `GET /learning/topics/{id}/lessons?part=1` | Saved lesson and explanations of a part. Never calls the AI |
| `POST /learning/topics/{id}/lessons` | `{part, variant: "lesson"\|"again"\|"simple"\|"examples"\|"deep"\|"diagram"\|"code", renew}` → the saved one, or a new one |
| `GET`, `POST /learning/topics/{id}/resources` | Found pages; `{wish?}` searches the web. `web_search_unavailable` 409 |
| `GET /learning/collections/{id}/resources`, `PUT /learning/resources/{id}` | Saved pages; `{saved}` |
| `GET`, `POST /learning/topics/{id}/practice` | Counts, understanding and revision date; `{part, want: "both"\|"questions"\|"cards"}` writes practice. Errors: `empty_practice`, `too_much_practice` 409 |
| `POST /learning/topics/{id}/quiz` | → `{round, questions}` without the answers. No AI |
| `POST /learning/questions/{id}/answer` | `{round, choice?}` or `{round, text?}`; neither means "I don't know". Repeating a round returns the saved result. AI only for text |
| `DELETE /learning/questions/{id}` | Remove a question and its results |
| `POST /learning/topics/{id}/review` | `{round?}`: set the next revision date. `no_answers` 409 |
| `GET /learning/topics/{id}/recap`, `/cards` | Recap from saved content; cards of the topic |
| `GET`, `POST /learning/collections/{id}/cards` | Cards; `{front, back, topic_id?}` → 201 |
| `PUT`, `DELETE /learning/cards/{id}`, `POST /learning/cards/{id}/review` | Change; remove; `{rating: "again"\|"hard"\|"easy"}` |
| `GET /learning/revision?collection_id=` | Due cards and topics with reasons, mistakes, what comes next |
| `GET`, `POST /learning/collections/{id}/notes`, `PUT`, `DELETE /learning/notes/{id}` | Notes: `{kind, title, body, topic_id?, section_id?}`; `{title?, body?, done?}` |
| `GET`, `POST /learning/topics/{id}/tasks` | Hands-on tasks; `{size: "exercise"\|"project", wish?}` writes one |
| `PUT`, `DELETE /learning/tasks/{id}` | `{done?, submission?}`; remove |
| `POST /learning/tasks/{id}/hint`, `/solution`, `/review` | Next hint (no AI); solution, written once; `{submission, deep}` |
| `GET`, `POST /learning/journal` | Entries, newest first; filters `q`, `start`, `end`, `collection_id`, `topic_id`, `kind`, `understanding`, `drafts`, `limit`, `offset`. `POST {client_id, title, ...}` → 201; the same `client_id` changes that entry |
| `GET`, `PUT`, `DELETE /learning/journal/{id}` | One entry; only the fields that are sent change |
| `GET /learning/journal/summary` | Totals, and the courses and topics to filter by |
| `GET`, `POST /learning/journal/reflection` | Today's results and questions (no AI); `{answers: [{key, text}], use_ai, understanding?}` → entry. One AI call with `use_ai: true` |
| `GET /learning/activity`, `POST /learning/activity/time` | Study time, streak, finished steps, eight weeks; `{seconds, collection_id?, topic_id?}` adds up to 120 measured seconds |
| `GET /learning/voice`, `GET /learning/voice/status`, `PUT /learning/voice/consent` | Unfinished sessions and last explanations; provider, consent and natural voice; `{allow}` |
| `POST /learning/voice/sessions`, `PUT`, `DELETE /learning/voice/sessions/{id}` | `{topic_id, mode: learn or explain, fresh}` starts or continues; `{transcript?, part?, position?, status?}` |
| `POST /learning/voice/sessions/{id}/clips?clip_id=&seconds=` | Body: one recording. Returns its text; the same `clip_id` is written down once |
| `POST /learning/voice/sessions/{id}/check` | `{transcript}` → result, one AI call. `422 tell_me_more` without AI if there is too little |
| `GET /learning/topics/{id}/teachbacks` | All attempts of a topic |
| `POST /learning/teachbacks/{id}/answer`, `POST .../journal`, `DELETE .../transcript` | Complete explanation from the lesson; journal draft; delete the learner's words. No AI |
| `POST /learning/voice/speech` | `{topic_id, text}` → WAV in the natural voice. `409 voice_changed_text` if it changed the words |
| `GET /learning/analytics?start=&end=&collection_id=` | Totals, weeks, months, topics with levels, trends, gaps, recommendations. No AI |
| `GET`, `POST`, `DELETE /learning/analytics/summary` | The saved summary and whether a new one makes sense; write one (one AI call, `409 nothing_new` without enough new results); delete |
| `GET`, `POST /learning/goals`, `PUT`, `DELETE /learning/goals/{id}`, `PUT .../status` | Goals with their progress; `{title, period, metric, target, collection_id, topic_scope, topic_ids, target_date, activity}`; `{status: "active"\|"finished"}` |
| `GET /learning/usage/report?start=&end=&collection_id=` | The same by day, plus failed calls, tokens per study session, and saved lessons and quizzes used again. No AI |
| `GET /learning/usage?collection_id=&session_id=` | Tokens and estimated cost per task and model |
