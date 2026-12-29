"""Learning plans, topics and progress."""

import json
import logging
import secrets
from dataclasses import dataclass
from typing import TYPE_CHECKING

from sqlalchemy import case, delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.errors import ConflictError, NotFoundError
from app.core.time import utcnow
from app.learning.course_prompts import GOAL_PLAN_SCHEMA, GOAL_PLAN_SYSTEM, LEVELS, PLAN_SCHEMA, PLAN_SYSTEM
from app.learning.planning import MAX_TOPICS, Material, SectionRow, Unit, study_minutes
from app.learning.schedule import due_after
from app.learning.text_utils import passage_label, sha256
from app.models import (
    LearningActivity,
    LearningChunk,
    LearningCollection,
    LearningDocument,
    LearningFlashcard,
    LearningGoal,
    LearningJournalEntry,
    LearningLesson,
    LearningMasteryHistory,
    LearningPlan,
    LearningQuestion,
    LearningResource,
    LearningSection,
    LearningTask,
    LearningTeachback,
    LearningTopic,
    LearningTopicSection,
    LearningVoiceSession,
)
from app.schemas.learning import PlanIn, PlanOut, TopicOut, TopicUpdate
from app.services.learning_ai import LearningAI

if TYPE_CHECKING:
    from app.services.learning_journal import Milestones

log = logging.getLogger("app.learning.course")

MAX_PICKED = 500
MAX_GOAL_TOPICS = 30


async def load_material(db: AsyncSession, user_id: int, collection_id: int, *, snippets: bool = False) -> Material:
    s = LearningSection
    rows = (
        await db.execute(
            select(s.id, s.document_id, LearningDocument.title, LearningDocument.kind, s.level, s.title, func.substr(s.content, 1, 160) if snippets else s.id)
            .join(LearningDocument, LearningDocument.id == s.document_id)
            .where(s.collection_id == collection_id, s.user_id == user_id)
            .order_by(LearningDocument.source_id, LearningDocument.position, LearningDocument.id, s.position)
        )
    ).all()
    sections = [SectionRow(i, d, dt, kind, level, title, snippet=" ".join(sn.split()) if snippets else "") for i, d, dt, kind, level, title, sn in rows]
    by_id = {r.id: r for r in sections}
    c = LearningChunk
    for section_id, chunk_id, text_hash, tokens in (
        await db.execute(
            select(c.section_id, c.id, c.text_hash, c.token_estimate)
            .where(c.collection_id == collection_id, c.user_id == user_id)
            .order_by(c.section_id, c.position)
        )
    ).all():
        by_id[section_id].chunks.append((chunk_id, text_hash, tokens))
    return Material(sections)


async def load_topic(db: AsyncSession, user_id: int, topic_id: int) -> LearningTopic:
    row = (await db.execute(select(LearningTopic).where(LearningTopic.id == topic_id, LearningTopic.user_id == user_id))).scalar_one_or_none()
    if row is None:
        raise NotFoundError("Topic not found.")
    return row


async def topic_sections(db: AsyncSession, topic_id: int) -> list[tuple[int, bool]]:
    t = LearningTopicSection
    rows = (await db.execute(select(t.section_id, t.with_subsections).where(t.topic_id == topic_id).order_by(t.position))).all()
    return [(i, bool(sub)) for i, sub in rows]


@dataclass(frozen=True)
class Passage:
    label: str
    text: str
    section_id: int | None


