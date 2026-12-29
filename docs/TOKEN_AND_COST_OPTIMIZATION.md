# Token and cost optimization

The rule: **send the smallest useful context, and never pay twice for the same thing.**

## What Phase 1 does

| Measure | Effect |
| --- | --- |
| Targeted retrieval | At most 6 passages and about 3,000 tokens per question, whatever the size of the material |
| Outline, reading, keyword search | No AI at all, so free |
| Fingerprints | Unchanged text is never indexed twice, also after an update of a repository |
| Search vector of a question is kept | The same question doesn't pay for search again |
| Short conversation memory | Last 4 messages (about 800 tokens) plus notes of at most 120 words, instead of the whole conversation |
| Low-cost model by default | The stronger model only runs when you tick **Deep dive** |
| "Explain this" stays on the open section | No unrelated passages |
| No automatic resend after a slow answer | A question is never billed twice because of a timeout |
| Output limit | 3,000 tokens (6,000 for a deep dive), including the model's hidden reasoning |

## What Phase 2 adds

| Measure | Effect |
| --- | --- |
| Lessons and explanations are saved | Opening one again costs nothing, also after a new plan with the same sections |
| Only the text of the open topic | At most about 5,000 tokens of source per lesson part |
| One call for a whole lesson | The steps, exercise and check questions come together; going through them is free |
| Plan from the outline | Headings and first words only. **Use the outline** and **Teach me this** use no AI |
| Check questions run in the browser | No call for an answer |
| Low-cost model for plans and lessons | Only **Deep dive** uses the analysis model |
| Double click or two tabs | One call |
| Changed text or settings | The lesson is marked; it is never rewritten by itself |
| Web search only on request | At most 3 searches per press |

## What Phase 3 adds

| Measure | Effect |
| --- | --- |
| Questions and flashcards come from one call | The topic is sent once, not twice |
| Practice is saved | Quizzes, flashcards, the revision page, the recap and notes use no AI |
| Multiple choice, true/false and **I don't know** are checked by the app | No call |
| An open answer sends only the question, the expected points and your answer | About 330 tokens instead of the whole topic again |
| Hints are written with the task | Asking for a hint is free |
| A review sends the task and your work, not the topic | Cost depends on the length of your work |
| The solution is written only on request, once | Nothing is spent on solutions you don't need |
| Revision dates and understanding are simple rules | No AI |
| Low-cost model | Only **Thorough review** uses the analysis model |

## What Phase 4 adds (whole app)

| Measure | Effect |
| --- | --- |
| Weak matches are left out | A question sends only passages that fit clearly, instead of always filling up to 6 |
| No reasoning for simple jobs | Notes, exercise checks and sentence feedback run without hidden reasoning tokens |
| No automatic cache fee | Since GPT-5.6, OpenAI charges 25% extra for writing a prompt to its cache. These prompts are rarely repeated within minutes, so the app switches that off for text calls |
| Same text or answer again | Within 15 minutes the same text returns the saved feedback; the same exercise answer is never checked twice |
| Lost replies | Asking again returns the first answer. No paid call is repeated after a timeout, now also for reports, writing, speech and transcription |
| Shorter prompts | Reports send the coach's turns shortened; improvement plans don't repeat the transcript when the report covers it |
| Limited voice context | The coach keeps about the last 12,000 tokens of a conversation in mind (`REALTIME_CONTEXT_TOKENS`). Without a limit every turn of a long session costs more than the one before |
| Silence isn't sent to Gemini | Less audio to pay for |

### Before and after

The same work with the Phase 3 and the Phase 4 version and a stand-in for the AI provider. Tokens are **estimates** (characters divided by 4, input only):

| Workflow | Before | After | Change |
| --- | --- | --- | --- |
| 8 questions in one conversation about an 8-chapter guide | 19,426 | 13,119 | -32% |
| One question whose reply got lost and was sent again | 4,972 (3 calls) | 1,141 (2 calls, one of them short notes) | -77% |
| The same email checked twice | 1,524 (2 calls) | 795 (1 call) | -48% |
| Report on a conversation of 40 turns | 3,689 | 3,436 | -7% |

**Quality gate:** a test asks 8 questions with different wording. Each must still find its section, with at most 4 passages on average (now 3.25 instead of 6). It uses stand-in search vectors, so real questions may behave a little differently. If answers seem to miss something, tick **Deep dive** or ask more precisely. The cut-offs are `MIN_SIMILARITY_SHARE` and `MIN_KEYWORD_SHARE` in `backend/app/learning/retrieval.py`.

**Voice:** by calculation from the published prices, the limit saves nothing in short sessions. For OpenAI it starts to help after about 13 minutes; for Gemini, which charges the whole context on every turn, a 30-minute session should cost roughly two thirds less for context. Not measured with real sessions.

