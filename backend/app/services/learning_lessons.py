"""Lessons, extra explanations and web resources for a topic. Everything made by AI is saved and reused."""

import asyncio
import json
import logging
import random
import secrets

import httpx
from sqlalchemy import delete, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.errors import AppError, ConflictError, NotFoundError
from app.core.single_flight import one_at_a_time
from app.core.time import utcnow
from app.learning.course_prompts import (
    COURSE_PROMPT_VERSION,
    GOAL_LESSON,
    LESSON_SCHEMA,
    LESSON_SYSTEM,
    LESSON_TEXTS,
    LEVELS,
    RESOURCE_KINDS,
    RESOURCE_SCHEMA,
    RESOURCE_SYSTEM,
    VARIANT_SCHEMA,
    VARIANT_SYSTEM,
    VARIANTS,
    marked_passages,
)
from app.learning.links import check_link, is_plain_https, same_page
from app.learning.planning import clean_diagram
from app.learning.prompts import clean_citations
from app.learning.text_utils import excerpt
from app.models import LearningCollection, LearningLesson, LearningResource, LearningTopic
from app.repositories.users import UserRepository
from app.schemas.learning import CallUsageOut, LessonIn, LessonOut, LessonPageOut, ResourceListOut, ResourceOut
from app.services.learning_ai import Access, LearningAI
from app.services.learning_course import load_scope, load_topic, plan_level

log = logging.getLogger("app.learning.lessons")

MAX_RESOURCES = 5


