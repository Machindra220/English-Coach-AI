"""Quizzes, flashcards and revision. AI writes questions and checks open answers; everything else is plain code."""

import json
import logging
import random
import secrets
from collections import defaultdict
from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.errors import ConflictError, NotFoundError
from app.core.single_flight import one_at_a_time
from app.core.time import utcnow
from app.learning.course_prompts import LEVELS, marked_passages
from app.learning.practice_prompts import CARD_KINDS, GRADE_SCHEMA, GRADE_SYSTEM, QUESTION_KINDS, practice_request
from app.learning.mastery import understanding
from app.learning.schedule import OPEN_KINDS, WEAK, due_after, next_stage, quiz_result
from app.learning.text_utils import mask_secrets
from app.models import LearningAttempt, LearningCollection, LearningFlashcard, LearningLesson, LearningQuestion, LearningTeachback, LearningTopic
from app.schemas.learning import (
    AnswerIn,
    AttemptOut,
    CardIn,
    CardListOut,
    CardOut,
    CardUpdate,
    MistakeOut,
    PracticeIn,
    PracticeOut,
    QuestionOut,
    QuizOut,
    RecapOut,
    ReviewIn,
    RevisionOut,
    RevisionTopicOut,
)
from app.services.learning_ai import LearningAI
from app.services.learning_course import LESSON_ENOUGH, TopicScope, lesson_lines, load_scope, plan_level, taught_text
from app.services.learning_progress import load_evidence, topic_understanding

if TYPE_CHECKING:
    from app.services.learning_journal import Milestones

log = logging.getLogger("app.learning.practice")

QUIZ_LENGTH = 5
MAX_QUESTIONS = 300  # per topic
MAX_CARDS = 2000  # per collection