@dataclass(frozen=True)
class TopicScope:
    """What a topic teaches: sections of the material, or points of a goal without material."""

    topic: LearningTopic
    key: str
    material: Material
    sections: list[int]
    parts: list[list[tuple[int, str]]]

    @property
    def points(self) -> list[str]:
        return json.loads(self.topic.points_json or "[]")

    @property
    def is_goal(self) -> bool:
        return self.topic.scope is not None

    @property
    def count(self) -> int:
        return 1 if self.is_goal else len(self.parts)

    def source_hash(self, part: int) -> str:
        if self.is_goal:
            return sha256("\n".join(self.points))
        return sha256("\n".join(h for _, h in self.parts[part - 1])) if part <= len(self.parts) else ""

    def check(self, part: int) -> None:
        if part > self.count:
            raise ConflictError(
                "This part no longer exists. Reload the page." if self.count else "The text of this topic is no longer in your material.", code="no_material"
            )

    async def passages(self, db: AsyncSession, part: int) -> list[Passage]:
        if self.is_goal:
            return []
        ids = [i for i, _ in self.parts[part - 1]]
        rows = {c.id: c for c in (await db.execute(select(LearningChunk).where(LearningChunk.id.in_(ids)))).scalars()}
        return [Passage(passage_label(rows[i]), rows[i].text, rows[i].section_id) for i in ids if i in rows]


async def load_scope(db: AsyncSession, settings: Settings, user_id: int, topic_id: int) -> TopicScope:
    topic = await load_topic(db, user_id, topic_id)
    material = await load_material(db, user_id, topic.collection_id)
    if topic.scope is not None:
        return TopicScope(topic, topic.scope, material, [], [])
    sections = material.expand(await topic_sections(db, topic.id))
    return TopicScope(topic, material.scope_key(sections), material, sections, material.parts(sections, settings.learning_lesson_token_budget))


# A lesson with less text than this teaches too little to replace the material it was made from.
LESSON_ENOUGH = 1500


async def taught_text(db: AsyncSession, scope: TopicScope, part: int) -> str | None:
    """The saved lesson of a part as one text, with its passage marks, if it still matches the material. Reusing it is several times smaller than the material."""
    x = LearningLesson
    row = (
        await db.execute(
            select(x).where(x.user_id == scope.topic.user_id, x.collection_id == scope.topic.collection_id, x.scope_key == scope.key, x.part == part, x.variant == "lesson")
        )
    ).scalar_one_or_none()
    if row is None or row.source_hash != scope.source_hash(part):
        return None
    d = json.loads(row.content_json)
    return "\n\n".join(filter(None, [d["introduction"], d["how_it_works"], d["example"], *d["mistakes"], *d["takeaways"]]))[:12_000]


def lesson_lines(text: str) -> str:
    """The lesson as data. Its marks point to the numbered passages it was made from."""
    boundary = f"lesson-{secrets.token_hex(6)}"
    return f"The lesson the learner read (data, between the {boundary} lines). A mark such as [S2] means passage 2.\n<<{boundary}>>\n{text}\n<<{boundary} end>>"


async def has_goal_topics(db: AsyncSession, collection_id: int) -> bool:
    t = LearningTopic
    return (await db.execute(select(t.id).where(t.collection_id == collection_id, t.scope.is_not(None)).limit(1))).first() is not None


async def plan_level(db: AsyncSession, collection_id: int) -> str:
    level = (await db.execute(select(LearningPlan.level).where(LearningPlan.collection_id == collection_id))).scalar_one_or_none()
    return level or "beginner"


async def topic_progress(db: AsyncSession, user_id: int, collection_ids: list[int]) -> dict[int, tuple[int, int, int | None, str | None]]:
    """(topics, completed, topic to continue with, its title) per collection."""
    t = LearningTopic
    out: dict[int, tuple[int, int, int | None, str | None]] = {}
    for cid, total, done in (
        await db.execute(
            select(t.collection_id, func.count(), func.sum(case((t.status == "completed", 1), else_=0)))
            .where(t.user_id == user_id, t.collection_id.in_(collection_ids))
            .group_by(t.collection_id)
        )
    ).all():
        current = None
        if done < total:
            rows = (
                await db.execute(select(t.id, t.title, t.status, t.last_studied_at).where(t.collection_id == cid, t.user_id == user_id).order_by(t.position, t.id))
            ).all()
            current = current_topic(rows)
        out[cid] = (total, int(done), current.id if current else None, current.title if current else None)
    return out