## Learning journal

Automatic entries use no AI. A reflection is one call to the everyday model. Figures: [IMPLEMENTATION_PROGRESS.md](IMPLEMENTATION_PROGRESS.md).

## Voice Learning

- Lessons are read by the browser: 0 tokens. Extra explanations and complete explanations come from what is already saved.
- One evaluation after you finish, never while you speak. With a saved lesson about 1,900 tokens in, instead of about 6,700 with the whole topic.
- Too short texts, repeated clicks and lost replies don't cause a second call.
- Figures, prices and the cases above the target: [VOICE_BASED_LEARNING.md](VOICE_BASED_LEARNING.md#tokens-and-cost).

## Practice from the saved lesson

The first quiz, flashcards and exercise of a topic are made from the lesson you already have, not from the whole text again: about 2,100 instead of 6,100 tokens for a quiz with cards, about 1,700 instead of 5,700 for an exercise. **More questions**, projects, code and very short lessons still use the full text, so nothing gets lost. Without a saved lesson nothing changes.

All measurements: [BENCHMARK_REPORT.md](BENCHMARK_REPORT.md).

## Analytics and goals

Levels, trends, gaps and goals are counted by code: 0 tokens, also on every refresh. The optional summary is one call with about 600 to 1,240 tokens in, and only after 5 new results. Figures: [LEARNING_ANALYTICS.md](LEARNING_ANALYTICS.md#summary-in-words).

## Measured example (Phases 1 to 3)

A generated 400-page PDF with about 449,000 tokens of text and a stand-in for the AI provider: ten questions in a row sent **about 2,800 to 3,000 tokens each** (estimated from the text length), which is 0.7% of the document, and the size didn't grow with the conversation.

In the same document an AI plan of 50 chapters sent **about 2,500 tokens**, and five lessons sent **about 6,150 tokens each** (5,000 of them source text). Opening a saved lesson made no call.

Practice for one topic sent **about 5,850 tokens**, a hands-on task about 5,500, checking one open answer **about 330**, a review of 60 short lines about 620, a solution about 190 and a goal roadmap about 430. The revision page, recap, quiz selection and card reviews made no call.

At the prices of 27 Dec 2026 for OpenAI:

| Action | Estimated cost |
| --- | --- |
| Index those 400 pages once ($0.02 per 1M tokens) | about $0.009 |
| One question, 3,000 tokens in and 500 out, `gpt-6-luna` ($0.10 / $0.50 per 1M) | about $0.0006 |
| The same as a deep dive with 1,500 out, `gpt-6.1-terra` ($1.00 / $5.00 per 1M) | about $0.011 |
| An AI plan, 2,500 tokens in and about 4,000 out, `gpt-6-luna` | about $0.002 |
| One lesson part, 6,150 tokens in and about 2,000 out, `gpt-6-luna` | about $0.002 |
| A deep dive on it, about 3,000 out, `gpt-6.1-terra` | about $0.02 |
| Practice for one topic, about 3,000 out, `gpt-6-luna` | about $0.002 |
| Checking one open answer, about 200 out, `gpt-6-luna` | about $0.0002 |
| A hands-on task, about 1,000 out, `gpt-6-luna` | about $0.001 |
| Finding web resources: $0.01 per search plus tokens | about $0.01 to $0.04 |

Output lengths are assumptions; the app shows the real numbers.

## What you see

- Under every answer: passages sent, tokens in and out, estimated cost and model.
- Under the question box: the total of this conversation.
- In **Settings, Your AI usage**: the last 30 days for the whole app: voice, reports, writing, presentation plans and the Learning Studio.
- In **Analytics, AI use in these dates**: by task, model, day, week and month, failed requests, tokens per study session and requests avoided by saved lessons and questions.
- On the dashboard: totals per task and model. They stay when you delete a collection.

Token counts are the ones the provider reports. If it reports none, the app says so and doesn't guess. Failed calls that used tokens are counted. Costs are **estimates** from the price table in `backend/app/services/pricing.py`; update the table when prices change.

> The price table held OpenAI's half-price Batch rates for two models until this version. Costs shown for reports and writing are now about twice as high as before. Your real charges didn't change, and estimates saved earlier are not rewritten.

## Settings that change the cost

In `backend/.env`: `LEARNING_MAX_PASSAGES`, `LEARNING_PASSAGE_TOKEN_BUDGET`, `LEARNING_RECENT_MESSAGES`, `LEARNING_HISTORY_TOKEN_BUDGET`, `LEARNING_LESSON_TOKEN_BUDGET`, and `REALTIME_CONTEXT_TOKENS` for voice. Set a monthly limit with your provider as well.