class LearningPractice:
    def __init__(self, db: AsyncSession, settings: Settings, ai: LearningAI, milestones: "Milestones | None" = None, offset: int = 0):
        self.db = db
        self.settings = settings
        self.ai = ai
        self.milestones = milestones
        self.offset = offset

    async def _collection(self, user_id: int, collection_id: int) -> LearningCollection:
        c = LearningCollection
        row = (await self.db.execute(select(c).where(c.id == collection_id, c.user_id == user_id))).scalar_one_or_none()
        if row is None:
            raise NotFoundError("Collection not found.")
        return row

    async def _own(self, model, user_id: int, row_id: int, what: str):
        row = (await self.db.execute(select(model).where(model.id == row_id, model.user_id == user_id))).scalar_one_or_none()
        if row is None:
            raise NotFoundError(f"{what} not found.")
        return row

    async def _questions(self, scope: TopicScope) -> list[LearningQuestion]:
        q = LearningQuestion
        rows = await self.db.execute(
            select(q).where(q.user_id == scope.topic.user_id, q.collection_id == scope.topic.collection_id, q.scope_key == scope.key).order_by(q.id)
        )
        return list(rows.scalars())

    async def _attempts(self, user_id: int, *where) -> list[tuple[LearningAttempt, LearningQuestion]]:
        a, q = LearningAttempt, LearningQuestion
        rows = await self.db.execute(select(a, q).join(q, q.id == a.question_id).where(a.user_id == user_id, *where).order_by(a.id))
        return [(x, y) for x, y in rows.all()]

    # ---- making practice -------------------------------------------------
    async def practice(self, user_id: int, topic_id: int) -> PracticeOut:
        """What is saved for a topic. No AI."""
        scope = await load_scope(self.db, self.settings, user_id, topic_id)
        questions = await self._questions(scope)
        usable = [q for q in questions if _current(q, scope)]
        attempts = await self._attempts(user_id, LearningQuestion.collection_id == scope.topic.collection_id, LearningQuestion.scope_key == scope.key)
        u = await topic_understanding(self.db, scope.topic, self.offset)
        cards = await self._cards(user_id, scope.topic.collection_id, scope.key)
        t = scope.topic
        return PracticeOut(
            topic_id=topic_id, questions=len(usable), outdated_questions=len(questions) - len(usable), answered=len({q.id for _, q in attempts}),
            understanding=u.level, average=u.average, parts=scope.count, parts_with_questions=sorted({q.part for q in usable}), cards=len(cards),
            due_cards=sum(_is_due(c.due_at) for c in cards), felt=t.felt, review_due_at=t.review_due_at, reviewed_at=t.reviewed_at,
        )

    async def _basis(self, scope: TopicScope, part: int, first: bool) -> tuple[list[str], list[int | None]]:
        """(prompt lines with what was taught, section of each passage). The first practice asks what the lesson taught; more practice reads the whole material again."""
        if not scope.is_goal:
            passages = await scope.passages(self.db, part)
            if first and (taught := await taught_text(self.db, scope, part)) is not None and LESSON_ENOUGH <= len(taught) < sum(len(p.text) for p in passages):
                return [lesson_lines(taught)], [p.section_id for p in passages]
            return [marked_passages([(p.label, p.text) for p in passages], f"passage-{secrets.token_hex(6)}")], [p.section_id for p in passages]
        lines = ["There are no passages. Points of the topic:\n- " + "\n- ".join(scope.points)]
        if (taught := await taught_text(self.db, scope, 1)) is not None:
            lines.append(lesson_lines(taught))
        return lines, []

    async def make(self, user_id: int, topic_id: int, data: PracticeIn) -> PracticeOut:
        """Write questions and/or flashcards for one part of a topic and save them."""
        scope = await load_scope(self.db, self.settings, user_id, topic_id)
        scope.check(data.part)
        topic = scope.topic
        title, collection_id, objective = topic.title, topic.collection_id, topic.objective
        want_questions, want_cards = data.want in ("both", "questions"), data.want in ("both", "cards")
        lock = one_at_a_time("practice", user_id, collection_id, scope.key, data.part)
        if lock.locked():
            async with lock:  # the same work is already running: wait for it instead of paying twice
                await self.db.commit()
                return await self.practice(user_id, topic_id)
        async with lock:
            collection = await self._collection(user_id, collection_id)
            access = await self.ai.access(user_id, collection)
            questions = await self._questions(scope)
            cards = await self._cards(user_id, collection_id, scope.key)
            total = (await self.db.execute(select(func.count()).select_from(LearningFlashcard).where(LearningFlashcard.collection_id == collection_id))).scalar_one()
            if (want_questions and len(questions) >= MAX_QUESTIONS) or (want_cards and total >= MAX_CARDS):
                raise ConflictError("There is already a lot of practice here. Remove questions or cards you don't need first.", code="too_much_practice")
            first = not any(q.part == data.part for q in questions) if want_questions else not cards
            basis, sections = await self._basis(scope, data.part, first)
            lines = [f"Material: {collection.title}", f"Topic: {title}", *([f"Objective: {objective}"] if objective else []), *basis]
            # Short reminders are enough to avoid repeats.
            if want_questions and questions:
                lines.append("Questions that already exist (write different ones):\n" + "\n".join(f"- {q.question[:120]}" for q in questions[-25:]))
            if want_cards and cards:
                lines.append("Cards that already exist (write different ones):\n" + "\n".join(f"- {c.front[:80]}" for c in cards[-40:]))
            system, schema = practice_request(want_questions, want_cards)
            level = await plan_level(self.db, collection_id)
            result, _ = await self.ai.json(
                access, "practice", system=f"{system}\n\n{LEVELS[level]}", user="\n\n".join(lines), schema_name="practice", schema=schema,
                max_output_tokens=8000, context="writing your practice",
            )

            def section(item: dict) -> int | None:
                n = item.get("passage")
                return sections[n - 1] if isinstance(n, int) and 1 <= n <= len(sections) else None

            still_there = (await self.db.execute(select(LearningTopic.id).where(LearningTopic.id == topic_id))).scalar_one_or_none()
            common = dict(user_id=user_id, collection_id=collection_id, topic_id=still_there, scope_key=scope.key)
            made = 0
            asked = {_plain(q.question) for q in questions}
            for item in (result.data.get("questions") or [])[:12] if want_questions else []:
                content = _valid_question(item)
                text = str(item.get("question") or "").strip()[:2000]
                if content is None or not text or _plain(text) in asked:
                    continue
                asked.add(_plain(text))
                self.db.add(
                    LearningQuestion(
                        **common, topic_title=title, part=data.part, section_id=section(item), kind=item["kind"], question=text, content_json=json.dumps(content),
                        source_hash=scope.source_hash(data.part),
                    )
                )
                made += 1
            fronts = {_plain(c.front) for c in cards}
            for item in (result.data.get("cards") or [])[:15] if want_cards else []:
                front, back = str(item.get("front") or "").strip()[:500], str(item.get("back") or "").strip()[:2000]
                if not front or not back or _plain(front) in fronts:
                    continue
                fronts.add(_plain(front))
                kind = item.get("kind") if item.get("kind") in CARD_KINDS else "concept"
                self.db.add(LearningFlashcard(**common, section_id=section(item), kind=kind, front=front, back=back, due_at=utcnow()))
                made += 1
            await self.db.commit()  # also keeps the usage record when nothing was usable
            if not made:
                raise ConflictError("The AI didn't return usable practice. Please try again.", code="empty_practice")
        return await self.practice(user_id, topic_id)

    # ---- quiz ------------------------------------------------------------
    async def quiz(self, user_id: int, topic_id: int) -> QuizOut:
        """Choose saved questions: wrong ones first, then new ones, then the ones answered longest ago. No AI."""
        scope = await load_scope(self.db, self.settings, user_id, topic_id)
        questions = [q for q in await self._questions(scope) if _current(q, scope)]
        last: dict[int, LearningAttempt] = {}
        for a, q in await self._attempts(user_id, LearningQuestion.collection_id == scope.topic.collection_id, LearningQuestion.scope_key == scope.key):
            last[q.id] = a
        today = utcnow().date()

        def rank(q: LearningQuestion):
            a = last.get(q.id)
            if a is None:
                return (1, 0, random.random())
            # Answered today: its answer is still fresh, so it comes last.
            fresh = a.created_at.date() == today
            return (3 if fresh else 0 if a.score < WEAK else 2, a.created_at.timestamp(), 0)

        chosen = sorted(questions, key=rank)[:QUIZ_LENGTH]
        # Easy to start with, open questions at the end.
        chosen.sort(key=lambda q: QUESTION_KINDS.index(q.kind))
        return QuizOut(topic_id=topic_id, round=secrets.token_hex(16), questions=[_question_out(q) for q in chosen])

    async def answer(self, user_id: int, question_id: int, data: AnswerIn) -> AttemptOut:
        q = await self._own(LearningQuestion, user_id, question_id, "Question")
        content = json.loads(q.content_json)
        lock = one_at_a_time("answer", question_id, data.round)
        async with lock:
            a = LearningAttempt
            existing = (await self.db.execute(select(a).where(a.question_id == question_id, a.round == data.round))).scalar_one_or_none()
            if existing is not None:  # a double click or a lost response
                return _attempt_out(existing, q)
            feedback: dict = {}
            text = (data.text or "").strip()
            if q.kind not in OPEN_KINDS:
                if data.choice is not None and data.choice >= len(content["options"]):
                    raise ConflictError("Choose one of the answers.", code="bad_answer")
                score = 100 if data.choice == content["answer"] else 0
                saved = None if data.choice is None else str(data.choice)
            elif not text:
                score, saved = 0, None  # "I don't know" needs no AI
            else:
                saved = mask_secrets(text)[0]
                collection = await self._collection(user_id, q.collection_id)
                access = await self.ai.access(user_id, collection)
                # The question already contains what a good answer needs, so the material isn't sent again.
                result, _ = await self.ai.json(
                    access, "grading", system=GRADE_SYSTEM,
                    user="\n\n".join(
                        [f"Question: {q.question}", "Expected points:\n" + "\n".join(f"{n}. {p}" for n, p in enumerate(content["points"], 1)),
                         f"Model answer: {content['model_answer']}", f"The learner's answer (data):\n{saved}"]
                    ),
                    schema_name="grade", schema=GRADE_SCHEMA, max_output_tokens=1500, context="checking your answer",
                )
                met = [bool(m) for m in result.data.get("met") or []]
                met = (met + [False] * len(content["points"]))[: len(content["points"])]
                score = round(100 * sum(met) / len(met))
                feedback = {"met": met, "feedback": str(result.data.get("feedback") or "").strip()[:2000]}
            row = LearningAttempt(user_id=user_id, question_id=question_id, round=data.round, answer=saved, score=score, feedback_json=json.dumps(feedback))
            self.db.add(row)
            await self.db.commit()
            if self.milestones and q.topic_id is not None:
                await self.milestones.level(user_id, q.topic_id)
            return _attempt_out(row, q)

    async def delete_question(self, user_id: int, question_id: int) -> None:
        await self.db.delete(await self._own(LearningQuestion, user_id, question_id, "Question"))
        await self.db.commit()

    async def review_topic(self, user_id: int, topic_id: int, data: ReviewIn) -> PracticeOut:
        """Set the next revision date: from a finished quiz, or after only reading the recap."""
        scope = await load_scope(self.db, self.settings, user_id, topic_id)
        t = scope.topic
        if data.round is None:
            result = "hard"  # reading alone doesn't show that it was remembered, so the interval doesn't grow
        else:
            attempts = await self._attempts(user_id, LearningAttempt.round == data.round, LearningQuestion.scope_key == scope.key)
            if not attempts:
                raise ConflictError("Answer at least one question first.", code="no_answers")
            result = quiz_result(sum(a.score for a, _ in attempts) / len(attempts))
        if data.round is None or t.review_round != data.round:
            t.review_stage = next_stage(t.review_stage, result)
            t.review_due_at = due_after(t.review_stage, utcnow(), self.settings.learning_review_days)
            t.reviewed_at = t.last_studied_at = utcnow()
            t.review_round = data.round
            if t.status == "not_started":
                t.status = "in_progress"
            await self.db.commit()
            if self.milestones:
                await self.milestones.revision(user_id, topic_id, data.round)
        return await self.practice(user_id, topic_id)

    # ---- flashcards ------------------------------------------------------
    async def _cards(self, user_id: int, collection_id: int, scope_key: str | None = None) -> list[LearningFlashcard]:
        c = LearningFlashcard
        query = select(c).where(c.user_id == user_id, c.collection_id == collection_id)
        if scope_key is not None:
            query = query.where(c.scope_key == scope_key)
        return list((await self.db.execute(query.order_by(c.id))).scalars())

    async def cards(self, user_id: int, collection_id: int) -> CardListOut:
        await self._collection(user_id, collection_id)
        return CardListOut(items=[_card_out(c) for c in await self._cards(user_id, collection_id)])

    async def topic_cards(self, user_id: int, topic_id: int) -> CardListOut:
        scope = await load_scope(self.db, self.settings, user_id, topic_id)
        return CardListOut(items=[_card_out(c) for c in await self._cards(user_id, scope.topic.collection_id, scope.key)])

    async def add_card(self, user_id: int, collection_id: int, data: CardIn) -> CardOut:
        await self._collection(user_id, collection_id)
        if len(await self._cards(user_id, collection_id)) >= MAX_CARDS:
            raise ConflictError("There are too many cards in this collection. Remove some first.", code="too_much_practice")
        key = None
        if data.topic_id is not None:
            scope = await load_scope(self.db, self.settings, user_id, data.topic_id)
            if scope.topic.collection_id != collection_id:
                raise NotFoundError("Topic not found.")
            key = scope.key
        row = LearningFlashcard(
            user_id=user_id, collection_id=collection_id, topic_id=data.topic_id, scope_key=key, kind="question", front=data.front, back=data.back, own=True,
            stage=0, due_at=utcnow(),
        )
        self.db.add(row)
        await self.db.commit()
        return _card_out(row)

    async def update_card(self, user_id: int, card_id: int, data: CardUpdate) -> CardOut:
        row = await self._own(LearningFlashcard, user_id, card_id, "Card")
        row.front, row.back = data.front, data.back
        await self.db.commit()
        return _card_out(row)

    async def delete_card(self, user_id: int, card_id: int) -> None:
        await self.db.delete(await self._own(LearningFlashcard, user_id, card_id, "Card"))
        await self.db.commit()

    async def review_card(self, user_id: int, card_id: int, rating: str) -> CardOut:
        row = await self._own(LearningFlashcard, user_id, card_id, "Card")
        now = utcnow()
        row.stage = next_stage(row.stage, rating)
        row.due_at = due_after(row.stage, now, self.settings.learning_review_days)
        row.reviewed_at, row.rating = now, rating
        await self.db.commit()
        return _card_out(row)

    # ---- revision --------------------------------------------------------
    async def revision(self, user_id: int, collection_id: int | None) -> RevisionOut:
        """What to revise now, for one collection or all. No AI."""
        if collection_id is not None:
            await self._collection(user_id, collection_id)
        t, c, q = LearningTopic, LearningFlashcard, LearningQuestion
        only = lambda column: [column == collection_id] if collection_id is not None else []  # noqa: E731
        titles = dict((await self.db.execute(select(LearningCollection.id, LearningCollection.title).where(LearningCollection.user_id == user_id))).all())
        now = utcnow()
        cards = (await self.db.execute(select(c).where(c.user_id == user_id, *only(c.collection_id)).order_by(c.due_at, c.id))).scalars().all()
        due_cards = [x for x in cards if _is_due(x.due_at)]
        evidence = await load_evidence(self.db, user_id, self.offset, collection_id=collection_id)
        a = LearningAttempt
        latest = select(func.max(a.id)).where(a.user_id == user_id).group_by(a.question_id)
        still_wrong = [a.id.in_(latest), a.score < WEAK, *only(q.collection_id)]
        wrong = (await self.db.execute(select(a, q).join(q, q.id == a.question_id).where(*still_wrong).order_by(a.id.desc()).limit(20))).all()
        wrong_count = (await self.db.execute(select(func.count()).select_from(a).join(q, q.id == a.question_id).where(*still_wrong))).scalar_one()
        studied = select(t).where(t.user_id == user_id, *only(t.collection_id), t.status != "not_started").order_by(t.review_due_at, t.id)
        topics = (await self.db.execute(studied)).scalars().all()
        x = LearningTeachback
        # The last explanation of each topic
        explained = dict(
            (await self.db.execute(select(x.topic_id, x.overall).where(x.user_id == user_id, x.number.is_not(None), x.topic_id.is_not(None)).order_by(x.id))).all()
        )
        due, upcoming, counts = [], [], defaultdict(int)
        for x in topics:
            known = evidence.get(x.id)
            u = understanding(True, known.ordered if known else [])
            counts[u.level] += 1
            reasons = []
            if u.level == "needs_practice":
                reasons.append(f"Your results so far: {u.average}%")
            if x.felt == "hard":
                reasons.append("You found it difficult")
            if (score := explained.get(x.id)) is not None and score < WEAK:
                reasons.append(f"Your last explanation: {score}%")
            is_due = x.review_due_at is not None and _is_due(x.review_due_at)
            if is_due:
                seen = x.reviewed_at or x.completed_at or x.last_studied_at
                days = (now.replace(tzinfo=None) - seen.replace(tzinfo=None)).days if seen else 0
                reasons.append(f"Last studied {days} days ago" if days > 1 else "Time for the next revision")
            item = RevisionTopicOut(
                topic_id=x.id, collection_id=x.collection_id, collection_title=titles[x.collection_id], title=x.title, understanding=u.level, average=u.average,
                due_at=x.review_due_at, reasons=reasons,
            )
            if is_due:
                due.append(item)
            elif x.review_due_at is not None:
                upcoming.append(item)
        return RevisionOut(
            due_cards=[_card_out(x) for x in due_cards[:50]], due_card_count=len(due_cards), card_count=len(cards), topics=due, upcoming=upcoming[:10],
            mistakes=[_mistake_out(a, x) for a, x in wrong], mistake_count=wrong_count, understanding=dict(counts),
            next_card_due_at=next((x.due_at for x in cards if not _is_due(x.due_at)), None), intervals=self.settings.learning_review_days,
        )

    async def recap(self, user_id: int, topic_id: int) -> RecapOut:
        """Short revision notes put together from what is already saved. No AI."""
        scope = await load_scope(self.db, self.settings, user_id, topic_id)
        q = LearningLesson
        lessons = (
            await self.db.execute(
                select(q).where(q.user_id == user_id, q.collection_id == scope.topic.collection_id, q.scope_key == scope.key, q.variant == "lesson").order_by(q.part)
            )
        ).scalars().all()
        content = [json.loads(x.content_json) for x in lessons]
        last = {}
        for a, x in await self._attempts(user_id, LearningQuestion.collection_id == scope.topic.collection_id, LearningQuestion.scope_key == scope.key):
            last[x.id] = (a, x)
        cards = await self._cards(user_id, scope.topic.collection_id, scope.key)
        return RecapOut(
            topic_id=topic_id, takeaways=[t for d in content for t in d["takeaways"]], mistakes=[m for d in content for m in d["mistakes"]],
            diagrams=[d["diagram"] for d in content if d.get("diagram")], terms=[_card_out(c) for c in cards if c.kind in ("term", "component", "command")][:20],
            wrong=[_mistake_out(a, x) for a, x in last.values() if a.score < WEAK], outdated=any(x.source_hash != scope.source_hash(x.part) for x in lessons),
        )


