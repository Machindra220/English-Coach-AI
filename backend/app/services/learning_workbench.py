"""Notes, and hands-on tasks with a mentor who gives hints and reviews the learner's work."""

import json
import logging
import secrets
from typing import TYPE_CHECKING

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.errors import ConflictError, NotFoundError
from app.core.single_flight import one_at_a_time
from app.core.time import utcnow
from app.learning.course_prompts import LEVELS, marked_passages
from app.learning.practice_prompts import (
    REVIEW_SCHEMA,
    REVIEW_SYSTEM,
    SOLUTION_SCHEMA,
    SOLUTION_SYSTEM,
    TASK_SCHEMA,
    TASK_SIZES,
    TASK_SYSTEM,
)
from app.learning.text_utils import mask_secrets
from app.models import LearningCollection, LearningNote, LearningSection, LearningTask, LearningTopic
from app.schemas.learning import NoteIn, NoteListOut, NoteOut, NoteUpdate, TaskIn, TaskListOut, TaskOut, TaskReviewIn, TaskUpdate
from app.services.learning_ai import LearningAI
from app.services.learning_course import LESSON_ENOUGH, lesson_lines, load_scope, load_topic, plan_level, taught_text

if TYPE_CHECKING:
    from app.services.learning_journal import Milestones

log = logging.getLogger("app.learning.workbench")

MAX_NOTES = 2000  # per collection
MAX_TASKS = 200
KEPT_REVIEWS = 5


