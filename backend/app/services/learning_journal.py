"""The learning journal, reflection, study time and activity numbers.

Automatic entries and every number are made by plain code from saved results. The AI is used in one place only: when the
learner asks it to turn their reflection into an entry.
"""

import hashlib
import json
import logging
from collections import defaultdict
from datetime import date, timedelta

from sqlalchemy import ColumnElement, func, or_, select
from sqlalchemy.dialects.sqlite import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.errors import ConflictError, NotFoundError
from app.core.local_time import today
from app.core.single_flight import one_at_a_time
from app.learning.journal_text import REFLECTION_LISTS, REFLECTION_SCHEMA, REFLECTION_SYSTEM, bullets, lines
from app.learning.schedule import GOOD, WEAK
from app.learning.text_utils import mask_secrets
from app.models import (
    LearningActivity,
    LearningAttempt,
    LearningCollection,
    LearningFlashcard,
    LearningJournalEntry,
    LearningLesson,
    LearningQuestion,
    LearningTask,
    LearningTeachback,
    LearningTopic,
)
from app.repositories.users import UserRepository
from app.schemas.journal import (
    TEXT_FIELDS,
    ActivityOut,
    ActivityWeekOut,
    EntryIn,
    EntryListOut,
    EntryOut,
    EntryUpdate,
    JournalSummaryOut,
    NamedOut,
    ReflectionIn,
    ReflectionOut,
    ReflectionQuestionOut,
    StudyTimeIn,
)
from app.services.analytics_service import _streak
from app.services.learning_ai import LearningAI
from app.services.learning_course import load_scope, load_topic
from app.services.learning_progress import ACTIVE_SECONDS, collection_titles, day_of, load_days, minutes, record_level

log = logging.getLogger("app.learning.journal")

MAX_ENTRIES = 5000
WEEKS = 8