class LearningLessons:
    def __init__(self, db: AsyncSession, settings: Settings, ai: LearningAI, link_transport: httpx.AsyncBaseTransport | None = None):
        self.db = db
        self.settings = settings
        self.ai = ai
        self.link_transport = link_transport

    async def _saved(self, user_id: int, collection_id: int, scope: str, part: int) -> list[LearningLesson]:
        q = LearningLesson
        rows = await self.db.execute(
            select(q).where(q.user_id == user_id, q.collection_id == collection_id, q.scope_key == scope, q.part == part).order_by(q.id)
        )
        return list(rows.scalars())

    async def _settings_keys(self, user_id: int, level: str) -> dict[bool, str]:
        """What a lesson made now would be made with, for ordinary and deep work."""
        settings = await UserRepository(self.db).get_settings(user_id)
        info = self.ai.registry.get(settings.preferred_provider).info
        return {
            False: _settings_key(level, info.feedback_model or settings.analysis_model),
            True: _settings_key(level, settings.analysis_model),
        }

    # ---- lessons --------------------------------------------------------
    async def page(self, user_id: int, topic_id: int, part: int) -> LessonPageOut:
        """Saved lessons of one part. Never calls the AI."""
        scope = await load_scope(self.db, self.settings, user_id, topic_id)
        topic = scope.topic
        part = min(part, max(scope.count, 1))
        keys = await self._settings_keys(user_id, await plan_level(self.db, topic.collection_id))
        source = scope.source_hash(part)
        return LessonPageOut(
            part=part, parts=scope.count, lessons=[_lesson_out(r, source, keys[r.variant == "deep"]) for r in await self._saved(user_id, topic.collection_id, scope.key, part)]
        )

    async def create(self, user_id: int, topic_id: int, data: LessonIn) -> LessonOut:
        scope = await load_scope(self.db, self.settings, user_id, topic_id)
        scope.check(data.part)
        topic = scope.topic
        lock = one_at_a_time("lesson", user_id, topic.collection_id, scope.key, data.part, data.variant)
        waited = lock.locked()
        await self.db.commit()  # see what another request saved while this one waited
        async with lock:
            level = await plan_level(self.db, topic.collection_id)
            source, deep = scope.source_hash(data.part), data.variant == "deep"
            saved = {r.variant: r for r in await self._saved(user_id, topic.collection_id, scope.key, data.part)}
            keys = await self._settings_keys(user_id, level)
            row = saved.get(data.variant)
            # `renew` that waited for another request gets that request's fresh result.
            if row is not None and (waited or not data.renew):
                return _lesson_out(row, source, keys[deep])

            collection = await self.db.get(LearningCollection, topic.collection_id)
            access = await self.ai.access(user_id, collection)
            passages = await scope.passages(self.db, data.part)
            lines = [
                f"Material: {collection.title}",
                f"Topic: {topic.title}",
                *([f"Objective: {topic.objective}"] if topic.objective else []),
                *([f"This is part {data.part} of {scope.count} of the topic. Teach only what is in these passages."] if scope.count > 1 else []),
                "Points to teach:\n- " + "\n- ".join(scope.points)
                if scope.is_goal
                else marked_passages([(p.label, p.text) for p in passages], f"passage-{secrets.token_hex(6)}"),
            ]
            if data.variant == "lesson":
                system, schema, name, limit, what = LESSON_SYSTEM, LESSON_SCHEMA, "lesson", 7000, "writing your lesson"
                lines.append("Write the lesson.")
            else:
                system, schema, name, limit, what = VARIANT_SYSTEM, VARIANT_SCHEMA, "explanation", 7000 if deep else 4000, "writing the explanation"
                before = _earlier(saved)
                if data.variant in ("again", "examples") and before:
                    lines.append(f"The learner already read this explanation:\n{before[:3000]}")
                lines.append(VARIANTS[data.variant])
            result, usage = await self.ai.json(
                access, "lesson" if data.variant == "lesson" else "explain", system=f"{system}{GOAL_LESSON if scope.is_goal else ''}\n\n{LEVELS[level]}", user="\n\n".join(lines),
                schema_name=name, schema=schema, max_output_tokens=limit, context=what, deep=deep,
            )
            content, cited = (_lesson_content if data.variant == "lesson" else _variant_content)(result.data, len(passages))
            if content is None:
                await self.db.commit()  # keep the usage record
                raise ConflictError("The AI returned an empty explanation. Please try again.", code="empty_lesson")
            if row is None:
                row = LearningLesson(user_id=user_id, collection_id=topic.collection_id, scope_key=scope.key, part=data.part, variant=data.variant)
                self.db.add(row)
            row.source_hash, row.settings_key, row.content_json = source, keys[deep], json.dumps(content)
            row.citations_json = json.dumps(
                [{"number": n, "label": passages[n - 1].label, "section_id": passages[n - 1].section_id, "excerpt": excerpt(passages[n - 1].text)} for n in cited]
            )
            row.model, row.input_tokens, row.output_tokens, row.estimated_cost_usd = usage.model, usage.input_tokens, usage.output_tokens, usage.estimated_cost_usd
            row.created_at = utcnow()
            await self.db.commit()  # the lesson is paid for: keep it even if the topic was removed meanwhile
            await self.db.refresh(row)
            t = LearningTopic
            now = utcnow()
            await self.db.execute(update(t).where(t.id == topic_id).values(studied_hash=scope.material.fingerprint(scope.sections), last_studied_at=now))
            await self.db.execute(update(t).where(t.id == topic_id, t.status == "not_started").values(status="in_progress"))
            await self.db.commit()
            log.info("lesson saved", extra={"topic_id": topic_id, "variant": data.variant, "tokens_in": usage.input_tokens, "tokens_out": usage.output_tokens})
            return _lesson_out(row, source, keys[deep])

    # ---- web resources --------------------------------------------------
    async def _web_status(self, user_id: int) -> tuple[bool, str | None]:
        settings = await UserRepository(self.db).get_settings(user_id)
        info = self.ai.registry.get(settings.preferred_provider).info
        if info.web_search:
            return True, None
        return False, f"Finding web resources works with OpenAI only. The terms of {info.name} don't allow an app to save and rearrange its search results."

    async def _list(self, user_id: int, *where) -> ResourceListOut:
        r = LearningResource
        rows = (await self.db.execute(select(r).where(r.user_id == user_id, *where).order_by(r.id))).scalars()
        available, message = await self._web_status(user_id)
        return ResourceListOut(items=[ResourceOut.model_validate(x) for x in rows], available=available, message=message)

    async def resources(self, user_id: int, topic_id: int) -> ResourceListOut:
        await load_topic(self.db, user_id, topic_id)
        return await self._list(user_id, LearningResource.topic_id == topic_id)

    async def saved_resources(self, user_id: int, collection_id: int) -> ResourceListOut:
        c = LearningCollection
        if (await self.db.execute(select(c.id).where(c.id == collection_id, c.user_id == user_id))).first() is None:
            raise NotFoundError("Collection not found.")
        return await self._list(user_id, LearningResource.collection_id == collection_id, LearningResource.saved.is_(True))

    async def find_resources(self, user_id: int, topic_id: int, wish: str | None) -> ResourceListOut:
        """Search the web. Sends the topic's title and objective, never text of the material."""
        topic = await load_topic(self.db, user_id, topic_id)
        collection = await self.db.get(LearningCollection, topic.collection_id)
        access: Access = await self.ai.access(user_id, collection)
        if not access.info.web_search:
            raise AppError((await self._web_status(user_id))[1], code="web_search_unavailable", status_code=409)
        level = await plan_level(self.db, topic.collection_id)
        wish = " ".join((wish or "").split())
        lines = [f"Topic: {topic.title}", f"Part of: {topic.module or collection.title}, from the material \"{collection.title}\""]
        if topic.objective:
            lines.append(f"Objective: {topic.objective}")
        lines.append(f"Level of the learner: {level}")
        if wish:
            lines.append(f"Wish of the learner: {wish}")
        title, collection_id = topic.title, collection.id
        result, _ = await self.ai.json(
            access, "resources", system=RESOURCE_SYSTEM, user="\n".join(lines), schema_name="resources", schema=RESOURCE_SCHEMA,
            max_output_tokens=4000, context="searching the web", web=True,
        )
        await self.db.commit()  # the search was paid for, whatever happens next

        # Only addresses the search really returned; the model can't add one from memory.
        real = {same_page(u): u for u in result.web_urls if is_plain_https(u)}
        found: dict[str, dict] = {}
        for item in result.data.get("resources") or []:
            key = same_page(str(item.get("url") or ""))
            if key in real and str(item.get("title") or "").strip() and len(found) < MAX_RESOURCES:
                found.setdefault(key, item)
        checks = await asyncio.gather(*(check_link(real[k], transport=self.link_transport) for k in found))

        r = LearningResource
        kept = (await self.db.execute(select(r.url).where(r.user_id == user_id, r.collection_id == collection_id, r.saved.is_(True)))).scalars()
        known = {same_page(u) for u in kept}
        await self.db.execute(delete(r).where(r.user_id == user_id, r.topic_id == topic_id, r.saved.is_(False)))
        for (key, item), check in zip(found.items(), checks):
            if check == "missing" or key in known:
                continue
            self.db.add(
                LearningResource(
                    user_id=user_id, collection_id=collection_id, topic_id=topic_id, topic_title=title, title=" ".join(str(item["title"]).split())[:300],
                    url=_without_tracking(real[key]), kind=item.get("kind") if item.get("kind") in RESOURCE_KINDS else "article",
                    level=item.get("level") if item.get("level") in LEVELS else "beginner", official=bool(item.get("official")), paid=bool(item.get("paid")),
                    why=" ".join(str(item.get("why") or "").split())[:600], link_ok=check == "ok",
                )
            )
        await self.db.commit()
        return await self.resources(user_id, topic_id)

    async def save_resource(self, user_id: int, resource_id: int, saved: bool) -> ResourceOut:
        r = LearningResource
        row = (await self.db.execute(select(r).where(r.id == resource_id, r.user_id == user_id))).scalar_one_or_none()
        if row is None:
            raise NotFoundError("Resource not found.")
        row.saved = saved
        await self.db.commit()
        await self.db.refresh(row)
        return ResourceOut.model_validate(row)


