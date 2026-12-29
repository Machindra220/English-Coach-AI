# Learning progress and assessment

Phase 3 of the AI Learning Studio: quizzes, flashcards, revision, notes, hands-on tasks and roadmaps for a goal. For everyday use see the [user guide](AI_LEARNING_STUDIO_USER_GUIDE.md).

```mermaid
flowchart LR
  T[Topic] --> P[Practice: one AI call,<br/>questions and cards are saved]
  P --> Q[Quiz, 5 questions]
  P --> F[Flashcards]
  Q --> S[Understanding and<br/>next revision date]
  F --> S
  S --> R[Revision page: what is due] --> Q
  T --> H[Hands-on task] --> W[Your work] --> V[Mentor review] --> W
```

## Quiz

- Kinds: multiple choice, true/false, short answer, explain in your own words, scenario, practical.
- A round has up to 5 saved questions. Questions you missed come first, then new ones, then the ones you answered longest ago. Questions answered today come last.
- The browser never gets the right answer before you have answered.

| Answer | Checked by | Score |
| --- | --- | --- |
| Multiple choice, true/false | The app, without AI | 0 or 100% |
| Open answer | One small AI call. It says for each expected point whether your answer contains it | Points found ÷ all points, calculated by the app |
| **I don't know** | The app | 0% |

- Spelling and grammar don't count. AI can judge wrongly; **Bad question? Remove it** deletes a question with its results.
- If your material changes, questions from the old text are no longer asked. Your results stay.

## Understanding

Each topic has a level: Not started, Learning, Needs practice, Developing, Proficient or Strong understanding. It is calculated by the app from quizzes, reviewed tasks and explanations. Only the latest result per question counts, and a second try on the same day doesn't, because the answer was just shown. The exact rules are in [LEARNING_ANALYTICS.md](LEARNING_ANALYTICS.md#levels).

One easy question can therefore never make a topic strong. **Mark as completed** is your own decision and is separate from this level.

## Revision schedule

Intervals are 1, 3, 7, 14, 30 and 60 days. Change them with `LEARNING_REVIEW_DAYS` in `backend/.env`.

| What happened | Next interval |
| --- | --- |
| Quiz 80% or more, or card **Easy** | The next longer one |
| Quiz 60 to 79%, or card **Difficult** | The same one again |
| Quiz below 60%, or card **Didn't know** | Back to 1 day |
| Only read the recap (**I revised this**) | The same one again, because reading doesn't show that you remember |
| You say the topic felt **Difficult** | At most 1 day |
| You complete a topic without a quiz | First revision after 1 day |

Items become due 8 hours early, so evening study is ready the next morning. A quiz round counts once. If you repeat a missed card in the same round, only the first rating is saved.

The **Revision** page shows due cards, due topics with the reason, answers to look at again and what comes next, for all collections. It uses no AI.

## Quick recap

The recap under **Practice** is put together from the saved lesson, cards and answers: key points, terms, diagrams, common mistakes and your wrong answers. Nothing is written again.

## Notes

Kinds: note, explanation, code, link, question to revisit. **Save to notes** copies an answer or explanation together with its sources, without AI. Notes are never sent to the AI. If a topic is removed, its notes stay.

## Hands-on tasks

1. Choose a short exercise or a small project. You can add a wish, such as "use Python".
2. The mentor writes the task, expected outcome, steps, criteria and three hints in one call. The app shows the hints one at a time, only when you ask.
3. Work on your own computer and paste the result. **Review my work** checks every criterion and gives hints for improvement, not the corrected solution.
4. The solution is written only when you ask for it and confirm. It is saved.

**Your code is read, never run.** The app has no code execution. The latest five reviews are kept, and the previous one is sent along so the mentor can see what changed.

## Roadmap for a goal

**New collection → A goal** makes a roadmap without any material: topics in order, what to know first, points covered, exercises and milestones.

- Everything comes from the AI's general knowledge. Lessons have no source numbers, and the app says so on each lesson and answer.
- A new roadmap keeps every topic you started or completed.
- A roadmap and material aren't mixed: a collection with material is planned from the material. If you add material later, topics from both stay visible.

## Progress is kept

Practice belongs to the sections it teaches, not to the plan, like lessons. A new plan keeps questions, results, cards, tasks and revision dates when a topic covers the same sections.

## Not included

Learning journal and voice explain-back come after Phase 4, as agreed in the plan.