class Milestones:
    """Called when something is finished: counts it once and writes a journal entry from what is already saved."""

    def __init__(self, db: AsyncSession, settings: Settings, offset: int):
        self.db = db
        self.settings = settings
        self.offset = offset
        self.day = today(offset)

    async def level(self, user_id: int, topic_id: int) -> None:
        """Called after anything that can change how well a topic is understood."""
        await self._safely(self._level(user_id, topic_id))

    async def _level(self, user_id: int, topic_id: int) -> None:
        await record_level(self.db, await load_topic(self.db, user_id, topic_id), self.offset, self.day)

    async def topic(self, user_id: int, topic_id: int, *, finished: bool) -> None:
        await self._safely(self._topic(user_id, topic_id, finished))

    async def revision(self, user_id: int, topic_id: int, quiz_round: str | None) -> None:
        await self._safely(self._revision(user_id, topic_id, quiz_round))

    async def task(self, user_id: int, task_id: int) -> None:
        await self._safely(self._task(user_id, task_id))

    async def teachback(self, user_id: int, row: LearningTeachback) -> None:
        """Counts a scored explanation. Its journal entry is only written when the learner asks for it."""
        if row.number is not None:
            await self._safely(self._count(user_id, "teachback", f"teachback:{row.id}", row.topic_title, row.collection_id, row.topic_id))

    async def _safely(self, work) -> None:
        """The records must never break the step the learner just finished."""
        try:
            async with self.db.begin_nested():
                await work
            await self.db.commit()
        except Exception:
            log.exception("learning record not written")

    async def _count(self, user_id: int, kind: str, key: str, label: str, collection_id: int, topic_id: int | None) -> None:
        row = dict(user_id=user_id, kind=kind, day=self.day, seconds=0, collection_id=collection_id, topic_id=topic_id, label=label[:300], event_key=key)
        await self.db.execute(insert(LearningActivity).values(**row).on_conflict_do_nothing(index_elements=["user_id", "event_key"]))

    async def _write(self, user_id: int, kind: str, key: str, title: str, collection_id: int, topic_id: int | None, topic: str, *, only_update=False, **text: str) -> None:
        settings = await UserRepository(self.db).get_settings(user_id)
        if settings is None or not settings.auto_journal:
            return
        e = LearningJournalEntry
        row = (await self.db.execute(select(e).where(e.user_id == user_id, e.event_key == key))).scalar_one_or_none()
        if row is None:
            if only_update or await _entry_count(self.db, user_id) >= MAX_ENTRIES:
                return
            course = (await self.db.execute(select(LearningCollection.title).where(LearningCollection.id == collection_id))).scalar_one()
            row = e(user_id=user_id, day=self.day, kind=kind, origin="auto", event_key=key, collection_id=collection_id, topic_id=topic_id, course=course, topic=topic)
            self.db.add(row)
        elif row.edited:
            return  # the learner's version stays
        row.title = title[:200]
        for name in TEXT_FIELDS:
            setattr(row, name, text.get(name, ""))

    async def _answers(self, user_id: int, collection_id: int, scope_key: str, *where) -> list[tuple[LearningQuestion, LearningAttempt]]:
        """The last answer to each question."""
        a, q = LearningAttempt, LearningQuestion
        rows = await self.db.execute(
            select(q, a).join(a, a.question_id == q.id).where(a.user_id == user_id, q.collection_id == collection_id, q.scope_key == scope_key, *where).order_by(a.id)
        )
        return list({x.id: (x, y) for x, y in rows.all()}.values())

    async def _next_topic(self, t: LearningTopic) -> str | None:
        q = select(LearningTopic.title).where(
            LearningTopic.collection_id == t.collection_id, LearningTopic.status != "completed", LearningTopic.position > t.position
        )
        title = (await self.db.execute(q.order_by(LearningTopic.position, LearningTopic.id).limit(1))).scalar_one_or_none()
        return f"- Next topic: {title}" if title else None

    async def _topic(self, user_id: int, topic_id: int, finished: bool) -> None:
        scope = await load_scope(self.db, self.settings, user_id, topic_id)
        t = scope.topic
        key = f"topic:{t.id}:{self.day}"
        if finished:
            await self._count(user_id, "topic", key, t.title, t.collection_id, t.id)
        x = LearningLesson
        lessons = [
            json.loads(c)
            for c in (
                await self.db.execute(
                    select(x.content_json).where(x.user_id == user_id, x.collection_id == t.collection_id, x.scope_key == scope.key, x.variant == "lesson").order_by(x.part)
                )
            ).scalars()
        ]
        f = LearningFlashcard
        terms = (
            await self.db.execute(
                select(f.front).where(f.user_id == user_id, f.collection_id == t.collection_id, f.scope_key == scope.key, f.kind.in_(("term", "component", "command"))).order_by(f.id).limit(12)
            )
        ).scalars()
        answers = await self._answers(user_id, t.collection_id, scope.key)
        left = 0
        if t.module:
            left = (
                await self.db.execute(
                    select(func.count()).select_from(LearningTopic).where(
                        LearningTopic.collection_id == t.collection_id, LearningTopic.module == t.module, LearningTopic.status != "completed"
                    )
                )
            ).scalar_one()
        await self._write(
            user_id, "topic", key, f"Completed: {t.title}", t.collection_id, t.id, t.title, only_update=not finished,
            covered=lines(f"Goal: {t.objective}" if t.objective else None, f"This finishes the chapter “{t.module}”." if t.module and not left else None),
            concepts=bullets([*scope.points, *terms]),
            takeaways=bullets([p for d in lessons for p in d["takeaways"]]),
            understood=_right(answers),
            difficult=lines("I found this topic difficult." if t.felt == "hard" else None, _wrong_questions(answers)),
            mistakes=_mistakes(answers),
            next_steps=lines(await self._next_topic(t), f"- First revision on {_when(t.review_due_at, self.day)}" if t.review_due_at else None),
        )

    async def _revision(self, user_id: int, topic_id: int, quiz_round: str | None) -> None:
        scope = await load_scope(self.db, self.settings, user_id, topic_id)
        t = scope.topic
        again = f"- Next revision on {_when(t.review_due_at, self.day)}" if t.review_due_at else None
        if quiz_round is None:
            key = f"revision:{t.id}:{self.day}"
            await self._count(user_id, "revision", key, t.title, t.collection_id, t.id)
            await self._write(
                user_id, "revision", key, f"Revised: {t.title}", t.collection_id, t.id, t.title, covered="I read the revision notes of this topic.", next_steps=lines(again)
            )
            return
        await self._count(user_id, "quiz", f"quiz:{quiz_round}", t.title, t.collection_id, t.id)
        answers = await self._answers(user_id, t.collection_id, scope.key, LearningAttempt.round == quiz_round)
        if not answers:
            return
        average = round(sum(a.score for _, a in answers) / len(answers))
        # Several quizzes about one topic on one day share an entry, which shows the last one.
        await self._write(
            user_id, "quiz", f"quiz:{t.id}:{self.day}", f"Quiz: {t.title} ({average}%)", t.collection_id, t.id, t.title,
            covered=f"{len(answers)} {'question' if len(answers) == 1 else 'questions'}, average {average}%.",
            understood=_right(answers), difficult=_wrong_questions(answers), mistakes=_mistakes(answers),
            next_steps=lines("- Go through the lesson again" if average < WEAK else None, again),
        )

    async def _task(self, user_id: int, task_id: int) -> None:
        x = LearningTask
        row = (await self.db.execute(select(x).where(x.id == task_id, x.user_id == user_id))).scalar_one()
        key = f"task:{row.id}"
        await self._count(user_id, "task", key, row.title, row.collection_id, row.topic_id)
        content = json.loads(row.content_json)
        review = (json.loads(row.reviews_json) or [None])[0]
        checked = review["criteria"] if review else []
        await self._write(
            user_id, "task", key, f"Hands-on: {row.title}", row.collection_id, row.topic_id, row.topic_title,
            covered=lines(content["description"], None if review else "Marked as done without a review."),
            understood=bullets([c["text"] for c in checked if c["result"] == "yes"]),
            difficult=bullets([c["text"] for c in checked if c["result"] != "yes"]),
            mistakes=bullets([lines(i["issue"]) + (f" ({i['why']})" if i["why"] else "") for i in review["improve"]]) if review else "",
            next_steps=bullets([review["next"]]) if review else "",
        )


