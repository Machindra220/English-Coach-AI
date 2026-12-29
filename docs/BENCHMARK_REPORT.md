# Benchmark of the learning section

Measured on 2026-12-29 with the app's own code and a **stand-in for the AI provider**. Tokens are characters divided by 4: **estimates, not billed tokens**. Your real numbers are under **Analytics, AI use in these dates**.

Run it yourself (backend folder, venv active):

```powershell
python -m pytest tests/test_token_budget.py -s -q
```

The test fails when a task goes above its limit.

## Tokens sent

"Simple design" is a calculated comparison: the same work sent the obvious way, for example the whole document with every question. It was never part of this app. For quizzes and exercises it is the app **before Phase 4**.

| Work | Simple design | Built | AI calls | Change |
| --- | --- | --- | --- | --- |
| Topic explanation, first time | 39,854 | 6,103 | 1 | -85% |
| Topic explanation, opened again | 6,103 | 0 | 0 | -100% |
| Quiz questions and flashcards (before Phase 4 / now) | 6,079 | 2,069 | 1 | -66% |
| Hands-on exercise (before Phase 4 / now) | 5,739 | 1,729 | 1 | -70% |
| Checking an open answer | 4,864 | 263 | 1 | -95% |
| Teach-back evaluation, with a saved lesson | 6,349 | 2,333 | 1 | -63% |
| Teach-back evaluation, same text sent again | 6,349 | 0 | 0 | -100% |
| Teach-back evaluation, without a lesson | 6,349 | **2,845** | 1 | -55% |
| Question about the material (document retrieval) | 39,854 | 3,054 | 1 | -92% |
| Journal entry for a finished topic | 2,060 | 0 | 0 | -100% |
| Help me reflect | 2,060 | 878 | 1 | -57% |
| Opening analytics | 1,203 | 0 | 0 | -100% |
| Opening goals, activity, journal, AI use, revision | 0 | 0 | 0 | |

Analytics summary, only after a click: about 594 tokens for 6 topics, at most 1,238 (target 1,500).

### Targets that were missed
- **Teach-back without a saved lesson: 2,845, target 2,500.** The key points must first be found in the material. Sending less would risk judging you on an incomplete text, so it stays.
- **Very long explanations:** the longest allowed one (8,000 characters) needs about 3,400.
- **Length of the answers** can only be measured with a real provider.

Other documents give other numbers: with the sample text in [VOICE_BASED_LEARNING.md](VOICE_BASED_LEARNING.md) an evaluation needed about 1,900 with a lesson and 3,100 without.

## Response time

Time in the app itself, without the AI's thinking time, which can't be measured without a real provider: 7 to 52 ms for every row above.

With a lot of data (500 topics, 5,000 questions, 20,000 answers, 20,000 AI calls):

| Page | Before Phase 4 | Now |
| --- | --- | --- |
| Revision | 450 ms | **128 ms** |
| Analytics | not measured separately | 229 ms |
| AI use | new | 77 ms |
| Activity | | 23 ms |
| Journal, goals | | 1 to 2 ms |

Slow connection (400 kbit/s, 400 ms delay, Chrome):

| Step | Time | Loaded |
| --- | --- | --- |
| First visit until you can sign in | 3.8 s | 123 kB |
| Dashboard, second visit | 1.8 s | 5 kB |
| A saved lesson | 2.1 s | 7 kB |
| Analytics, goals, journal (test account with two months of data, page load) | 2.2 to 2.7 s | 17 to 21 kB |

An answer whose reply got lost was sent twice and stored once.

## The 13 acceptance criteria

| # | Criterion | Result | Evidence |
| --- | --- | --- | --- |
| 1 | AI requests contain only relevant context | Met | Table above; `test_token_benchmark`, `test_practice_is_written_once_from_the_topic_only` |
| 2 | Complete documents are not repeatedly sent | Met | 3,054 instead of 39,854 for a question; the same tests |
| 3 | Duplicate AI calls are avoided | Met | `test_one_explanation_makes_one_evaluation`, `test_a_question_sent_again_gets_the_first_answer`, `test_paid_calls_are_never_sent_again_after_a_timeout` |
| 4 | Analytics without AI | Met | 0 calls in `test_token_benchmark`; `test_every_number_matches_the_calculation` |
| 5 | Journal entries are stored and reused | Met | `test_finished_topic_writes_one_entry_without_ai`, `test_entries_outlive_their_course` |
| 6 | Teach-back is evaluated after the explanation | Met | `test_one_explanation_makes_one_evaluation`; recordings only become text (`test_recordings_need_consent_and_become_text_once`) |
| 7 | Existing voice functionality is reused | Met | `test_live_tutor_uses_the_existing_voice_connection`; reading uses the browser's voice |
| 8 | Caching and invalidation work | Met | `test_changed_material_retires_questions_but_keeps_results`, `test_summary_is_one_small_call_and_only_with_new_results`, `test_natural_voice_is_paid_once_and_must_say_the_text` |
| 9 | Model choice is configurable and fits the task | Met | Small model for lessons, quizzes and questions, larger one for evaluations; can be changed in Settings. Quality with real models: your test |
| 10 | Token and resource use can be measured | Met | Analytics, AI use; `test_usage_report_counts_calls_and_reused_work`. Speech in minutes, "not reported" where the provider says nothing |
| 11 | User data and caches are isolated | Met | `test_every_route_with_an_id_is_covered_by_the_isolation_tests`, `test_user_b_cannot_reach_user_a_material` |
| 12 | Existing functions remain intact | Met in tests | All 486 backend and 326 frontend tests; 24 pages opened in two layouts. Real providers, a real microphone and Windows: your test |
| 13 | Optimisation is tested | Met | This report; the limits are part of the tests |