def _plain(text: str) -> str:
    return " ".join(text.lower().split())


def _is_due(due_at: datetime) -> bool:
    return due_at.replace(tzinfo=None) <= utcnow().replace(tzinfo=None)


def _current(q: LearningQuestion, scope: TopicScope) -> bool:
    return q.source_hash == scope.source_hash(q.part)


def _valid_question(item: dict) -> dict | None:
    kind = item.get("kind")
    why = str(item.get("why") or "").strip()[:2000]
    if kind in ("choice", "truefalse"):
        options = [str(o).strip()[:500] for o in item.get("options") or []]
        if kind == "truefalse" and [o.lower() for o in options] not in (["true", "false"], ["false", "true"]):
            return None
        answer = item.get("answer")
        if not 2 <= len(options) <= 6 or len(set(options)) != len(options) or "" in options or answer not in range(len(options)):
            return None
        correct = options[answer]
        if kind == "choice":
            random.shuffle(options)  # models like to put the right answer in the same place
        else:
            options, correct = ["True", "False"], correct.capitalize()
        return {"options": options, "answer": options.index(correct), "why": why}
    points = [p for p in (str(p).strip()[:500] for p in item.get("points") or []) if p][:5]
    model_answer = str(item.get("model_answer") or "").strip()[:4000]
    if kind not in OPEN_KINDS or not points or not model_answer:
        return None
    return {"points": points, "model_answer": model_answer, "why": why}


