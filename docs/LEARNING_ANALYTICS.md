# Learning analytics and goals

Status: Phase 3 of "Learning Journal & Analytics + Two-Way Voice Learning" (see [IMPLEMENTATION_PROGRESS.md](IMPLEMENTATION_PROGRESS.md)).

Every number is counted by the server from saved results. Opening **Analytics**, **Goals** or **Overview** makes no AI call. Nothing is estimated or filled in for the past.

## Where the numbers come from

| Number | Counted from |
| --- | --- |
| Measured study time | The study timer, which runs only while a lesson or revision is open and used. Days before the timer existed have no time, and the page says how many active days that concerns |
| Study session | One topic studied on one day for at least a minute of measured time |
| Active day | A day with measured time, an answer, a checked task, an explanation, a revision or a completed topic |
| Quizzes, tasks, explanations | Finished rounds, tasks marked as done, explanations that could be scored |
| Your rating | Your last rating in the journal. It is shown beside the level and never changes it |

Weeks begin on Monday, in your time zone.

## Levels

One rule for the whole Studio, in `backend/app/learning/mastery.py`.

| Level | Rule |
| --- | --- |
| Not started | No lesson opened and nothing answered |
| Learning | Started, but fewer than 3 results, unless one of them is an explanation and there is another result or explanation |
| Needs practice | Average below 60% |
| Developing | 60% to 79%, or higher without the evidence for the next level |
| Proficient | At least 80%, from 5 or more results of at least two kinds (quiz, hands-on task, explanation) |
| Strong understanding | Proficient, and right (60% or more) in your own words on at least two different days |

What counts as a result:
- **Quiz:** your last answer to each question. If you repeat a question on the same day, only the first try counts, because the answer was just shown.
- **Hands-on task:** the last review of each task. "Yes" is 100%, "partly" 50%. Reviews after you opened the solution don't count.
- **Explanation:** the technical score of the last one. English is not part of it. Repeating it on the day you opened the complete explanation doesn't count.

One AI answer alone can therefore never set a level above "Learning". A change of level is saved with its day. History begins with this version.

## Trends

A chart appears only with at least 5 results on 3 different days. "Quiz results went up" is written only when enough results of the same topic show it. A closed gap is a question you got wrong and answered correctly on a later day.

## Gaps and recommendations

| Sign | Suggested step |
| --- | --- |
| It builds on a topic that isn't started or needs practice | Study that topic first |
| Quiz average below 60% from at least 3 questions | Read the lesson again, then a new quiz |
| A question wrong on more than one day | Take a quiz; these questions come first |
| Something wrong in the last explanation | Read this part again, explain again |
| The last explanation covered less than 60% of the key points | Explain it again |
| A planned revision is 7 days late or more, or a topic without a plan wasn't studied for 30 days | Read the revision notes or take a quiz |

Every gap has one button. **Recommended next** shows at most one step of each kind, with the reason.

## Goals

A goal is a daily or weekly target (minutes, topics, explanations, quizzes or revisions), topics to complete, or both. A course and a date are optional.

- Progress is counted from the same records each time you open the page, so it can't differ from Analytics.
- The first, incomplete week counts only if you reached the target.
- Changing the target starts counting again, because old weeks had another target.
- When you often stay below a target, the page suggests a smaller one, close to what you really did on active days. You decide.
- Missed days are never called failures and have no consequences.
- After a new learning plan, chosen topics that still exist stay in the goal. Others are reported and not counted. If the course is deleted, a regular target counts all courses.
- **Finish goal** keeps the result; you can open it again.

## Summary in words

**Write a summary** is the only AI call, and only after a click. It is possible after 5 new checked results. Sent are topic names, levels, counted results and the open gaps with their suggested step, only from courses you agreed to share with this provider. Your answers, your words, your journal and your material are not sent. The summary is saved with its time and number of results until you delete it or write a new one. It can contain mistakes; the page says so.

| Input, characters divided by 4 | Tokens |
| --- | --- |
| 6 topics, 3 gaps | about 600 |
| Largest: 15 topics with long names, 5 gaps | about 1,240 |

The target was at most 1,500. The answer is limited to 1,000 tokens. Measured with a stand-in provider, not billed tokens.

## AI use

**AI use in these dates** adds up what the providers reported: by task, by model, and by day, week or month. Speech is shown in minutes, never as tokens. "Not reported" and "not known" are shown as such.

- **Tokens per study session:** tokens since study time is measured, divided by the study sessions in the same dates.
- **Requests avoided:** study sessions with a lesson saved on an earlier day, and quizzes made only of questions saved on an earlier day. The tokens are the ones reported when the lesson was written; for quizzes only the number is shown, because there is no exact figure.

## Speed

With 500 topics, 5,000 questions and 20,000 answers, Analytics took about 0.23 seconds on the test machine, with 16 database queries; AI use took 0.08 seconds.

## Code

| Part | File |
| --- | --- |
| Levels and trends | `backend/app/learning/mastery.py` |
| Shared evidence and time | `backend/app/services/learning_progress.py` |
| Analytics and summary | `backend/app/services/learning_analytics.py`, `backend/app/learning/progress_prompt.py` |
| Goals | `backend/app/services/learning_goals.py` |
| Pages | `frontend/src/pages/learning/LearningAnalyticsPage.tsx`, `LearningGoalsPage.tsx` |

## Limits

- Study time outside the app isn't known.
- Explanations and own-words answers are scored by AI and can be judged wrongly. The levels need several results for that reason.
- The quiz chart mixes all topics. Choose a course, or point at a value to see its topic.