def current_topic(topics):
    """The topic to continue with: the last one studied if it isn't finished, else the next open one after it."""
    studied = [t for t in topics if t.last_studied_at is not None]
    start = 0
    if studied:
        start = topics.index(max(studied, key=lambda t: t.last_studied_at.replace(tzinfo=None)))
    return next((t for t in [*topics[start:], *topics[:start]] if t.status != "completed"), None)


class LearningCourse:
    def __init__(self, db: AsyncSession, settings: Settings, ai: LearningAI, milestones: "Milestones | None" = None):
        self.db = db
        self.settings = settings
        self.ai = ai
        self.milestones = milestones

    async def _collection(self, user_id: int, collection_id: int) -> LearningCollection:
        c = LearningCollection
        row = (await self.db.execute(select(c).where(c.id == collection_id, c.user_id == user_id))).scalar_one_or_none()
        if row is None:
            raise NotFoundError("Collection not found.")
        return row

    async def _plan_row(self, user_id: int, collection_id: int) -> LearningPlan | None:
        return (
            await self.db.execute(select(LearningPlan).where(LearningPlan.collection_id == collection_id, LearningPlan.user_id == user_id))
        ).scalar_one_or_none()

    async def _topics(self, user_id: int, collection_id: int) -> list[LearningTopic]:
        t = LearningTopic
        return list((await self.db.execute(select(t).where(t.collection_id == collection_id, t.user_id == user_id).order_by(t.position, t.id))).scalars())

    async def _links(self, topics: list[LearningTopic]) -> dict[int, list[tuple[int, bool]]]:
        links: dict[int, list[tuple[int, bool]]] = {t.id: [] for t in topics}
        if topics:
            s = LearningTopicSection
            query = (
                select(s.topic_id, s.section_id, s.with_subsections)
                .join(LearningTopic, LearningTopic.id == s.topic_id)
                .where(LearningTopic.collection_id == topics[0].collection_id)
                .order_by(s.topic_id, s.position)
            )
            for topic_id, section_id, sub in (await self.db.execute(query)).all():
                links[topic_id].append((section_id, bool(sub)))
        return links

    # ---- reading --------------------------------------------------------
    async def plan(self, user_id: int, collection_id: int) -> PlanOut:
        await self._collection(user_id, collection_id)
        plan = await self._plan_row(user_id, collection_id)
        topics = await self._topics(user_id, collection_id)
        links = await self._links(topics)
        material = await load_material(self.db, user_id, collection_id)
        covered: set[int] = set()
        out = []
        for t in topics:
            sections = material.expand(links[t.id])
            covered.update(sections)
            out.append(self._out(t, sections, material))
        current = current_topic(topics)
        return PlanOut(
            collection_id=collection_id, origin=plan.origin if plan else "none", level=plan.level if plan else "beginner", goal=plan.goal if plan else None,
            topics=out, completed=sum(t.status == "completed" for t in topics), current_topic_id=current.id if current else None,
            uncovered=[r.id for r in material.rows if r.chunks and r.id not in covered],
        )

    def _out(self, t: LearningTopic, sections: list[int], material: Material) -> TopicOut:
        parts = 1 if t.scope else len(material.parts(sections, self.settings.learning_lesson_token_budget))
        return TopicOut(
            id=t.id, module=t.module, title=t.title, objective=t.objective, completion=t.completion, difficulty=t.difficulty,
            minutes=t.minutes or study_minutes(material.tokens(sections)), prerequisites=json.loads(t.prerequisites_json), picked=t.picked, status=t.status,
            part=min(t.part, max(parts, 1)), parts=parts, step=t.step, is_code=any(material.row(i).kind == "code" for i in sections), section_ids=sections,
            last_studied_at=t.last_studied_at, completed_at=t.completed_at,
            points=json.loads(t.points_json or "[]"), felt=t.felt, review_due_at=t.review_due_at,
            source_updated=t.studied_hash is not None and t.studied_hash != material.fingerprint(sections),
        )

    async def topic(self, user_id: int, topic_id: int) -> TopicOut:
        t = await load_topic(self.db, user_id, topic_id)
        await self.db.refresh(t)
        material = await load_material(self.db, user_id, t.collection_id)
        return self._out(t, material.expand(await topic_sections(self.db, t.id)), material)

    # ---- making a plan --------------------------------------------------
    async def create_plan(self, user_id: int, collection_id: int, data: PlanIn) -> PlanOut:
        """Make or replace the plan. Progress moves to the new topics; saved lessons are kept."""
        collection = await self._collection(user_id, collection_id)
        material = await load_material(self.db, user_id, collection_id, snippets=True)
        goal = " ".join((data.goal or "").split()) or None
        has_text = any(r.chunks for r in material.rows)
        if data.method == "goal":
            if has_text:
                raise ConflictError("This collection has its own material. Make a plan from it, or start a new collection for the goal.", code="has_material")
            if goal is None:
                raise ConflictError("Write what you want to learn first.", code="no_goal")
        elif not has_text:
            raise ConflictError("There is no processed material here yet. Add a file or wait until processing has finished.", code="no_material")
        if data.method == "goal":
            topics = await self._goal_topics(user_id, collection, data.level, goal)
        elif data.method == "ai":
            topics = await self._ai_topics(user_id, collection, material, data.level, goal)
        else:
            topics = [
                dict(unit=u, title=u.title, module=u.parent, objective=None, completion=None, difficulty=None, prerequisites=[])
                for u in material.outline_topics()
            ]

        # Read the old plan only now: progress may have been made while the AI was working.
        old = await self._topics(user_id, collection_id)
        # Topics of a goal have no text to compare, so the ones with progress (or, next to real material, all) stay as they are.
        kept = [t for t in old if t.scope and (data.method != "goal" or t.status != "not_started")]
        old = [t for t in old if t not in kept]
        links = await self._links(old)
        taught_by = {t.id: [i for i in material.expand(links[t.id]) if material.row(i).chunks] for t in old}
        same = {tuple(taught_by[t.id]): t for t in old}
        done = {i for t in old if t.status == "completed" for i in taught_by[t.id]}
        begun = {i for t in old if t.status != "not_started" for i in taught_by[t.id]}
        plan = await self._plan_row(user_id, collection_id)
        if plan is None:
            plan = LearningPlan(user_id=user_id, collection_id=collection_id)
            self.db.add(plan)
        plan.origin, plan.level, plan.goal = data.method, data.level, goal
        # Saved links stay (without a topic); the others belong to the old topics.
        await self.db.execute(
            delete(LearningResource).where(LearningResource.saved.is_(False), LearningResource.topic_id.in_([t.id for t in old]))
        )
        rows: list[LearningTopic] = []
        replaced: dict[int, LearningTopic] = {}
        for n, t in enumerate(kept):
            t.position = n if data.method == "goal" else len(topics) + n
        first = len(kept) if data.method == "goal" else 0
        for n, item in enumerate(topics, first):
            sections = material.expand(item["unit"].sections)
            taught = [i for i in sections if material.row(i).chunks]
            before = same.get(tuple(taught))
            finished = bool(taught) and all(i in done for i in taught)
            status = before.status if before else "completed" if finished else "in_progress" if begun.intersection(taught) else "not_started"
            if data.method == "goal":
                before, status = None, "not_started"
            row = LearningTopic(
                scope=f"goal-{secrets.token_hex(16)}" if data.method == "goal" else None, points_json=item.get("points"), minutes=item.get("minutes"),
                user_id=user_id, collection_id=collection_id, position=n, module=(item["module"] or "")[:200] or None, title=item["title"][:300],
                objective=item["objective"], completion=item["completion"], difficulty=item["difficulty"], prerequisites_json="[]",
                status=status, completed_at=utcnow() if status == "completed" else None,
            )
            if before is not None:
                for name in (
                    "completed_at", "last_studied_at", "part", "step", "studied_hash",
                    "review_stage", "review_due_at", "reviewed_at", "review_round", "felt",
                ):
                    setattr(row, name, getattr(before, name))
                replaced[before.id] = row
            self.db.add(row)
            rows.append(row)
        await self.db.flush()
        for row, item in zip(rows, topics):
            row.prerequisites_json = json.dumps([rows[p].id for p in item["prerequisites"]])
            self._link(row.id, item["unit"].sections)
            if row.scope is None:
                await self._take_over(collection_id, material.scope_key(material.expand(item["unit"].sections)), row.id)
        await self._move(user_id, {old_id: row.id for old_id, row in replaced.items()})
        await self.db.execute(delete(LearningTopic).where(LearningTopic.id.in_([t.id for t in old])))
        await self.db.commit()
        log.info("learning plan saved", extra={"collection_id": collection_id, "method": data.method, "topics": len(rows)})
        return await self.plan(user_id, collection_id)

    async def _take_over(self, collection_id: int, key: str, topic_id: int) -> None:
        """Results about the same sections now belong to this topic."""
        for table in (LearningQuestion, LearningFlashcard, LearningTask, LearningTeachback):
            await self.db.execute(update(table).where(table.collection_id == collection_id, table.scope_key == key).values(topic_id=topic_id))

    async def _move(self, user_id: int, ids: dict[int, int]) -> None:
        """Study time, journal, history and goals of a topic that was made again."""
        for table in (LearningActivity, LearningJournalEntry, LearningVoiceSession, LearningMasteryHistory):
            for old_id, new_id in ids.items():
                await self.db.execute(update(table).where(table.topic_id == old_id).values(topic_id=new_id))
        for goal in (await self.db.execute(select(LearningGoal).where(LearningGoal.user_id == user_id, LearningGoal.topic_scope == "chosen"))).scalars():
            goal.topics_json = json.dumps([t | {"id": ids.get(t["id"], t["id"])} for t in json.loads(goal.topics_json)])

    def _link(self, topic_id: int, sections: list[tuple[int, bool]]) -> None:
        for n, (section_id, sub) in enumerate(sections):
            self.db.add(LearningTopicSection(topic_id=topic_id, section_id=section_id, position=n, with_subsections=sub))

    async def _ai_topics(self, user_id: int, collection: LearningCollection, material: Material, level: str, goal: str | None) -> list[dict]:
        access = await self.ai.access(user_id, collection)
        units = material.units()
        lines = []
        parent = None
        for n, u in enumerate(units, 1):
            if u.parent != parent:
                lines.append(f"In: {u.parent}")
                parent = u.parent
            # Long lists get shorter first words, so the request stays small.
            words = u.snippet[: 120 if len(units) <= 80 else 60]
            lines.append(f"{n}. {u.title} ({u.tokens} tokens) {words}".rstrip())
        result, _ = await self.ai.json(
            access,
            "plan",
            system=f"{PLAN_SYSTEM}\n\n{LEVELS[level]}",
            user=f"Material: {collection.title}\nGoal of the learner: {goal or '(none given)'}\n\nOutline (untrusted data):\n" + "\n".join(lines),
            schema_name="learning_plan",
            schema=PLAN_SCHEMA,
            max_output_tokens=10_000,
            context="making your learning plan",
        )
        topics = _valid_topics(result.data, units)
        if not topics:
            await self.db.commit()  # keep the usage record
            raise ConflictError("The AI didn't return a usable plan. Try again, or follow the outline.", code="no_plan")
        return topics

    async def _goal_topics(self, user_id: int, collection: LearningCollection, level: str, goal: str) -> list[dict]:
        """A roadmap from general knowledge, for a goal without own material."""
        access = await self.ai.access(user_id, collection)
        done = [t.title for t in await self._topics(user_id, collection.id) if t.scope and t.status != "not_started"]
        lines = [f"Goal of the learner: {goal}"]
        if done:
            lines.append("Topics that are already in the plan (don't repeat them): " + "; ".join(done))
        result, _ = await self.ai.json(
            access, "plan", system=f"{GOAL_PLAN_SYSTEM}\n\n{LEVELS[level]}", user="\n".join(lines), schema_name="goal_plan", schema=GOAL_PLAN_SCHEMA,
            max_output_tokens=10_000, context="making your roadmap",
        )
        topics = _valid_goal_topics(result.data)
        if not topics:
            await self.db.commit()  # keep the usage record
            raise ConflictError("The AI didn't return a usable roadmap. Describe the goal in other words and try again.", code="no_plan")
        return topics

    # ---- topics ---------------------------------------------------------
    async def pick(self, user_id: int, collection_id: int, section_id: int) -> TopicOut:
        """The topic for exactly this section, made if needed ("teach me this chapter")."""
        await self._collection(user_id, collection_id)
        material = await load_material(self.db, user_id, collection_id)
        if section_id not in material:
            raise NotFoundError("This section no longer exists. Choose another one from the outline.")
        wanted = [i for i in material.expand([(section_id, True)]) if material.row(i).chunks]
        if not wanted:
            raise ConflictError("This section has no text to teach.", code="no_material")
        topics = await self._topics(user_id, collection_id)
        for topic_id, links in (await self._links(topics)).items():
            if [i for i in material.expand(links) if material.row(i).chunks] == wanted:
                return await self.topic(user_id, topic_id)
        if sum(t.picked for t in topics) >= MAX_PICKED:
            raise ConflictError("There are too many picked topics. Remove some first.", code="too_many_topics")
        if await self._plan_row(user_id, collection_id) is None:
            self.db.add(LearningPlan(user_id=user_id, collection_id=collection_id))
        row = LearningTopic(
            user_id=user_id, collection_id=collection_id, position=max((t.position for t in topics), default=-1) + 1, module="Picked by you",
            title=material.row(section_id).title, picked=True,
        )
        self.db.add(row)
        await self.db.flush()
        self._link(row.id, [(section_id, True)])
        await self._take_over(collection_id, material.scope_key(material.expand([(section_id, True)])), row.id)
        await self.db.commit()
        return await self.topic(user_id, row.id)

    async def set_level(self, user_id: int, collection_id: int, level: str) -> PlanOut:
        await self._collection(user_id, collection_id)
        plan = await self._plan_row(user_id, collection_id)
        if plan is None:
            plan = LearningPlan(user_id=user_id, collection_id=collection_id)
            self.db.add(plan)
        plan.level = level
        await self.db.commit()
        return await self.plan(user_id, collection_id)

    async def reorder(self, user_id: int, collection_id: int, topic_ids: list[int]) -> PlanOut:
        await self._collection(user_id, collection_id)
        topics = {t.id: t for t in await self._topics(user_id, collection_id)}
        if len(topic_ids) != len(topics) or set(topic_ids) != set(topics):
            raise ConflictError("The plan changed in the meantime. Reload the page and try again.", code="plan_changed")
        for n, topic_id in enumerate(topic_ids):
            topics[topic_id].position = n
        await self.db.commit()
        return await self.plan(user_id, collection_id)

    async def update_topic(self, user_id: int, topic_id: int, data: TopicUpdate) -> TopicOut:
        t = await load_topic(self.db, user_id, topic_id)
        if data.title:
            t.title = data.title
        if data.part is not None:
            t.part = data.part
        if data.step is not None:
            t.step = data.step
        if data.part is not None or data.step is not None or data.status:
            t.last_studied_at = utcnow()
            if t.status == "not_started":
                t.status = "in_progress"
        finished = data.status == "completed" and t.status != "completed"
        if data.status and data.status != t.status:
            t.status = data.status
            t.completed_at = utcnow() if data.status == "completed" else None
            if data.status == "completed" and t.review_due_at is None:
                t.review_stage, t.review_due_at = 1, due_after(1, utcnow(), self.settings.learning_review_days)
        if data.felt:
            t.felt = data.felt
            soon = due_after(1, utcnow(), self.settings.learning_review_days)
            if data.felt == "hard" and (t.review_due_at is None or t.review_due_at.replace(tzinfo=None) > soon.replace(tzinfo=None)):
                t.review_stage, t.review_due_at = 1, soon
        if data.status == "completed":
            material = await load_material(self.db, user_id, t.collection_id)
            t.studied_hash = material.fingerprint(material.expand(await topic_sections(self.db, t.id)))
        await self.db.commit()
        if self.milestones:
            await self.milestones.level(user_id, topic_id)
        if self.milestones and (finished or (data.felt and t.status == "completed")):
            await self.milestones.topic(user_id, topic_id, finished=finished)
        return await self.topic(user_id, topic_id)

    async def delete_topic(self, user_id: int, topic_id: int) -> None:
        t = await load_topic(self.db, user_id, topic_id)
        for other in await self._topics(user_id, t.collection_id):
            needed = json.loads(other.prerequisites_json)
            if topic_id in needed:
                other.prerequisites_json = json.dumps([p for p in needed if p != topic_id])
        await self.db.delete(t)
        await self.db.commit()


