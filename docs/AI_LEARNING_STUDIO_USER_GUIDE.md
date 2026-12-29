# AI Learning Studio: user guide

## Add material

1. Open **AI Learning Studio** in the menu and press **New collection**.
2. Drop files (PDF, Word, PowerPoint, Markdown, text; up to 25 MB each), or choose **GitHub repository**, paste a public link, press **Check** and tick the files you want.
3. Read **What is sent** and tick the box if you agree. Tick **Keyword search only** if the full text should not be sent for indexing.
4. Press **Create collection**. Reading takes a few seconds for most files.

You can put several files and repositories in one collection. Use one collection per subject, so answers stay on topic.

## Start from a goal

No book or repository? In **New collection** choose **A goal**, write for example "learn Kubernetes", choose your level and press **Make my roadmap**. Lessons then use the AI's general knowledge and have no sources, so check important facts in the official documentation.

## Learn with a plan

1. Open the collection, choose your level and, if you like, write your goal.
2. Press **Make a plan with AI**, or **Use the outline** for a free plan. For one chapter only, open it in the outline and press **Teach me this**.
3. Open a topic and press **Start the lesson**. Press **Continue** for the next step, or **Show all**.
4. Answer the check questions and press **Mark as completed**. **Next** opens the next topic. **Revise this topic** starts it again.

| You want | Use |
| --- | --- |
| Another explanation | **Explain again**, **Simplify**, **More examples**, **Draw it**, **Deep dive**; for source files **Explain the code** |
| Help with an error, or a comparison | **Ask AI**: paste the error or code, or ask "compare X and Y" |
| Pages on the web | **Find resources** under the lesson (OpenAI only, about 1 to 4 cents). The bookmark saves a page |
| To change the plan | **Edit** in the plan overview, or **New plan**. Your progress is kept |

Lessons are written once and saved, so opening them again is free.

## Practise and revise

Every topic has four tabs: **Lesson**, **Practice**, **Hands-on** and **Notes**.

1. In **Practice**, press **Make practice for this topic**. This writes questions and flashcards once.
2. Press **Start a quiz**. Choose or write your answer and press **Check**. At the end, say how it felt.
3. Press **Review … due** for the flashcards: think first, then **Show the answer**, then **Didn't know**, **Difficult** or **Easy**.
4. Come back when the dashboard says something is due, and press **Revise**.

| You want | Use |
| --- | --- |
| A short summary | **Quick recap** at the bottom of **Practice** |
| Your own flashcards | **Edit cards**, then **Write a card** |
| Practical work | **Hands-on**: get a task, ask for hints, paste your work, press **Review my work** |
| To keep an explanation | **Save to notes** under an answer or extra explanation |
| All notes of a collection | **Notes** at the top right |

Each topic has a level from **Not started** to **Strong understanding**. The highest one needs good results of two kinds and right answers in your own words on two different days. See [LEARNING_ANALYTICS.md](LEARNING_ANALYTICS.md#levels).

## Learn by voice

**Voice Learning** has two ways: **Teach me** reads the lesson to you and asks questions in between; **Let me explain** listens to you and shows what is right, missing or wrong. Start with a lesson: then checking an explanation costs less, and a complete explanation is free. See [VOICE_BASED_LEARNING.md](VOICE_BASED_LEARNING.md).

## Keep a journal

**Journal** collects what you finished, day by day, without AI. Add your own thoughts with **New entry**, or press **Help me reflect** at the end of the day. **Overview** shows study time, streak and what comes next. See [LEARNING_JOURNAL.md](LEARNING_JOURNAL.md).

## See your progress and set goals

**Analytics** shows your study time, how well you know each topic, what changed, and your gaps with one step for each. **Goals** is optional: a daily or weekly target, or topics to finish by a date. Neither uses AI; only **Write a summary** does, after your click. See [LEARNING_ANALYTICS.md](LEARNING_ANALYTICS.md).

## Read and ask

- **Left:** the plan or the outline. Type in the box to find a chapter or file.
- **Middle:** the lesson or section, with **Previous** and **Next**.
- **Right:** **Ask AI**. On a phone these three are tabs.

Press Enter to send, Shift+Enter for a new line. The small numbers in an answer open the passage it came from. "Not from your material" marks general knowledge.

| Option | Use it when |
| --- | --- |
| **Explain briefly** | You want the open section in simple words, without a whole lesson |
| **Only the open section / topic** | The answer should ignore the rest |
| **Deep dive** | You want a longer, more technical answer. It uses the model from Settings and costs more |
| **New conversation** | You change the subject. It starts empty and is cheaper. Your place is kept |

Your place and conversation are saved. **Continue** on the dashboard brings you back.

## Material and privacy

Add files, get the latest version of a repository, read a file again, change the search mode, withdraw your agreement, or delete everything.

## If something goes wrong

| You see | What to do |
| --- | --- |
| **No readable text** | The PDF is probably scanned. Run it through a text recognition (OCR) tool, then upload the result |
| **Ready, keyword search** | The search index couldn't be finished, often because of a missing key or quota. Fix that, then press **Try again** |
| **This doesn't look like a real … file** | The file is damaged or was renamed. Export it again |
| **GitHub's hourly limit is used up** | Wait for the time shown |
| **The outline looks wrong** | The PDF has no bookmarks. Use the search box, or a version with bookmarks |
| **Material updated** or "Your material changed" | The source changed after the lesson was written. Keep it, or press **Write it again** |
| **Link not checked** | The site didn't answer the check. Try the link yourself |
| **Not checked** | Your answer is still there. Press **Check** again |
| Older questions aren't used any more | Your material changed. Press **More questions** |
| **You are offline** | What you typed stays. Send it again when the notice disappears; a question that was already answered isn't charged twice |
| **No answer** | Your question is back in the box. Check Settings if it mentions the key |

## First check with your own key

The automatic tests use stand-ins for OpenAI, Gemini and GitHub, so please try this once:

1. Upload a short PDF you know well. It should become **Ready** (not "Ready, keyword search").
2. Ask something the document answers. Open source 1 and check that it fits.
3. Ask something the document doesn't cover. It should say so.
4. Add a small public repository.
5. Press **Make a plan with AI**, start one lesson and open source 1.
6. Press **Find resources** once and open two links.
7. In **Practice**, make practice and do one quiz. Is the check of your own-words answer fair?
8. In **Hands-on**, get a short exercise, hand something in with a mistake and see if the mentor finds it.
9. Compare the tokens shown with your provider's usage page.
