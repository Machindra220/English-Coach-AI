"""Ask AI about this material: retrieval, a small context, one answer with sources."""

import json
import logging
import secrets

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai_providers.base import ProviderError
from app.ai_providers.registry import ProviderRegistry
from app.core.config import Settings
from app.core.crypto import SecretBox
from app.core.errors import AppError, ConflictError, NotFoundError
from app.core.single_flight import one_at_a_time
from app.core.time import utcnow
from app.learning.prompts import (
    ANSWER_SCHEMA,
    DEEP_ADDITION,
    GOAL_ADDITION,
    SUMMARY_SCHEMA,
    SUMMARY_SYSTEM,
    TUTOR_SYSTEM,
    build_question_prompt,
    clean_citations,
)
from app.learning.retrieval import build_query, fuse, keyword_ranking, normalise, vector_ranking, within_budget
from app.learning.text_utils import estimate_tokens, excerpt, passage_label, sha256
from app.models import (
    LearningChunk,
    LearningCollection,
    LearningEmbedding,
    LearningMessage,
    LearningSection,
    LearningSession,
    LearningUsage,
)
from app.repositories.users import UserRepository
from app.schemas.learning import AskIn, AskOut, CallUsageOut, LearningMessageOut
from app.services.learning_ai import LearningAI
from app.services.learning_course import has_goal_topics, load_material, load_topic, topic_sections
from app.services.learning_usage import embedding_usage, text_usage
from app.services.provider_service import ProviderService

log = logging.getLogger("app.learning.tutor")

# Older messages are condensed once this many have left the recent window.
SUMMARISE_AFTER = 4

# (user, session, request id) -> (question, answer) of recent questions. Only needed for minutes, so memory is enough.
_answered: dict[tuple[int, int, str], tuple[int, int]] = {}