def _settings_key(level: str, model: str) -> str:
    return f"{COURSE_PROMPT_VERSION}|{level}|{model}"


def _without_tracking(url: str) -> str:
    base, _, query = url.partition("?")
    query, hash_mark, fragment = query.partition("#")
    query = "&".join(q for q in query.split("&") if q and not q.lower().startswith("utm_"))
    return base + (f"?{query}" if query else "") + hash_mark + fragment


def _earlier(saved: dict[str, LearningLesson]) -> str:
    if "lesson" not in saved:
        return ""
    data = json.loads(saved["lesson"].content_json)
    return f"{data.get('simple', '')}\n\n{data.get('example', '')}".strip()


def _lesson_out(r: LearningLesson, source: str, settings_key: str) -> LessonOut:
    return LessonOut(
        variant=r.variant, part=r.part, content=json.loads(r.content_json), citations=json.loads(r.citations_json),
        outdated="source" if r.source_hash != source else "settings" if r.settings_key != settings_key else None, created_at=r.created_at,
        usage=CallUsageOut(model=r.model, input_tokens=r.input_tokens, output_tokens=r.output_tokens, estimated_cost_usd=r.estimated_cost_usd),
    )


class _Cited:
    """Cleans the citations of several fields and remembers which passages were used."""

    def __init__(self, count: int):
        self.count = count
        self.used: set[int] = set()

    def __call__(self, value) -> str:
        text, used = clean_citations(str(value or "").strip(), self.count)
        self.used.update(used)
        return text


def _lesson_content(data: dict, count: int) -> tuple[dict | None, list[int]]:
    cite = _Cited(count)
    content: dict = {k: cite(data.get(k)) for k in LESSON_TEXTS}
    if not content["simple"] and not content["how_it_works"]:
        return None, []
    content["diagram"] = clean_diagram(data.get("diagram"))
    content["mistakes"] = [t for t in (cite(m) for m in data.get("mistakes") or []) if t][:6]
    content["takeaways"] = [t for t in (cite(m) for m in data.get("takeaways") or []) if t][:8]
    questions = []
    for q in data.get("questions") or []:
        options = [str(o).strip() for o in q.get("options") or []]
        answer = q.get("answer")
        if not str(q.get("question") or "").strip() or not 2 <= len(options) <= 6 or len(set(options)) != len(options) or answer not in range(len(options)):
            continue
        correct = options[answer]
        random.shuffle(options)  # models like to put the right answer in the same place
        questions.append({"question": cite(q["question"]), "options": options, "answer": options.index(correct), "why": cite(q.get("why"))})
    content["questions"] = questions[:5]
    return content, sorted(cite.used)


def _variant_content(data: dict, count: int) -> tuple[dict | None, list[int]]:
    cite = _Cited(count)
    text = cite(data.get("text"))
    if not text:
        return None, []
    return {"text": text, "diagram": clean_diagram(data.get("diagram"))}, sorted(cite.used)
