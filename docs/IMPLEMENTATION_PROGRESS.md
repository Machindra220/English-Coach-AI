# Learning Journal & Analytics + Two-Way Voice Learning: progress

| Phase | Content | Status |
| --- | --- | --- |
| Before Phase 1 | Listen buttons without OpenAI's speech model | Done, 2026-12-29 |
| 1 | Journal, automatic entries, reflection, study time, Overview | Built, 2026-12-29 |
| 2 | Explain it back by voice, then Learn by Voice | Built and tested a second time, 2026-12-29 |
| 3 | Analytics and goals | Built, 2026-12-29 |
| 4 | Optimisation, benchmark, final tests | Built, 2026-12-29, waiting for review |

## Phase 1

### Built
- Migration `0013`: `learning_journal_entries`, `learning_activities`, `user_settings.auto_journal`.
- Automatic entries for finished topics, quizzes, revisions and tasks, by code.
- Journal page: timeline, totals, search, filters, own entries with drafts and autosave, ratings.
- Help me reflect: questions by code, one optional AI call.
- Study timer, streak, weekly chart, Overview page.
- Details: [LEARNING_JOURNAL.md](LEARNING_JOURNAL.md), [LEARNING_DATA_MODEL.md](LEARNING_DATA_MODEL.md).

### Tokens
Measured with a stand-in provider, characters divided by 4. These are estimates, not billed tokens.

| | Simple design: AI writes each entry | Built |
| --- | --- | --- |
| AI calls for a finished quiz and topic | 2 | **0** |
| Input for these two entries, very short test lesson | about 1,310 | **0** |
| Reflection with four answers of about 80 tokens each | 1 call | 1 call, about 830 in, at most 1,500 out |
| Same reflection sent twice | 2 calls | **1 call** |
| Longest possible answers | | about 3,500 in |

Real lessons are longer than the test lesson, so the simple design would cost more than shown.

### Tests
- Backend: **441** passing. Frontend: **275** passing. Typecheck and build pass.
- Isolation: another account gets "not found" for reading, changing, deleting and linking.
- Browser run (Chrome, stand-in for OpenAI, time zone India): plan, lesson, quiz, completed topic, automatic entry, rating, reflection, own entry kept after a reload while typing; 1366 and 390 px, light and dark.

### Not yet verified
- A reflection with a real provider, and the app on Windows.

## Phase 2

### Built
- Migration `0014`: `learning_voice_sessions`, `learning_teachbacks`, audio columns in `learning_usage`, `user_settings.voice_consent_provider`. It also moves settings that still use a retiring speech-to-text model to `gpt-transcribe`.
- **Let me explain:** recordings, text to correct, one evaluation, attempts, complete explanation, journal entry as a draft.
- **Teach me:** the saved lesson read by the browser, spoken answers, extra explanations, questions, optional natural voice and live conversation.
- Results in the topic, the revision list, the journal and the Overview. Audio minutes in the usage table.
- Details: [VOICE_BASED_LEARNING.md](VOICE_BASED_LEARNING.md), [LEARNING_DATA_MODEL.md](LEARNING_DATA_MODEL.md).

### Tokens
One evaluation instead of sending the whole topic: about 1,900 instead of 6,700 tokens in with a saved lesson. Reading a lesson with the browser's voice: 0. All figures and the two cases above the target are in [VOICE_BASED_LEARNING.md](VOICE_BASED_LEARNING.md#tokens-and-cost). Characters divided by 4, with a stand-in provider.

### Tests
- Backend: **462** passing. Frontend: **306** passing. Typecheck and build pass.
- Isolation: another account gets "not found" on every new route.
- Browser runs (Chrome, simulated microphone): OpenAI stand-in with both ways of learning, a lost connection, a reload, a second attempt, journal, 1366 and 390 px, light and dark; Gemini stand-in with an explanation and a live conversation.

### Not yet verified
- Real speech recognition, natural voice and evaluations; a real microphone; the app on Windows.

### Second test round, 2026-12-29
Found and fixed:
- Saying "It's a container" was taken as answer A. A lone "a" now counts only at the end; "bee" and "see" are understood as B and C.
- The natural voice could start in a hidden tab, or together with the browser's voice, when the learner paused while it was loading.
- A text over 8,000 characters gave an unclear error. The page now says how much to shorten.
- Deleting a session, topic or collection in another tab during an AI call caused a server error. It is now a clear message, and the paid tokens stay in the usage list.
- Scores had wrong list markup for screen readers, and the keyboard focus was lost after a check.

Also checked: updating a database from 0012 to 0014 with data (no row lost, no broken links), and accessibility rules (axe, WCAG 2.1 A and AA) on the voice pages in both themes.

## Phase 3

### Built
- Migration `0015`: `learning_goals`, `learning_mastery_history`, `user_settings.learning_summary_json`.
- One rule for levels in the whole Studio, replacing the old three steps.
- **Analytics:** study time and activity by week and month, topics with their evidence, trends, level changes, repeated mistakes, gaps and recommendations with a button, AI use, filters for dates and course.
- **Goals:** daily or weekly targets, topics with a date, history, smaller target on request. Today's goal on the Overview.
- AI summary after a click.
- Fixed on the way: after a new learning plan, explanations, study time, journal entries and voice sessions lost their topic. They now move to the matching topic of the new plan.
- Details: [LEARNING_ANALYTICS.md](LEARNING_ANALYTICS.md), [LEARNING_DATA_MODEL.md](LEARNING_DATA_MODEL.md).

### Tokens
Opening Analytics, Goals and Overview: **0 AI calls**, counted in the browser run. A summary: one call, about 600 tokens in for 6 topics, about 1,240 at most (target 1,500). Characters divided by 4, with a stand-in provider.

### Tests
- Backend: **482** passing. Frontend: **323** passing. Typecheck and build pass.
- A test case calculated by hand covers every number of the page. Isolation: another account gets "not found" for goals.
- Browser run (Chrome, stand-in for OpenAI): analytics, filters, months, new goal with chosen topics, summary; 1366 and 390 px, light and dark; accessibility rules (axe, WCAG 2.1 A and AA) without findings.

### Not yet verified
- A summary from a real provider, and the app on Windows.

## Phase 4

### Built
- The first quiz, flashcards and exercise of a topic are made from the saved lesson; "more questions" uses the full text.
- **AI use** in Analytics: by task, model, day, week and month, failed requests, tokens per study session, requests avoided.
- An unsent recording survives leaving the page, until it is sent or discarded.
- The revision page is about three times faster with a lot of data.
- Correct heading order for screen readers on Dashboard, Settings, Account, Writing, Presentation Coach and Revision.
- No migration and no new packages.

### Tokens
Quiz with flashcards 6,079 to 2,069, exercise 5,739 to 1,729. All figures, one missed target and the 13 acceptance criteria: [BENCHMARK_REPORT.md](BENCHMARK_REPORT.md).

### Tests
- Backend: **486** passing. Frontend: **326** passing. Typecheck and build pass.
- 24 pages in Chrome at 1366 px light and 390 px dark: no accessibility findings (axe), no page wider than the screen, no errors.
- Slow connection, lost answer and offline notice checked in Chrome.

### Not yet verified
- Real AI providers, a real microphone and Windows.
