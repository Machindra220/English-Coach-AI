# Learning data model

Tables added by the journal, analytics and voice phases. The tables of the AI Learning Studio itself are in [database-design.md](database-design.md).

## Phase 1, migration 0013

**`learning_journal_entries`**: one row per entry. `user_id`, `day` (the learner's own date), `kind` (`note`, `topic`, `quiz`, `task`, `revision`, `reflection`), `origin` (`manual`, `auto`, `ai`), `draft`, `edited`, `title`, `collection_id` and `topic_id` (empty after deletion), `course` and `topic` (names, kept after deletion), the texts `covered`, `concepts`, `takeaways`, `understood`, `difficult`, `mistakes`, `questions`, `next_steps`, `reflections`, `understanding` (1 to 5 or empty), `event_key`.

**`learning_activities`**: finished steps and measured study time. `user_id`, `kind` (`study`, `topic`, `quiz`, `task`, `revision`, `reflection`), `day`, `seconds` (only for `study`), `collection_id`, `topic_id`, `label`, `event_key`. Study time has one row per day, collection and topic, so the table stays small.

**`user_settings.auto_journal`**: add entries automatically, on by default.

`event_key` is unique per user. It makes a repeated event update its row instead of adding a second one:

| Event | Key in the journal | Key in the activity |
| --- | --- | --- |
| Topic completed | `topic:<topic>:<day>` | same |
| Quiz | `quiz:<topic>:<day>` | `quiz:<round>` |
| Revision | `revision:<topic>:<day>` | same |
| Task done | `task:<task>` | same |
| Own entry | `note:<id made by the browser>` | none |
| Reflection | `reflection:<day>:<hash of the answers>` | same |
| Study time | none | `study:<day>:<collection>:<topic>` |

The migration adds two tables and one column. Existing rows are not changed, and nothing is filled in for the past. Going back to 0012 removes the journal and the study time.

Every query is limited to the signed-in user. Another user's id gives "not found", also when it is used as the course or topic of an entry.

## Phase 2, migration 0014

**`learning_voice_sessions`**: one row per visit to Voice Learning. Topic, `mode` (`learn`, `explain`), `status` (`open`, `ended`, `completed`), `part` and `position` in the lesson, `transcript`, `audio_seconds`, the ids and texts of the recordings already written down (removed when the session is completed), and the live conversation, if there was one. Never audio.

**`learning_teachbacks`**: one row per checked explanation. Topic and its name, `number` of the attempt (empty if it was too unclear to score), transcript, results per key point, scores, English feedback, a fingerprint of the key points (only attempts with the same one are compared), journal entry, model and tokens.

**`learning_usage`**: `audio_seconds` and `audio_tokens`, empty where the provider doesn't report them.

**`user_settings.voice_consent_provider`**: the provider that may receive recordings, or empty.

A finished explanation also writes one row in `learning_activities` with the kind `teachback`. Going back to 0013 removes explanations and voice sessions.

## Phase 3, migration 0015

**`learning_goals`**: one row per goal. Title, `period` (`day`, `week` or empty), `metric` and `target`, course, `topic_scope` (`none`, `all`, `chosen`) with the chosen topics, `target_date`, preferred `activity`, `status`, `start_day`, `finished_day`. Progress is not stored; it is counted from the records.

**`learning_mastery_history`**: one row when the level of a topic changes: topic, day, level, average and number of results. Never filled in for the past.

**`user_settings.learning_summary_json`**: the last AI summary with its time and the number of results behind it, or empty.

The migration adds two tables and one column and changes no row. Going back to 0014 removes goals, level history and the summary.
