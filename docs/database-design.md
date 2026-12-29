# Database design (Phases 1–4)

SQLite via SQLAlchemy 2.0 (async, `aiosqlite`); migrations in `backend/alembic/versions/`. Only portable column types are used so PostgreSQL can replace SQLite by changing `DATABASE_URL`. All tables have `created_at` / `updated_at` (UTC). Foreign keys cascade on delete.

```
users 1──1 user_settings
  │
  ├──* ai_provider_configs        (one per provider)
  │
  └──* practice_sessions 1──* conversation_messages
                         1──* usage_records
```

## users
| Column | Type | Notes |
| --- | --- | --- |
| id | int PK | |
| display_name | varchar(120) | |
| english_level | varchar(20) | beginner / intermediate / advanced |

Phase 1 creates one local user at startup.

## user_settings
| Column | Type | Notes |
| --- | --- | --- |
| user_id | FK users, unique | |
| preferred_provider | varchar(30) | `openai` |
| realtime_model, transcription_model, voice | varchar | validated against the provider catalog |
| default_level, default_duration_min | | |
| mic_type | varchar(20) | auto (default since migration 0012) / headset / laptop / off → OpenAI noise reduction near_field / far_field / none (migration 0002) |
| store_audio | bool | always false in Phase 1 (no audio is stored) |

## ai_provider_configs
| Column | Type | Notes |
| --- | --- | --- |
| user_id, provider | unique together | |
| encrypted_api_key | text | `v1:` + base64(nonce ‖ AES-256-GCM ciphertext), AAD `user:{id}:provider:{name}` |
| key_hint | varchar(16) | last 4 characters only |
| status | varchar(20) | valid / invalid / unchecked |
| last_validated_at, last_error | | |

## practice_sessions
| Column | Type | Notes |
| --- | --- | --- |
| user_id | FK | index `(user_id, started_at)` |
| provider, model, transcription_model, voice, mode | | what was actually used (`mode` = `realtime`; Learning Mode later) |
| topic_key, level, planned_duration_min | | |
| status | varchar(20), indexed | active / completed / interrupted / failed |
| prompt_version | varchar(20) | coach prompt version used |
| started_at, last_activity_at, ended_at | timestamptz | |
| duration_seconds | int | wall-clock from start to end |
| end_reason | varchar(40) | user_ended, time_limit, page_closed, page_refresh, connection_lost, error, stale, superseded |
| error_message | varchar(500) | |

## conversation_messages
| Column | Type | Notes |
| --- | --- | --- |
| session_id | FK | index `(session_id, sequence)` |
| role | user / assistant | |
| text | text | **the learner's original words, verbatim** (foundation for Phase 2 corrections) |
| provider_item_id | varchar(120) | unique per session → idempotent saves |
| sequence | int | conversation order assigned by the client |
| is_complete | bool | false when a coach reply was interrupted |
| spoken_at | timestamptz | |

## usage_records
| Column | Type | Notes |
| --- | --- | --- |
| session_id, provider_response_id | unique together | |
| kind | response / transcription | |
| model | | |
| input_text/audio/cached_tokens, output_text/audio_tokens, audio_seconds | | as reported by the provider |
| estimated_cost_usd | float, nullable | null when no verified price exists |
| price_table_version | | |
| raw | text | the reported usage JSON |

## Phase 2 additions (migration `0003_coaching_reports`)

- `conversation_messages.speech_ms` (int, nullable): how long the learner spoke in that turn, from OpenAI's voice-activity start/stop events.
- `user_settings.analysis_model` (default `gpt-6.1-terra`) and `auto_analyze` (bool, default true).

### session_reports
One per session (`session_id` unique, cascade delete). `status`: pending / running / completed / failed / insufficient. `model`, `prompt_version`, `error_message`, `started_at`, `completed_at`. Scores `grammar_score`, `vocabulary_score`, `fluency_score`, `pronunciation_score` (always null for now), `overall_score`, `cefr_estimate`. `metrics_json` (measured fluency numbers), `content_json` (summary, strengths, improvement areas, repeated mistakes, exercises, vocabulary to practise, next topic). `input_tokens`, `output_tokens`, `estimated_cost_usd`.

### sentence_corrections
The learner's mistakes and their status (this is the mistake history). `user_id`, `session_id`, `report_id`, `message_id` (SET NULL), `original` (verbatim), `corrected`, `natural`, `professional`, `explanation`, `category`, `severity`, `is_grammar_error`, `position`, `status` (to_practice / learned), `attempts`, `correct_attempts`, `last_practiced_at`, `learned_at`. Index on `(user_id, status)`.

### vocabulary_suggestions
`user_id`, `session_id`, `report_id`, `message_id`, `original_phrase`, `suggestion`, `meaning`, `example`, `when_to_use`, `position`.

### practice_attempts
`correction_id` (cascade), `user_id`, `target_variant` (corrected / natural / professional), `transcript`, `similarity`, `is_correct`, `repeated_original_mistake`, `feedback`, `created_at`. **No audio is stored.**

## Phase 3 additions (migration `0004_vocabulary_notebook`)

- `vocabulary_suggestions.status` (`new` / `learned`, default `new`) and `learned_at`.
- Progress analytics (streaks, weekly totals, trends, recurring mistakes, recommendations) are computed on request from existing tables, so there is no separate progress table to fall out of sync.

## Phase 4 additions (migration `0005_writing_practice`)

