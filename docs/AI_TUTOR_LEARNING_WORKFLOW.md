# AI tutor: how guided learning works

Phase 2 of the AI Learning Studio. For everyday use see the [user guide](AI_LEARNING_STUDIO_USER_GUIDE.md).

```mermaid
flowchart LR
  M[Your material] --> P{Learning plan}
  P -- AI orders the outline --> T[Topics]
  P -- follow the outline, free --> T
  M -- Teach me this --> T
  T --> L[Lesson, step by step]
  L --> E[Explain again, Simplify, Examples, Diagram, Code, Deep dive]
  L --> Q[Ask AI about the topic]
  L --> R[Find web resources]
  L --> C[Mark as completed] --> T
```

## Learning plan

| Way | What happens | AI |
| --- | --- | --- |
| **Make a plan with AI** | The tutor gets the headings, their size and first words. It returns topics with objective, difficulty, prerequisites and "done when" | One low-cost call |
| **Use the outline** | Topics in the order of the material; very short neighbours are joined | None |
| **A goal** (no material) | A roadmap from general knowledge, see [LEARNING_PROGRESS_AND_ASSESSMENT.md](LEARNING_PROGRESS_AND_ASSESSMENT.md) | One low-cost call |
| **Teach me this** | One topic for the chosen chapter, file or section and everything below it | None |

- The AI refers to outline pieces by number. Numbers that don't exist are dropped and no piece is used twice, so a plan can't contain invented chapters. Sections it leaves out are listed under the plan.
- Study time is calculated from the length of the text, not by AI. It is a rough estimate.
- You can rename, move and remove topics and change your level.
- **A new plan never resets progress.** A topic with the same sections keeps its status and step. A topic made only of finished sections is finished. A topic that mixes finished and new sections is in progress.

## Lesson

One AI call writes the lesson; the app shows it one step at a time:

1. What it is and why it matters
2. In simple words
3. How it works
4. The picture (only if a diagram helps)
5. A practical example
6. Try it yourself
7. Common mistakes
8. Check yourself (multiple choice, checked in the browser without AI)
9. Remember

- **Long topics have parts.** A part gets at most about 5,000 tokens of source text (`LEARNING_LESSON_TOKEN_BUDGET`). Every passage belongs to exactly one part, so nothing is skipped silently.
- **Sources.** Statements from the material carry a number that opens the passage. Numbers that don't exist are removed. Text without a number is the tutor's own explanation.
- **Diagrams** are boxes and arrows the app draws itself from checked data (at most 10 boxes). There is no diagram package and the AI can't insert drawing code.

## Extra explanations

| Button | Result | Model |
| --- | --- | --- |
| Explain again | A different approach than the lesson | Low-cost |
| Simplify | The simplest words | Low-cost |
| More examples | Everyday, workplace and production | Low-cost |
| Draw it | A diagram with a walk-through | Low-cost |
| Explain the code | Step by step, for source files | Low-cost |
| Deep dive | Internals, trade-offs, failure modes | Analysis model from Settings |

Comparing ideas, a challenge, or help with a pasted error: use **Ask AI**. While a lesson is open, questions like "explain this" stay on that topic.

## Saved, and never rewritten without asking

Lessons and explanations are stored per user with a fingerprint of the source text, the level, the model and the prompt version. Opening them again makes no AI call. If the text changed, the lesson says so; if your level or model changed, it says that too. **Write it again** makes a new version.

Lessons belong to the sections, not to the plan. If a new plan divides the material differently, the old lesson appears again when a topic covers the same sections.

Pressing a button twice, or in two tabs, writes the lesson once.

## Web resources

- Runs only when you press **Find resources**. At most 3 searches per press.
- Sent: the topic's name and objective, the collection title, your level and wish. **No text from your material.**
- Only addresses the search really returned are kept, so the AI can't add a link from memory.
- Your computer then opens each address once. Pages that don't exist are removed. If a site doesn't allow the check, the link is marked **Link not checked**.
- **OpenAI only.** Google's terms for search results in the Gemini API (checked 27 Dec 2026) don't allow an app to save or rearrange them.

## Progress

The part and step of each lesson, the status of each topic and the last topic are saved. The dashboard continues at the last unfinished topic. The check questions inside a lesson aren't saved; graded quizzes, flashcards and the revision schedule are described in [LEARNING_PROGRESS_AND_ASSESSMENT.md](LEARNING_PROGRESS_AND_ASSESSMENT.md).