class LearningTutor:
    def __init__(self, db: AsyncSession, registry: ProviderRegistry, box: SecretBox, settings: Settings, runner):
        self.db = db
        self.registry = registry
        self.settings = settings
        self.runner = runner
        self.providers = ProviderService(db, registry, box)
        self.ai = LearningAI(db, registry, box)

    async def ask(self, user_id: int, session_id: int, data: AskIn) -> AskOut:
        """Answers a question. A request sent again after the connection dropped waits for, or gets, the first answer."""
        if data.request_id is None:
            return await self._ask(user_id, session_id, data)
        key = (user_id, session_id, data.request_id)
        async with one_at_a_time("ask", *key):
            if key in _answered and (saved := await self._saved(user_id, *_answered[key])) is not None:
                return saved
            out = await self._ask(user_id, session_id, data)
            _answered[key] = (out.question.id, out.answer.id)
            while len(_answered) > 500:
                _answered.pop(next(iter(_answered)))
            return out

    async def _saved(self, user_id: int, question_id: int, answer_id: int) -> AskOut | None:
        found = {
            m.id: m
            for m in (
                await self.db.execute(select(LearningMessage).where(LearningMessage.id.in_([question_id, answer_id]), LearningMessage.user_id == user_id))
            ).scalars()
        }
        if len(found) != 2:
            return None
        usage = (
            await self.db.execute(select(LearningUsage).where(LearningUsage.message_id == answer_id, LearningUsage.operation == "answer").limit(1))
        ).scalar_one_or_none()
        return AskOut(question=message_out(found[question_id], None), answer=message_out(found[answer_id], usage))

    async def _ask(self, user_id: int, session_id: int, data: AskIn) -> AskOut:
        session = (
            await self.db.execute(select(LearningSession).where(LearningSession.id == session_id, LearningSession.user_id == user_id))
        ).scalar_one_or_none()
        if session is None:
            raise NotFoundError("Learning session not found.")
        collection = await self.db.get(LearningCollection, session.collection_id)
        access = await self.ai.access(user_id, collection)
        provider_id = access.info.id
        has_text = (await self.db.execute(select(LearningChunk.id).where(LearningChunk.collection_id == collection.id).limit(1))).first() is not None
        # A roadmap for a goal has no material; the tutor then answers from general knowledge and says so.
        if not has_text and not await has_goal_topics(self.db, collection.id):
            raise ConflictError("There is no processed material here yet. Add a file or wait until processing has finished.", code="no_material")
        section = None
        if data.section_id is not None:
            section = (
                await self.db.execute(
                    select(LearningSection).where(
                        LearningSection.id == data.section_id, LearningSection.user_id == user_id, LearningSection.collection_id == collection.id
                    )
                )
            ).scalar_one_or_none()
            if section is None:
                raise NotFoundError("This section no longer exists. Choose another one from the outline.")
        topic = await load_topic(self.db, user_id, data.topic_id) if data.topic_id is not None else None
        if topic is not None and topic.collection_id != collection.id:
            raise NotFoundError("Topic not found.")
        api_key = await self.ai.key(access)

        recent = await self._recent(session.id)
        previous = next((m.content for m in reversed(recent) if m.role == "user"), None)
        query = build_query(data.question, previous)
        section_ids = None
        if data.scope == "section" or query.refers_to_current:
            if topic is not None and topic.scope is None:
                section_ids = (await load_material(self.db, user_id, collection.id)).expand(await topic_sections(self.db, topic.id))
            elif section is not None:
                section_ids = await self._with_subsections(section)

        chunks, search_usage = [], []
        if has_text:
            chunks, search_usage = await self._retrieve(user_id, collection, query.text, section_ids, provider_id, api_key)
        # Search usage is kept even if the answer fails: it was spent.
        for u in search_usage:
            self.db.add(u)
        await self.db.commit()

        prompt = build_question_prompt(
            collection=collection.title,
            passages=[(passage_label(c), c.text) for c in chunks],
            summary=session.summary,
            recent=self._trim(recent),
            viewing=topic.title if topic is not None else section.title if section is not None else None,
            question=data.question,
            boundary=f"passage-{secrets.token_hex(6)}",
        )
        result, usage = await self.ai.json(
            access,
            "answer",
            system=TUTOR_SYSTEM + ("" if has_text else GOAL_ADDITION) + (DEEP_ADDITION if data.deep else ""),
            user=prompt,
            schema_name="tutor_answer",
            schema=ANSWER_SCHEMA,
            max_output_tokens=6000 if data.deep else 3000,
            context="answering your question",
            deep=data.deep,
            session_id=session.id,
        )

        coverage = result.data.get("coverage") if result.data.get("coverage") in ("full", "partial", "none") else "partial"
        answer, cited = clean_citations(str(result.data.get("answer") or "").strip(), len(chunks))
        if not has_text:
            coverage = None
        general, _ = clean_citations(str(result.data.get("general_knowledge") or "").strip(), 0)
        question = LearningMessage(user_id=user_id, session_id=session.id, role="user", content=data.question, section_id=data.section_id, deep=data.deep)
        reply = LearningMessage(
            user_id=user_id, session_id=session.id, role="assistant", content=answer or general or "The material doesn't answer this.", section_id=data.section_id,
            deep=data.deep, coverage=coverage, general_knowledge=(general if answer else "") or None, passages_sent=len(chunks),
            sources_json=json.dumps(
                [{"number": n, "label": passage_label(chunks[n - 1]), "section_id": chunks[n - 1].section_id, "excerpt": excerpt(chunks[n - 1].text)} for n in cited]
            ),
        )
        self.db.add(question)
        await self.db.flush()  # question first, so ids keep the conversation order
        self.db.add(reply)
        await self.db.flush()
        usage.message_id = reply.id
        for u in search_usage:
            u.session_id, u.message_id = session.id, reply.id
        session.last_active_at = utcnow()
        if section is not None:
            session.current_section_id = section.id
        await self.db.commit()
        log.info(
            "question answered",
            extra={"session_id": session.id, "passages": len(chunks), "coverage": coverage, "tokens_in": result.input_tokens, "tokens_out": result.output_tokens},
        )
        await self._maybe_summarise(session)
        for m in (question, reply):
            await self.db.refresh(m)
        return AskOut(question=message_out(question, None), answer=message_out(reply, usage))

    # ---- retrieval ------------------------------------------------------
    async def _retrieve(
        self, user_id: int, collection: LearningCollection, question: str, section_ids: list[int] | None, provider_id: str, api_key: str
    ) -> tuple[list[LearningChunk], list[LearningUsage]]:
        s = self.settings
        usage: list[LearningUsage] = []
        by_words = await keyword_ranking(self.db, user_id, collection.id, question, section_ids)
        by_meaning: list[int] = []
        if collection.search_mode == "hybrid":
            vector, usage = await self._question_vector(user_id, collection.id, question, provider_id, api_key)
            if vector is not None:
                model = self.registry.get(provider_id).info.embedding_model
                by_meaning = await vector_ranking(self.db, user_id, collection.id, vector, model, s.learning_embedding_dimensions, section_ids)
        ids = fuse(by_meaning, by_words)
        if section_ids is not None:
            # "Explain this" has no useful search words: read the section from its start.
            in_order = (
                await self.db.execute(
                    select(LearningChunk.id)
                    .where(LearningChunk.section_id.in_(section_ids), LearningChunk.user_id == user_id)
                    .order_by(LearningChunk.position)
                    .limit(200)
                )
            ).scalars()
            ids = (ids if by_words else []) + [i for i in in_order if not by_words or i not in set(ids)]
        ids = ids[:60]
        rows = {
            c.id: c
            for c in (
                await self.db.execute(
                    select(LearningChunk).where(LearningChunk.id.in_(ids), LearningChunk.user_id == user_id, LearningChunk.collection_id == collection.id)
                )
            ).scalars()
        }
        chosen = within_budget([rows[i] for i in ids if i in rows], s.learning_max_passages, s.learning_passage_token_budget)
        # Reading order makes neighbouring passages easier to follow.
        return sorted(chosen, key=lambda c: (c.source_id, c.section_id, c.position)), usage

    async def _question_vector(self, user_id: int, collection_id: int, question: str, provider_id: str, api_key: str):
        """The question's search vector, reused when the same question was asked before. None: use keyword search only."""
        model, dims = self.registry.get(provider_id).info.embedding_model, self.settings.learning_embedding_dimensions
        mine = (LearningEmbedding.user_id == user_id, LearningEmbedding.model == model, LearningEmbedding.dimensions == dims)
        indexed = select(LearningChunk.id).join(LearningEmbedding, LearningEmbedding.text_hash == LearningChunk.text_hash)
        if not (await self.db.execute(indexed.where(*mine, LearningChunk.collection_id == collection_id).limit(1))).first():
            return None, []
        text_hash = sha256(f"question\n{question}")
        cached = (await self.db.execute(select(LearningEmbedding.vector).where(*mine, LearningEmbedding.text_hash == text_hash))).scalar_one_or_none()
        if cached is not None:
            return cached, []
        try:
            result = await self.registry.text(provider_id).embed(api_key, model=model, texts=[question[:8000]], dimensions=dims, purpose="query")
        except ProviderError as exc:
            log.warning("question embedding failed, using keyword search", extra={"code": exc.code})
            return None, []
        vector = normalise(result.vectors[0])
        if len(vector) != dims * 4:
            return None, []
        self.db.add(LearningEmbedding(user_id=user_id, model=model, dimensions=dims, text_hash=text_hash, vector=vector))
        return vector, [embedding_usage(user_id, "search", provider_id, model, result, collection_id=collection_id)]

    async def _with_subsections(self, section: LearningSection) -> list[int]:
        rows = (
            await self.db.execute(
                select(LearningSection.id, LearningSection.level)
                .where(LearningSection.document_id == section.document_id, LearningSection.position > section.position)
                .order_by(LearningSection.position)
            )
        ).all()
        ids = [section.id]
        for sid, level in rows:
            if level <= section.level:
                break
            ids.append(sid)
        return ids

    # ---- conversation memory --------------------------------------------
    async def _recent(self, session_id: int) -> list[LearningMessage]:
        rows = (
            await self.db.execute(
                select(LearningMessage).where(LearningMessage.session_id == session_id).order_by(LearningMessage.id.desc()).limit(self.settings.learning_recent_messages)
            )
        ).scalars()
        return list(rows)[::-1]

    def _trim(self, messages: list[LearningMessage]) -> list[tuple[str, str]]:
        """Newest first until the budget is used; long answers are shortened."""
        out: list[tuple[str, str]] = []
        left = self.settings.learning_history_token_budget
        for m in reversed(messages):
            body = m.content if len(m.content) <= 900 else m.content[:900].rsplit(" ", 1)[0] + " …"
            cost = estimate_tokens(body)
            if cost > left:
                break
            out.append((m.role, body))
            left -= cost
        return out[::-1]

    async def _older(self, session: LearningSession) -> list[LearningMessage]:
        """Messages that left the recent window and are not in the notes yet."""
        rows = (
            await self.db.execute(
                select(LearningMessage)
                .where(LearningMessage.session_id == session.id, LearningMessage.id > session.summarized_through_id)
                .order_by(LearningMessage.id)
            )
        ).scalars()
        messages = list(rows)
        return messages[: max(0, len(messages) - self.settings.learning_recent_messages)]

    async def _maybe_summarise(self, session: LearningSession) -> None:
        waiting = (
            await self.db.execute(
                select(func.count()).select_from(LearningMessage).where(LearningMessage.session_id == session.id, LearningMessage.id > session.summarized_through_id)
            )
        ).scalar_one()
        if waiting - self.settings.learning_recent_messages >= SUMMARISE_AFTER:
            self.runner.enqueue("summary", session.id)

    async def summarise(self, session_id: int) -> None:
        """Background job: fold older messages into short notes, with the low-cost model."""
        session = await self.db.get(LearningSession, session_id)
        if session is None:
            return
        older = await self._older(session)
        if len(older) < SUMMARISE_AFTER:
            return
        user_id = session.user_id
        collection = await self.db.get(LearningCollection, session.collection_id)
        settings = await UserRepository(self.db).get_settings(user_id)
        provider_id = collection.consent_provider
        if provider_id is None or settings is None or settings.preferred_provider != provider_id:
            return
        model = self.registry.get(provider_id).info.feedback_model or settings.analysis_model
        refs = {"collection_id": collection.id, "session_id": session.id}
        transcript = "\n".join(f"{'Learner' if m.role == 'user' else 'Tutor'}: {m.content[:900]}" for m in older)
        try:
            api_key = await self.providers.get_api_key(user_id, provider_id)
            result = await self.registry.text(provider_id).generate_json(
                api_key, model=model, system=SUMMARY_SYSTEM, user=f"Earlier notes:\n{session.summary or '(none)'}\n\nNew messages:\n{transcript}",
                schema_name="conversation_notes", schema=SUMMARY_SCHEMA, max_output_tokens=1500, context="making conversation notes", effort="none",
            )
        except (ProviderError, AppError) as exc:
            # Not essential: recent messages are still sent. Tried again after the next question.
            used = getattr(exc, "usage", None)
            if used is not None:
                self.db.add(text_usage(user_id, "summary", provider_id, model, used, succeeded=False, **refs))
                await self.db.commit()
            log.warning("conversation notes failed", extra={"session_id": session_id, "code": exc.code})
            return
        session.summary = str(result.data.get("notes") or "").strip()[:2000] or session.summary
        session.summarized_through_id = older[-1].id
        self.db.add(text_usage(user_id, "summary", provider_id, model, result, **refs))
        await self.db.commit()


def message_out(m: LearningMessage, usage: LearningUsage | None) -> LearningMessageOut:
    return LearningMessageOut(
        id=m.id, role=m.role, content=m.content, section_id=m.section_id, deep=m.deep, citations=json.loads(m.sources_json or "[]"),
        general_knowledge=m.general_knowledge, coverage=m.coverage, passages_sent=m.passages_sent, created_at=m.created_at,
        usage=CallUsageOut(
            model=usage.model, input_tokens=usage.input_tokens, output_tokens=usage.output_tokens, estimated_cost_usd=usage.estimated_cost_usd
        )
        if usage is not None
        else None,
    )