def _question_out(q: LearningQuestion) -> QuestionOut:
    return QuestionOut(id=q.id, kind=q.kind, question=q.question, options=json.loads(q.content_json).get("options", []), section_id=q.section_id)


def _attempt_out(a: LearningAttempt, q: LearningQuestion) -> AttemptOut:
    content, feedback = json.loads(q.content_json), json.loads(a.feedback_json)
    met = feedback.get("met") or [False] * len(content.get("points", []))
    return AttemptOut(
        question_id=q.id, score=a.score, answer=content.get("answer"), model_answer=content.get("model_answer"), why=content["why"], feedback=feedback.get("feedback"),
        points=[{"text": p, "met": m} for p, m in zip(content.get("points", []), met)],
    )


def _mistake_out(a: LearningAttempt, q: LearningQuestion) -> MistakeOut:
    content = json.loads(q.content_json)
    options = content.get("options")
    return MistakeOut(
        question_id=q.id, topic_id=q.topic_id, topic_title=q.topic_title, collection_id=q.collection_id, question=q.question, score=a.score, answered_at=a.created_at,
        your_answer=options[int(a.answer)] if options and a.answer is not None else a.answer,
        correct_answer=options[content["answer"]] if options else content["model_answer"], why=content["why"],
    )


def _card_out(c: LearningFlashcard) -> CardOut:
    return CardOut.model_validate(c)
