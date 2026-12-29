# Learning journal and activity

Status: Phase 1 of "Learning Journal & Analytics + Two-Way Voice Learning" (see [IMPLEMENTATION_PROGRESS.md](IMPLEMENTATION_PROGRESS.md)).

## Where to find it

AI Learning Studio has three areas: **Overview** (continue, revision, study time, streak, latest entries), **My Learning** (your collections, same address as before) and **Journal**.

## Entries that are added for you

| You finish | Entry | At most |
| --- | --- | --- |
| A topic (**Mark as completed**) | Goal, key concepts, takeaways of the lesson, questions you got right and wrong, your wrong answers next to the right ones, next topic and revision date. The last topic of a chapter also says that the chapter is finished | One per topic and day |
| A quiz | Score, right and wrong questions, next revision | One per topic and day, showing the last quiz |
| A revision without a quiz | That you read the notes, next revision | One per topic and day |
| A hands-on task (**Done**) | What the last review confirmed, what was missing, what to improve | One per task |

- Opening a page, asking a question or reading a section adds nothing.
- The entries are put together by code from saved results. **They use no AI call and no tokens.**
- Doing the same thing again updates the entry. Once you edited an entry, it is never overwritten. An entry you deleted can come back if you complete the topic again on the same day.
- "Mistakes" are your own wrong answers. The app doesn't guess misunderstandings.
- The rating from 1 to 5 is always yours; the app never fills it in.
- Switch it off with **Add entries automatically** at the end of the Journal page. The numbers on the Overview still count.
- Nothing from before the journal existed is filled in later.

## Your own entries

**New entry** saves while you type, first as a draft. **Save entry** makes it part of the journal, **Finish later** keeps the draft. If a save fails, the text stays on the page and is sent again. Drafts don't count in the totals.

Search looks in the title, course, topic and all texts. Filters: type, course, topic, your understanding, dates.

When you delete a collection, its entries stay, with the name of the course and topic. Delete entries one by one in the journal.

## Explanations

A checked explanation is not added by itself. **Save to Learning Journal** below the result opens a draft with what you explained and what is still open; change it and press **Save entry**. An explanation that wasn't checked can't be saved.

## Help me reflect

The page shows today's results and four questions made from them by code: explain the topic you studied, what you now understand about a question you got wrong, where you could use it, and what comes next. One answer is enough.

- **Write my entry**: one request to your everyday model (`gpt-6-luna` with OpenAI). It sends your answers and the short list of today's results; never lesson text or documents. Results of a collection you didn't agree to share are left out. Passwords and keys are masked where recognised. The model may only correct and sort what you wrote.
- **Save my answers as they are**: no AI.
- Sending the same answers again on the same day returns the saved entry and isn't paid for twice.

## How numbers are counted

| Number | Source |
| --- | --- |
| Study time | **Measured** in the browser while a lesson, section, practice, task, notes or revision is open, the window has the focus and you used it in the last 3 minutes. Sent once a minute. Not measured before this version, and never estimated |
| Active day | At least one minute of study time, or a question to the tutor, a quiz answer, a new lesson, or something finished. Earlier days come from saved timestamps |
| Streak | Active days in a row up to today, or up to yesterday if today is still empty |
| Topics completed | Topics that are completed now, plus those counted before their collection was deleted |
| Quizzes, hands-on tasks | Quiz rounds with at least one answer; tasks marked as done |
| Topics to revise | Topics whose revision date has come |
| Your understanding | Average of your own ratings, with the number of rated entries |

Days follow the time zone of your browser.

Limits: reading without touching mouse or keyboard counts for 3 minutes. If the connection drops at the wrong moment, up to 2 minutes can be missing or, rarely, counted twice.