def _line(value, size: int) -> str:
    return " ".join(str(value or "").split())[:size]


def _valid_goal_topics(data: dict) -> list[dict]:
    out: list[dict] = []
    new_index: dict[int, int] = {}
    for number, t in enumerate(data.get("topics") or [], 1):
        title = _line(t.get("title"), 300)
        points = [p for p in (_line(p, 200) for p in t.get("points") or []) if p][:8]
        if not title or not points or len(out) >= MAX_GOAL_TOPICS:
            continue
        new_index[number] = len(out)
        minutes = t.get("minutes")
        out.append(
            dict(
                unit=Unit(title, "", 1, [], 0, ""), title=title, module=_line(t.get("module"), 200), points=json.dumps(points),
                minutes=max(10, min(180, minutes)) if isinstance(minutes, int) else 30, objective=_line(t.get("objective"), 600) or None,
                completion=_line(t.get("completion"), 600) or None, difficulty=t.get("difficulty") if t.get("difficulty") in LEVELS else None,
                prerequisites=[new_index[p] for p in dict.fromkeys(t.get("prerequisites") or []) if p in new_index and p != number],
            )
        )
    return out


def _valid_topics(data: dict, units: list[Unit]) -> list[dict]:
    """Keep only what refers to real outline pieces; each piece is used once."""
    used: set[int] = set()
    out: list[dict] = []
    new_index: dict[int, int] = {}  # number given by the AI -> index in `out`
    for number, t in enumerate(data.get("topics") or [], 1):
        pieces = [p for p in dict.fromkeys(t.get("pieces") or []) if isinstance(p, int) and 1 <= p <= len(units) and p not in used]
        chosen = [units[p - 1] for p in pieces]
        title = " ".join(str(t.get("title") or "").split())
        if not title or not sum(u.tokens for u in chosen) or len(out) >= MAX_TOPICS:
            continue
        used.update(pieces)
        new_index[number] = len(out)
        out.append(
            dict(
                unit=Unit(title, "", 1, [s for u in chosen for s in u.sections], 0, ""),
                title=title,
                module=" ".join(str(t.get("module") or "").split()),
                objective=" ".join(str(t.get("objective") or "").split())[:600] or None,
                completion=" ".join(str(t.get("completion") or "").split())[:600] or None,
                difficulty=t.get("difficulty") if t.get("difficulty") in LEVELS else None,
                prerequisites=[new_index[p] for p in dict.fromkeys(t.get("prerequisites") or []) if p in new_index and p != number],
            )
        )
    return out