### writing_submissions
`user_id` (cascade), `provider`, `model`, `kind` (sentence / paragraph / email / message), `context` (who it's for, optional), `original_text` (always kept verbatim), `corrected_text`, `natural_text`, `professional_text`, `summary`, `changes_json` (original, improved, explanation, category, is_mistake), `vocabulary_json`, `exercises_json` (instruction, sentence, model_answer), `mistake_count`, `input_tokens`, `output_tokens`, `estimated_cost_usd`, `created_at`. Index on `(user_id, created_at)`.

### writing_exercise_attempts
`submission_id` (cascade), `exercise_index`, `answer`, `is_correct`, `feedback`, `suggestion`, `created_at`.

Gemini needs no new columns: sessions already store `provider`, and Gemini keys use `ai_provider_configs` like OpenAI keys.

## AI Presentation Coach (migration `0006_presentation_coach`)

### presentation_sessions
`user_id` (cascade), `scenario`, `topic`, `posture_mode` (sitting / standing), `coach` (female / male), `planned_duration_sec`, `duration_sec`, `analysed_sec`, `end_reason`, `data_quality` (good / limited / insufficient), `metrics_json` (framing, head, posture, movement and hands percentages and counts), `highlights_json`, `improvements_json` (area, observation, suggestion), `exercises_json`, `tips_shown`, `client_version`, `started_at`, `created_at`. Index on `(user_id, started_at)`. **No images, video or landmarks are stored.**

### Phase 2 (migration `0007_presentation_voice`)
`presentation_sessions` gains `mode` (camera_only / interview / presentation / meeting, default camera_only), `practice_session_id` (nullable FK to `practice_sessions`, `ON DELETE SET NULL`, indexed: the voice conversation recorded alongside, whose transcript and report are reused), `plan_status` (none / waiting / pending / running / completed / failed / skipped), `plan_json`, `plan_error`, `plan_model`, `plan_input_tokens`, `plan_output_tokens`, `plan_cost_usd`. Voice sessions use hidden topic keys `pc_interview`, `pc_presentation`, `pc_meeting` (no schema change).

### user_settings
New column `presentation_coach` (`female` default): which illustrated coach to show.

## Authentication (migration 0008)

| Table / columns | Purpose |
| --- | --- |
| `users.email` (unique, lower-case), `password_hash` (Argon2id), `is_active`, `last_login_at`, `password_changed_at` | Sign-in. Empty email/password = the pre-login local user until claimed with `scripts.create_user --claim-existing`; such a user cannot sign in |
| `auth_sessions` (`user_id`, `token_hash` unique, `remember`, `last_seen_at`, `expires_at`, `revoked_at`, `user_agent`) | One row per sign-in. Only the SHA-256 fingerprint of the cookie token is stored |
| `invites` (`code_hash` unique, `note`, `expires_at`, `used_at`, `used_by_user_id`) | Single-use invite codes, stored as fingerprints |
| `login_attempts` (`email_hash`, `ip`, `created_at`) | Failed sign-ins for temporary throttling; rows older than the window are deleted |

Before any migration, the SQLite file is backed up to `backend/data/backups/` (newest 5 kept).

## AI Learning Studio (migrations 0009 to 0011)

Only new tables. Every table has `user_id`; deleting a collection removes everything below it, except usage totals.

| Table | Purpose |
| --- | --- |
| `learning_collections` | Title, search mode, and the consent (`consent_provider`, `consent_at`) |
| `learning_sources` | An uploaded file or a repository: status, progress, content hash, stored name; branch, commit and chosen files. `pending_commit_sha` is set while an update runs |
| `learning_documents` | One file inside a source |
| `learning_sections` | Outline and text. `key` identifies a section by its heading path, so ids survive reading again |
| `learning_chunks` | Passages used for search, with pages or lines |
| `learning_chunks_fts` | FTS5 keyword index of the passages, kept in step by triggers |
| `learning_embeddings` | Vectors, unique per user, model, size and text hash |
| `learning_sessions`, `learning_messages` | Conversations, notes about older messages and reading position |
| `learning_usage` | One row per AI call: task, model, tokens (empty if not reported), estimated cost |
| `learning_plans` | Level, goal and origin of the plan, one per collection |
| `learning_topics` | The roadmap and progress: status, part, step, last studied, completed |
| `learning_topic_sections` | Which sections a topic teaches |
| `learning_lessons` | Saved lessons and explanations, unique per user, collection, sections, part and kind; with source fingerprint, model and tokens |
| `learning_resources` | Web pages found for a topic; saved ones stay when the plan changes |
| `learning_questions`, `learning_attempts` | Saved quiz questions with the source fingerprint; one row per answer, unique per question and round |
| `learning_flashcards` | Front, back, last rating, stage and due date |
| `learning_notes` | Notes with kind, topic and "answered" mark; they stay when the topic is removed |
| `learning_tasks` | Hands-on task, shown hints, handed-in work, last five reviews, solution |
| `learning_journal_entries`, `learning_activities` | Journal entries; finished steps and study time per day. Migration 0013, see [LEARNING_DATA_MODEL.md](LEARNING_DATA_MODEL.md) |
| `learning_voice_sessions`, `learning_teachbacks` | Voice Learning: position or transcript; checked explanations. Migration 0014, see [LEARNING_DATA_MODEL.md](LEARNING_DATA_MODEL.md) |
| `learning_goals`, `learning_mastery_history` | Goals; one row per change of a topic's level. Migration 0015, see [LEARNING_DATA_MODEL.md](LEARNING_DATA_MODEL.md) |

Migration 0010 adds `learning_plans` to `learning_resources` and one nullable column, `learning_usage.web_searches`. Migration 0011 adds the last five tables and nullable columns to `learning_topics`: `scope`, `points_json` and `minutes` for goal roadmaps, and `review_stage`, `review_due_at`, `reviewed_at`, `review_round` and `felt` for revision. Existing rows are not changed.

Uploaded files are in `backend/data/learning/<user id>/`. The automatic backup before a migration covers the database only.
