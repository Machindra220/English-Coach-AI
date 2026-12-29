# AI Learning Studio: architecture

Learn from your own documents and public GitHub repositories: an outline to read through, and a tutor that answers from the material with links to the source. It is part of English Coach AI and reuses its login, database, encrypted API keys and AI provider layer. No new server, database or paid service is needed.

**Status:** Phase 1 (foundation), Phase 2 (guided lessons, see [AI_TUTOR_LEARNING_WORKFLOW.md](AI_TUTOR_LEARNING_WORKFLOW.md)) and Phase 3 (practice, revision, notes, hands-on tasks and goal roadmaps, see [LEARNING_PROGRESS_AND_ASSESSMENT.md](LEARNING_PROGRESS_AND_ASSESSMENT.md)) are built. Phase 4 follows after approval.

```mermaid
flowchart LR
  subgraph Browser
    UI[Dashboard, plan, lessons, practice,<br/>revision, notes, Ask AI]
  end
  subgraph Backend [FastAPI, on your computer]
    API[/api/learning routes/]
    SVC[LearningService]
    TUTOR[LearningTutor]
    COURSE[LearningCourse, LearningLessons]
    PRAC[LearningPractice, LearningWorkbench]
    RUN[LearningRunner<br/>one job at a time]
    EXT[Separate process<br/>reads one file, time limit]
  end
  DB[(SQLite<br/>text, FTS5 index, vectors)]
  FILES[(backend/data/learning)]
  AI[OpenAI or Gemini<br/>your key]
  GH[GitHub public API]

  UI --> API --> SVC --> DB
  API --> TUTOR --> DB
  TUTOR -- question + a few passages --> AI
  API --> COURSE --> DB
  COURSE -- outline, or the text of one topic --> AI
  API --> PRAC --> DB
  PRAC -- one topic, or one answer to check --> AI
  SVC --> FILES
  SVC -- queue --> RUN --> EXT --> FILES
  RUN --> DB
  RUN -- chosen files --> GH
  RUN -- passages, once --> AI
```

## Where things are

| Part | Location |
| --- | --- |
| Routes | `backend/app/api/routes/learning.py` |
| Collections, uploads, repositories, outline, sessions | `backend/app/services/learning_service.py` |
| Reading and indexing | `backend/app/services/learning_ingest.py` |
| Questions and conversation memory | `backend/app/services/learning_tutor.py` |
| Plans, topics, progress | `backend/app/services/learning_course.py`, `backend/app/learning/planning.py` |
| Lessons, explanations, web resources | `backend/app/services/learning_lessons.py`, `backend/app/learning/links.py` |
| Quizzes, understanding, flashcards, revision | `backend/app/services/learning_practice.py`, `backend/app/learning/schedule.py` |
| Notes, hands-on tasks and reviews | `backend/app/services/learning_workbench.py` |
| Consent, model choice and usage for every AI call | `backend/app/services/learning_ai.py` |
| Token and cost records | `backend/app/services/learning_usage.py` |
| Extractors, splitting, GitHub client, search, prompts, background worker | `backend/app/learning/` |
| Tables | `backend/app/models/learning.py`, migrations `0009_learning_studio`, `0010_learning_course` and `0011_learning_practice` |
| Screens | `frontend/src/pages/learning/`, `frontend/src/components/learning/` |

## Design choices

- **Its own background worker.** Reading a large book doesn't delay a coaching report. The state is in the database, so unfinished work starts again after a restart. The app must keep running as **one** uvicorn worker, as before.
- **Repeated requests are safe.** A question carries an id. If the reply is lost, the same id returns the saved answer. Paid work for one item runs once at a time (`core/single_flight.py`).
- **Few, fitting passages.** Search results far weaker than the best one are left out, so a question often sends 1 or 2 passages instead of 6.
- **SQLite for search too.** Keyword search uses SQLite's built-in FTS5. Vectors are stored as bytes and compared with numpy. In a test with 10,000 passages, a keyword search took about 1.4 ms and a vector comparison about 33 ms, so a separate vector database would add work without a benefit at this size.
- **Files are read in a separate process** with a time limit and without the app's settings or keys, so a damaged file can't stop the app.
- **Sections keep their identity.** A section is recognised by its heading path inside its file. When a file is read again or a repository is updated, unchanged sections keep their id, so your reading position stays.
- **Provider layer.** `TextAIProvider` has two new methods: `embed`, and `search_web` (OpenAI only). OpenAI uses `text-embedding-3-small`, Gemini uses `gemini-embedding-001`, both with 512 numbers per passage.

## Models used

| Task | Model |
| --- | --- |
| Ordinary answers, conversation notes, plans, lessons, web resources, practice, checking answers, hands-on tasks | The provider's low-cost model (OpenAI: `gpt-6-luna`) |
| Deep dive, thorough review of your work | The analysis model chosen in Settings |
| Search index | The embedding model above |

## Limits

Set in `backend/.env` (see `.env.example`): 25 MB per file, 500 MB per user, 1,500 pages per PDF, 300 files per repository, 200 KB per repository file, 15 AI requests per minute, 5,000 tokens of source text per lesson part.

## Known limitations

- Scanned PDFs need text recognition (OCR) before uploading. Pictures and diagrams aren't read.
- Public GitHub repositories only.
- PDFs without bookmarks get an outline guessed from the text.
- On Windows the reading process has a time limit but no memory limit.
- Web resources need OpenAI.
- If a heading disappears from an updated source, a lesson that included it is no longer shown.
- AI checks open answers and work by reading. It can be wrong, and code isn't run.
- Goal roadmaps have no sources to check.
- One item is processed at a time.
