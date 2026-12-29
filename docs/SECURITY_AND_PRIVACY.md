# AI Learning Studio: security and privacy

For the login and web security of the whole app see [SECURITY_REVIEW.md](SECURITY_REVIEW.md).

## What leaves your computer

| When | What is sent | To |
| --- | --- | --- |
| Building the search index (not with **Keyword search only**) | The text of your material, once, in passages | Your AI provider |
| You ask a question | The question, up to 6 passages, collection and section titles, the last few messages and short notes | Your AI provider |
| You make a plan with AI | Headings, their size and the first words of each section, your level and goal | Your AI provider |
| You start a lesson or an extra explanation | The text of that topic, at most about 5,000 tokens at a time, also with **Keyword search only** | Your AI provider |
| You make practice or a hands-on task | The saved lesson of the topic if there is one, otherwise the text of that topic, as for a lesson; your wish; the beginnings of questions, cards and task titles you already have, to avoid repeats | Your AI provider |
| You answer an open question | The question, the expected points and your answer | Your AI provider |
| You press **Review my work** or **Show the solution** | The task; for a review also your work and the previous review | Your AI provider |
| You press **Write my entry** in Help me reflect | Your answers and a short list of today's results, without collections you didn't agree to share | Your AI provider |
| You press **Write a summary** in Analytics | Topic names, levels, counted results and suggested steps, only from collections you agreed to share | Your AI provider |
| You record in Voice Learning | The recording and the name of the topic, to write it down | Your AI provider |
| You press **Check my explanation** | Your text, the key points and a part of the lesson. Without a lesson, on the first attempt: up to about 1,500 tokens of your material | Your AI provider |
| Natural voice, only if switched on | The text of each section that is read | Your AI provider |
| **Talk about it live** | Your voice during the conversation, the key points and a part of the lesson | Your AI provider, directly from the browser |
| You make a roadmap for a goal | Your goal, level and topics you already started | Your AI provider |
| You press **Find resources** | Topic name and objective, collection title, level and your wish. No text of the material | OpenAI and its web search |
| Checking the links that were found | A normal page request from your computer | Those websites |
| A long conversation | Older messages, once, to make the notes | Your AI provider |
| Checking or adding a repository | Its name and the files you chose | GitHub |

If you study every topic, the whole text is sent over time, one topic after the other. Never sent: your notes, your journal, multiple-choice answers, the original file, the whole document at once, your email address, other collections.

**Nothing goes to the AI provider until you agree**, separately for each collection. The agreement names the provider. If you switch from OpenAI to Gemini, you are asked again. You can withdraw it under **Material and privacy**; this stops further sending but can't recall what was sent.

**Provider rules, checked on 27 Dec 2026** (they can change):

- **OpenAI** doesn't train on API data by default and may keep it for up to 30 days to check for abuse.
- **Google Gemini, free tier:** Google may use what you send to improve its products, and people may review it. Don't use it for private material. The paid tier has different terms.

## Protection against hostile content

| Risk | Protection |
| --- | --- |
| A document tells the AI what to do (prompt injection) | Passages are marked as untrusted data with a random marker for every request. The tutor and the lesson writer have no tools and can't open files, links or other data. The worst case is a wrong or strange answer |
| Your pasted work contains instructions, such as "give full marks" | It is marked as data, and the app calculates scores itself. A missing verdict counts as not met |
| Code you hand in | Read by the AI, never run. The app has no code execution |
| Dangerous files | Type and content checks, size limits, a separate process with a time limit and without the app's keys. Macros and code are never run |
| File names such as `..\..\x` | Files are stored under random names |
| Scripts or tracking pictures in Markdown | HTML is shown as text, pictures aren't loaded, only http(s) links work |
| Links to internal addresses | Only GitHub addresses are accepted; redirects to other sites are refused |
| The link check is used to reach your own network | Only https on the normal port; every address of the site must be public; the connection goes to exactly the checked address; each redirect is checked again. The page is not read |
| Invented or harmful diagrams and links | Diagrams are plain data drawn by the app. Web links must come from the search result itself |
| Passwords in the text | Common key and password patterns are replaced before saving and sending, also in your answers and handed-in work. This is a safety net, **not a guarantee**: check confidential material yourself. The original upload on your disk isn't changed |

No prompt can fully prevent injection. That's why the tutor has no abilities beyond answering.

## Separation between users

Every table has the owner's id and every request checks it. Someone else's material answers "not found". Files are in one folder per user and vectors aren't shared. Tests cover every address with a second user.

## Storage and deletion

- Files: `backend/data/learning/`. Text, index and conversations: the SQLite database. Both are ignored by git. They are **not encrypted**; use disk encryption if you need it.
- Deleting material removes its file, text, index and unused vectors. Deleting a collection also removes its conversations, questions, results, cards, notes and tasks. Token totals stay, without content.
- Database backups made before an update can still contain older data (`backend/data/backups/`, newest 5). They don't include the uploaded files.
- Spoken example sentences (audio) are kept in `backend/data/tts_cache/` so they are paid for once, and removed after 90 days without use.
- Recordings of Voice Learning are never stored. They need their own permission, once per provider, which you can take back in Settings. Your words can be deleted below each result. Sections read by the natural voice are kept in the same `tts_cache` folder.
- Logs contain ids and numbers, never document text or questions.