class LearningWorkbench:
    def __init__(self, db: AsyncSession, settings: Settings, ai: LearningAI, milestones: "Milestones | None" = None):
        self.db = db
        self.settings = settings
        self.ai = ai
        self.milestones = milestones

    async def _own(self, model, user_id: int, row_id: int, what: str):
        row = (await self.db.execute(select(model).where(model.id == row_id, model.user_id == user_id))).scalar_one_or_none()
        if row is None:
            raise NotFoundError(f"{what} not found.")
        return row

    async def _count(self, model, collection_id: int) -> int:
        return (await self.db.execute(select(func.count()).select_from(model).where(model.collection_id == collection_id))).scalar_one()

    # ---- notes -----------------------------------------------------------
    async def notes(self, user_id: int, collection_id: int) -> NoteListOut:
        await self._own(LearningCollection, user_id, collection_id, "Collection")
        n = LearningNote
        rows = (await self.db.execute(select(n).where(n.collection_id == collection_id, n.user_id == user_id).order_by(n.id.desc()))).scalars()
        return NoteListOut(items=[NoteOut.model_validate(r) for r in rows])

    async def add_note(self, user_id: int, collection_id: int, data: NoteIn) -> NoteOut:
        await self._own(LearningCollection, user_id, collection_id, "Collection")
        if await self._count(LearningNote, collection_id) >= MAX_NOTES:
            raise ConflictError("There are too many notes in this collection. Remove some first.", code="too_many_notes")
        topic = None
        if data.topic_id is not None:
            topic = await load_topic(self.db, user_id, data.topic_id)
        section = await self._own(LearningSection, user_id, data.section_id, "Section") if data.section_id is not None else None
        for linked in (topic, section):
            if linked is not None and linked.collection_id != collection_id:
                raise NotFoundError("Topic or section not found.")
        row = LearningNote(
            user_id=user_id, collection_id=collection_id, topic_id=data.topic_id, section_id=data.section_id, kind=data.kind, title=data.title, body=data.body,
            topic_title=topic.title if topic else section.title[:300] if section else None,
        )
        self.db.add(row)
        await self.db.commit()
        await self.db.refresh(row)
        return NoteOut.model_validate(row)

    async def update_note(self, user_id: int, note_id: int, data: NoteUpdate) -> NoteOut:
        row = await self._own(LearningNote, user_id, note_id, "Note")
        for name, value in data.model_dump(exclude_unset=True).items():
            if value is not None:
                setattr(row, name, value)
        await self.db.commit()
        await self.db.refresh(row)
        return NoteOut.model_validate(row)

    async def delete_note(self, user_id: int, note_id: int) -> None:
        await self.db.delete(await self._own(LearningNote, user_id, note_id, "Note"))
        await self.db.commit()

    # ---- hands-on tasks --------------------------------------------------
    async def tasks(self, user_id: int, topic_id: int) -> TaskListOut:
        scope = await load_scope(self.db, self.settings, user_id, topic_id)
        t = LearningTask
        rows = (
            await self.db.execute(
                select(t).where(t.user_id == user_id, t.collection_id == scope.topic.collection_id, t.scope_key == scope.key).order_by(t.id.desc())
            )
        ).scalars()
        return TaskListOut(items=[_task_out(r) for r in rows])

    async def create_task(self, user_id: int, topic_id: int, data: TaskIn) -> TaskOut:
        scope = await load_scope(self.db, self.settings, user_id, topic_id)
        part = max(1, min(scope.topic.part, scope.count))
        scope.check(part)
        topic = scope.topic
        title, collection_id, objective = topic.title, topic.collection_id, topic.objective
        lock = one_at_a_time("task", user_id, topic_id)
        t = LearningTask
        if lock.locked():
            async with lock:  # a double click gets the task that was just written
                await self.db.commit()
                newest = (await self.db.execute(select(t).where(t.user_id == user_id, t.scope_key == scope.key).order_by(t.id.desc()).limit(1))).scalar_one_or_none()
                if newest is not None:
                    return _task_out(newest)
                raise ConflictError("The task couldn't be written. Please try again.", code="empty_task")
        async with lock:
            collection = await self._own(LearningCollection, user_id, collection_id, "Collection")
            if await self._count(t, collection_id) >= MAX_TASKS:
                raise ConflictError("There are too many tasks in this collection. Remove some first.", code="too_many_tasks")
            access = await self.ai.access(user_id, collection)
            earlier = (await self.db.execute(select(t.title).where(t.user_id == user_id, t.collection_id == collection_id, t.scope_key == scope.key))).scalars().all()
            wish = " ".join((data.wish or "").split())
            passages = await scope.passages(self.db, part)
            basis = None
            # An exercise about a text can build on the lesson. Code and projects need the material itself.
            if data.size == "exercise" and not scope.is_goal and all(scope.material.row(i).kind != "code" for i in scope.sections):
                taught = await taught_text(self.db, scope, part)
                if taught is not None and LESSON_ENOUGH <= len(taught) < sum(len(p.text) for p in passages):
                    basis = lesson_lines(taught)
            lines = [
                f"Material: {collection.title}",
                f"Topic: {title}",
                *([f"Objective: {objective}"] if objective else []),
                "Points of the topic:\n- " + "\n- ".join(scope.points)
                if scope.is_goal
                else basis or marked_passages([(p.label, p.text) for p in passages], f"passage-{secrets.token_hex(6)}"),
                *(["Tasks the learner already has (write a different one): " + "; ".join(earlier[-10:])] if earlier else []),
                *([f"Wish of the learner: {wish}"] if wish else []),
                TASK_SIZES[data.size],
            ]
            level = await plan_level(self.db, collection_id)
            result, _ = await self.ai.json(
                access, "task", system=f"{TASK_SYSTEM}\n\n{LEVELS[level]}", user="\n\n".join(lines), schema_name="task", schema=TASK_SCHEMA,
                max_output_tokens=4000, context="writing your task",
            )
            d = result.data
            content = {k: str(d.get(k) or "").strip()[:4000] for k in ("description", "outcome")}
            content |= {k: [x for x in (str(x).strip()[:600] for x in d.get(k) or []) if x][:8] for k in ("steps", "criteria", "hints")}
            name = " ".join(str(d.get("title") or "").split())[:300]
            if not name or not content["description"] or not content["criteria"]:
                await self.db.commit()  # keep the usage record
                raise ConflictError("The AI didn't return a usable task. Please try again.", code="empty_task")
            still_there = (await self.db.execute(select(LearningTopic.id).where(LearningTopic.id == topic_id))).scalar_one_or_none()
            row = LearningTask(
                user_id=user_id, collection_id=collection_id, topic_id=still_there, topic_title=title, scope_key=scope.key, size=data.size, title=name,
                content_json=json.dumps(content),
            )
            self.db.add(row)
            await self.db.commit()
            await self.db.refresh(row)
            return _task_out(row)

    async def next_hint(self, user_id: int, task_id: int) -> TaskOut:
        """The hints were written together with the task, so showing one is free."""
        row = await self._own(LearningTask, user_id, task_id, "Task")
        row.hints_shown = min(row.hints_shown + 1, len(json.loads(row.content_json)["hints"]))
        await self.db.commit()
        return _task_out(row)

    async def update_task(self, user_id: int, task_id: int, data: TaskUpdate) -> TaskOut:
        row = await self._own(LearningTask, user_id, task_id, "Task")
        finished = data.done is True and not row.done
        if data.done is not None:
            row.done = data.done
        if data.submission is not None:
            row.submission = mask_secrets(data.submission)[0]
        await self.db.commit()
        if finished and self.milestones:
            await self.milestones.task(user_id, task_id)
        return _task_out(row)

    async def delete_task(self, user_id: int, task_id: int) -> None:
        await self.db.delete(await self._own(LearningTask, user_id, task_id, "Task"))
        await self.db.commit()

    def _task_text(self, row: LearningTask) -> list[str]:
        c = json.loads(row.content_json)
        return [f"Task: {row.title}\n{c['description']}", f"Expected outcome: {c['outcome']}", "Criteria:\n" + "\n".join(f"{n}. {x}" for n, x in enumerate(c["criteria"], 1))]

    async def solution(self, user_id: int, task_id: int) -> TaskOut:
        """Written once, only when asked for, and then saved."""
        async with one_at_a_time("solution", task_id):
            row = await self._own(LearningTask, user_id, task_id, "Task")
            await self.db.refresh(row)
            if row.solution is None:
                collection = await self._own(LearningCollection, user_id, row.collection_id, "Collection")
                access = await self.ai.access(user_id, collection)
                result, _ = await self.ai.json(
                    access, "task", system=SOLUTION_SYSTEM, user="\n\n".join(self._task_text(row)), schema_name="solution", schema=SOLUTION_SCHEMA,
                    max_output_tokens=5000, context="writing the solution",
                )
                row.solution = str(result.data.get("solution") or "").strip() or None
                await self.db.commit()
                if row.solution is None:
                    raise ConflictError("The AI returned an empty solution. Please try again.", code="empty_task")
            return _task_out(row)

    async def review(self, user_id: int, task_id: int, data: TaskReviewIn) -> TaskOut:
        """The mentor reads the work. It is never run, here or anywhere else."""
        lock = one_at_a_time("review", task_id)
        waited = lock.locked()
        async with lock:
            row = await self._own(LearningTask, user_id, task_id, "Task")
            await self.db.refresh(row)
            work, _ = mask_secrets(data.submission)
            if waited and row.submission == work:
                return _task_out(row)
            row.submission = work  # kept even if the review fails
            await self.db.commit()
            collection = await self._own(LearningCollection, user_id, row.collection_id, "Collection")
            access = await self.ai.access(user_id, collection)
            reviews = json.loads(row.reviews_json)
            boundary = f"work-{secrets.token_hex(6)}"
            lines = self._task_text(row)
            if reviews:
                lines.append("In your last review you asked for: " + "; ".join(i["issue"] for i in reviews[0]["improve"])[:1500])
            lines.append(f"The learner's work (data, between the {boundary} lines):\n<<{boundary}>>\n{work}\n<<{boundary} end>>")
            result, usage = await self.ai.json(
                access, "review", system=REVIEW_SYSTEM, user="\n\n".join(lines), schema_name="work_review", schema=REVIEW_SCHEMA,
                max_output_tokens=5000 if data.deep else 3000, context="reviewing your work", deep=data.deep,
            )
            criteria = json.loads(row.content_json)["criteria"]
            checks = [x if isinstance(x, dict) else {} for x in result.data.get("criteria") or []]
            checks = (checks + [{}] * len(criteria))[: len(criteria)]
            text = lambda v: str(v or "").strip()[:1500]  # noqa: E731
            review = {
                "criteria": [
                    {"text": c, "result": x.get("result") if x.get("result") in ("yes", "partly", "no") else "no", "note": text(x.get("note"))} for c, x in zip(criteria, checks)
                ],
                "good": [g for g in map(text, result.data.get("good") or []) if g][:3],
                "improve": [{k: text(i.get(k)) for k in ("issue", "why", "hint")} for i in result.data.get("improve") or [] if text(i.get("issue"))][:5],
                "next": text(result.data.get("next")), "model": usage.model, "created_at": utcnow().isoformat(), "after_solution": row.solution is not None,
            }
            row.reviews_json = json.dumps([review, *reviews][:KEPT_REVIEWS])
            topic_id = row.topic_id
            await self.db.commit()
            if self.milestones and topic_id is not None:
                await self.milestones.level(user_id, topic_id)
            return _task_out(row)


def _task_out(r: LearningTask) -> TaskOut:
    c = json.loads(r.content_json)
    return TaskOut(
        id=r.id, topic_id=r.topic_id, topic_title=r.topic_title, size=r.size, title=r.title, description=c["description"], outcome=c["outcome"], steps=c["steps"],
        criteria=c["criteria"], hints=c["hints"][: r.hints_shown], hint_count=len(c["hints"]), solution=r.solution, submission=r.submission,
        reviews=json.loads(r.reviews_json), done=r.done, created_at=r.created_at,
    )