def _when(moment, day: date) -> str:
    # Due times are a few hours early on purpose (see schedule.due_after), so the day is rounded up.
    due = (moment.replace(tzinfo=None) + timedelta(hours=8)).date()
    return max(due, day).strftime("%d %b %Y")


def _right(answers) -> str:
    return bullets([q.question for q, a in answers if a.score >= GOOD])


def _wrong_questions(answers) -> str:
    return bullets([q.question for q, a in answers if a.score < WEAK])


def _mistakes(answers) -> str:
    """What the learner answered, next to the right answer."""
    out = []
    for q, a in answers:
        if a.score >= WEAK or a.answer is None:
            continue
        content = json.loads(q.content_json)
        options = content.get("options")
        mine = options[int(a.answer)] if options else a.answer
        correct = options[content["answer"]] if options else content["model_answer"]
        out.append(f"{q.question} I answered: {mine[:200].rstrip(" .")}. Better: {correct[:300]}")
    return bullets(out, 8)


async def _entry_count(db: AsyncSession, user_id: int) -> int:
    return (await db.execute(select(func.count()).select_from(LearningJournalEntry).where(LearningJournalEntry.user_id == user_id))).scalar_one()


class LearningJournal:
    def __init__(self, db: AsyncSession, settings: Settings, ai: LearningAI, offset: int):
        self.db = db
        self.settings = settings
        self.ai = ai
        self.offset = offset
        self.today = today(offset)

    # ---- entries ---------------------------------------------------------
    async def _entry(self, user_id: int, entry_id: int) -> LearningJournalEntry:
        e = LearningJournalEntry
        row = (await self.db.execute(select(e).where(e.id == entry_id, e.user_id == user_id))).scalar_one_or_none()
        if row is None:
            raise NotFoundError("Journal entry not found.")
        return row

    async def entries(
        self, user_id: int, *, q: str | None, start: date | None, end: date | None, collection_id: int | None, topic_id: int | None, kind: str | None,
        understanding: int | None, drafts: bool | None, limit: int, offset: int,
    ) -> EntryListOut:
        e = LearningJournalEntry
        where: list[ColumnElement[bool]] = [e.user_id == user_id]
        for word in (q or "").split()[:8]:
            where.append(or_(*(getattr(e, name).icontains(word, autoescape=True) for name in ("title", "course", "topic", *TEXT_FIELDS))))
        if start:
            where.append(e.day >= start)
        if end:
            where.append(e.day <= end)
        for column, value in ((e.collection_id, collection_id), (e.topic_id, topic_id), (e.kind, kind), (e.understanding, understanding), (e.draft, drafts)):
            if value is not None:
                where.append(column == value)
        total = (await self.db.execute(select(func.count()).select_from(e).where(*where))).scalar_one()
        rows = (await self.db.execute(select(e).where(*where).order_by(e.day.desc(), e.id.desc()).limit(limit).offset(offset))).scalars()
        return EntryListOut(items=[EntryOut.model_validate(r) for r in rows], total=total)

    async def entry(self, user_id: int, entry_id: int) -> EntryOut:
        return EntryOut.model_validate(await self._entry(user_id, entry_id))

    async def _apply(self, row: LearningJournalEntry, data: EntryUpdate) -> None:
        sent = data.model_dump(exclude_unset=True, exclude={"client_id"})
        for name in ("title", "day", "draft", *TEXT_FIELDS):
            if sent.get(name) is not None:
                setattr(row, name, sent[name])
        if "understanding" in sent:
            row.understanding = sent["understanding"]
        if "collection_id" in sent and sent["collection_id"] != row.collection_id:
            row.collection_id, row.topic_id, row.course, row.topic = None, None, "", ""
            if sent["collection_id"] is not None:
                titles = await collection_titles(self.db, row.user_id)
                if sent["collection_id"] not in titles:
                    raise NotFoundError("Collection not found.")
                row.collection_id, row.course = sent["collection_id"], titles[sent["collection_id"]]
        if "topic_id" in sent and sent["topic_id"] != row.topic_id:
            row.topic_id, row.topic = None, ""
            if sent["topic_id"] is not None:
                t = await load_topic(self.db, row.user_id, sent["topic_id"])
                if row.collection_id not in (None, t.collection_id):
                    raise NotFoundError("Topic not found.")
                if row.collection_id is None:
                    row.collection_id, row.course = t.collection_id, (await collection_titles(self.db, row.user_id))[t.collection_id]
                row.topic_id, row.topic = t.id, t.title
        if not row.draft and not row.title:
            raise ConflictError("Give the entry a title.", code="title_missing")

    async def create(self, user_id: int, data: EntryIn) -> EntryOut:
        key = f"note:{data.client_id}"
        async with one_at_a_time("journal", user_id, key):
            e = LearningJournalEntry
            row = (await self.db.execute(select(e).where(e.user_id == user_id, e.event_key == key))).scalar_one_or_none()
            if row is None:
                if await _entry_count(self.db, user_id) >= MAX_ENTRIES:
                    raise ConflictError("Your journal is full. Delete some old entries first.", code="journal_full")
                row = e(user_id=user_id, kind="note", origin="manual", day=self.today, draft=False, title="", course="", topic="", event_key=key, **dict.fromkeys(TEXT_FIELDS, ""))
            await self._apply(row, data)
            self.db.add(row)
            await self.db.commit()
            await self.db.refresh(row)
            return EntryOut.model_validate(row)

    async def update(self, user_id: int, entry_id: int, data: EntryUpdate) -> EntryOut:
        row = await self._entry(user_id, entry_id)
        await self._apply(row, data)
        # A self-rating alone doesn't stop an automatic entry from being kept up to date.
        row.edited = row.edited or bool(data.model_fields_set - {"understanding"})
        await self.db.commit()
        await self.db.refresh(row)
        return EntryOut.model_validate(row)

    async def delete(self, user_id: int, entry_id: int) -> None:
        await self.db.delete(await self._entry(user_id, entry_id))
        await self.db.commit()

    async def summary(self, user_id: int) -> JournalSummaryOut:
        e = LearningJournalEntry
        mine = e.user_id == user_id
        kept, days, topics, average, rated = (
            await self.db.execute(
                select(func.count(), func.count(e.day.distinct()), func.count(e.topic_id.distinct()), func.avg(e.understanding), func.count(e.understanding)).where(mine, e.draft.is_(False))
            )
        ).one()
        drafts = (await self.db.execute(select(func.count()).select_from(e).where(mine, e.draft.is_(True)))).scalar_one()
        used = (
            await self.db.execute(select(e.collection_id, e.course, e.topic_id, e.topic).where(mine).group_by(e.collection_id, e.topic_id).order_by(e.course, e.topic))
        ).all()
        return JournalSummaryOut(
            entries=kept, drafts=drafts, journal_days=days, topics_covered=topics, average_understanding=round(average, 1) if average is not None else None, rated_entries=rated,
            collections=[NamedOut(id=i, title=t) for i, t in {c: title for c, title, *_ in used if c is not None}.items()],
            topics=[NamedOut(id=i, title=t) for i, t in {t: title for *_, t, title in used if t is not None}.items()],
        )

    # ---- reflection ------------------------------------------------------
    async def _results_today(self, user_id: int, consent_for: str | None = None) -> tuple[list[str], str | None, str | None, set[int]]:
        """(facts, a topic, a question answered wrongly, collections) of today. consent_for: only material that provider may see."""
        x, c = LearningActivity, LearningCollection
        allowed = set((await self.db.execute(select(c.id).where(c.user_id == user_id, *([c.consent_provider == consent_for] if consent_for else [])))).scalars())
        rows = [r for r in (await self.db.execute(select(x).where(x.user_id == user_id, x.day == self.today).order_by(x.id))).scalars() if r.collection_id in allowed]
        a, q = LearningAttempt, LearningQuestion
        answers = [
            (question, attempt)
            for question, attempt in (
                await self.db.execute(
                    select(q, a).join(a, a.question_id == q.id).where(a.user_id == user_id, day_of(a.created_at, self.offset) == str(self.today)).order_by(a.id)
                )
            ).all()
            if question.collection_id in allowed
        ]
        names = {
            "topic": "Completed the topic", "task": "Finished the hands-on task", "revision": "Read the revision notes of", "teachback": "Explained aloud what I know about",
        }
        facts = [f"{names[r.kind]} “{r.label}”" for r in rows if r.kind in names]
        done = {r.topic_id for r in rows if r.kind == "topic"}
        studied = [r for r in rows if r.kind == "study" and r.topic_id is not None and r.topic_id not in done and r.seconds >= ACTIVE_SECONDS]
        facts += [f"Studied “{r.label}”" for r in studied]
        by_topic: dict[str, list[int]] = defaultdict(list)
        for question, attempt in answers:
            by_topic[question.topic_title].append(attempt.score)
        facts += [f"Answered {len(s)} {'question' if len(s) == 1 else 'questions'} about “{t}”, average {round(sum(s) / len(s))}%" for t, s in by_topic.items()]
        topic = next((r.label for r in reversed(rows) if r.kind in ("topic", "revision")), None) or next((r.label for r in reversed(studied)), None) or next(iter(by_topic), None)
        last = {question.id: (question, attempt) for question, attempt in answers}
        wrong = next((question.question for question, attempt in reversed(last.values()) if attempt.score < WEAK), None)
        return facts, topic, wrong, {r.collection_id for r in rows} | {question.collection_id for question, _ in answers}

    async def reflection(self, user_id: int) -> ReflectionOut:
        facts, topic, wrong, _ = await self._results_today(user_id)
        access = await self.ai.access_without_material(user_id)
        status = await self.ai.providers.status(user_id, access.info.id)
        ready = status.status == "valid"
        return ReflectionOut(
            day=self.today, facts=facts, ai_available=ready, ai_message=None if ready else f"Add a working {access.info.name} API key in Settings to let the AI write the entry.",
            questions=[ReflectionQuestionOut(key=k, question=text) for k, text in _questions(topic, wrong).items()],
        )

    async def reflect(self, user_id: int, data: ReflectionIn) -> EntryOut:
        """One entry from the learner's answers: written by the AI in one call, or saved as they are."""
        answers = {a.key: mask_secrets(a.text.strip())[0] for a in data.answers if a.text.strip()}
        if not answers.keys() & _questions(None, None).keys():
            raise ConflictError("Answer at least one question first.", code="no_answers")
        digest = hashlib.sha256(json.dumps([answers, data.use_ai]).encode()).hexdigest()[:24]
        key = f"reflection:{self.today}:{digest}"
        async with one_at_a_time("reflection", user_id, key):
            e = LearningJournalEntry
            await self.db.commit()  # see what a request before this one saved
            row = (await self.db.execute(select(e).where(e.user_id == user_id, e.event_key == key))).scalar_one_or_none()
            if row is not None:  # sent again: don't pay twice
                return EntryOut.model_validate(row)
            if await _entry_count(self.db, user_id) >= MAX_ENTRIES:
                raise ConflictError("Your journal is full. Delete some old entries first.", code="journal_full")
            facts, topic, wrong, used = await self._results_today(user_id)
            text = {
                "title": f"Reflection: {topic}" if topic else "Reflection on my learning", "covered": bullets(facts), "understood": answers.get("learned", ""),
                "difficult": answers.get("difficult", ""), "reflections": answers.get("use", ""), "next_steps": answers.get("next", ""),
            }
            if data.use_ai:
                access = await self.ai.access_without_material(user_id)
                shared, topic_sent, wrong_sent, _ = await self._results_today(user_id, consent_for=access.info.id)
                asked = _questions(topic_sent, wrong_sent)
                prompt = ["Today's results:\n" + (bullets(shared) or "(none recorded)")] + [f"Question: {asked[k]}\nAnswer: {answers[k]}" for k in asked if k in answers]
                result, _ = await self.ai.json(
                    access, "reflection", system=REFLECTION_SYSTEM, user="\n\n".join(prompt), schema_name="journal_entry", schema=REFLECTION_SCHEMA,
                    max_output_tokens=1500, context="writing your journal entry", effort="none",
                )
                d = result.data
                written = {k: bullets([str(i) for i in d.get(k) or []]) for k in REFLECTION_LISTS} | {k: str(d.get(k) or "").strip()[:4000] for k in ("covered", "reflections")}
                if not any(written.values()):
                    await self.db.commit()  # keep the usage record
                    raise ConflictError("The AI returned an empty entry. Try again, or save your answers as they are.", code="empty_entry")
                written["title"] = " ".join(str(d.get("title") or "").split()) or text["title"]
                text = written
            row = e(
                user_id=user_id, kind="reflection", origin="ai" if data.use_ai else "manual", day=self.today, draft=False, edited=False, event_key=key, understanding=data.understanding,
                course="", topic="", **(dict.fromkeys(TEXT_FIELDS, "") | text | {"title": text["title"][:200]}),
            )
            if len(used) == 1:
                titles = await collection_titles(self.db, user_id)
                row.collection_id, row.course = next(((i, titles[i]) for i in used if i in titles), (None, ""))
            self.db.add(row)
            self.db.add(LearningActivity(user_id=user_id, kind="reflection", day=self.today, seconds=0, label=row.title, event_key=key))
            await self.db.commit()
            await self.db.refresh(row)
            return EntryOut.model_validate(row)

    # ---- activity --------------------------------------------------------
    async def add_time(self, user_id: int, data: StudyTimeIn) -> None:
        """Adds measured seconds to today's row of this topic."""
        label, collection_id = "", None
        if data.topic_id is not None:
            t = await load_topic(self.db, user_id, data.topic_id)
            label, collection_id = t.title, t.collection_id
        elif data.collection_id is not None:
            label = (await collection_titles(self.db, user_id)).get(data.collection_id)
            if label is None:
                raise NotFoundError("Collection not found.")
            collection_id = data.collection_id
        x = LearningActivity
        new = insert(x).values(
            user_id=user_id, kind="study", day=self.today, seconds=data.seconds, collection_id=collection_id, topic_id=data.topic_id, label=label[:300],
            event_key=f"study:{self.today}:{collection_id or 0}:{data.topic_id or 0}",
        )
        await self.db.execute(
            new.on_conflict_do_update(index_elements=["user_id", "event_key"], set_={"seconds": func.min(x.seconds + data.seconds, 86_400), "updated_at": func.now()})
        )
        await self.db.commit()

    async def activity(self, user_id: int) -> ActivityOut:
        """Numbers from saved records. Older days come from real timestamps; study time exists only since it is measured."""
        t = LearningTopic
        d = await load_days(self.db, user_id, self.offset)
        monday = self.today - timedelta(days=self.today.weekday())
        weeks = []
        for n in range(WEEKS - 1, -1, -1):
            week = [monday - timedelta(weeks=n) + timedelta(days=x) for x in range(7)]
            weeks.append(
                ActivityWeekOut(
                    week_start=week[0], minutes=minutes(d.seconds, week), active_days=len(d.active & set(week)), topics=sum(d.topics[x] for x in week), quizzes=sum(d.quizzes[x] for x in week),
                    tasks=sum(d.tasks[x] for x in week), explanations=sum(d.explanations[x] for x in week),
                )
            )
        streak = _streak(d.active, self.today)
        due = (
            await self.db.execute(select(func.count()).select_from(t).where(t.user_id == user_id, t.status != "not_started", func.datetime(t.review_due_at) <= func.datetime("now")))
        ).scalar_one()
        return ActivityOut(
            today=self.today, measured_since=min(d.seconds, default=None), minutes_today=minutes(d.seconds, [self.today]), minutes_this_week=weeks[-1].minutes,
            minutes_last_30_days=minutes(d.seconds, [self.today - timedelta(days=x) for x in range(30)]), current_streak=streak.current_days, longest_streak=streak.longest_days,
            active_days_last_30=streak.active_days_last_30, topics_completed=d.topics.total(), quizzes=d.quizzes.total(), tasks_done=d.tasks_done, explanations=d.explanations.total(), topics_to_revise=due, weeks=weeks,
        )


def _questions(topic: str | None, wrong: str | None) -> dict[str, str]:
    """A few questions about what really happened today."""
    return {
        "learned": f"How would you explain “{topic}” to a colleague in two or three sentences?" if topic else "What is the most important thing you learned today?",
        "difficult": f"You answered this one wrongly: “{wrong}” What do you understand about it now, and what is still unclear?" if wrong else "What was difficult, or is still unclear?",
        "use": "Where could you use this in your work?",
        "next": "What will you do next?",
    }
