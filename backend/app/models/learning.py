"""AI Learning Studio: material, its searchable index, tutor conversations and AI usage.

Every table carries user_id, and every query filters on it. The keyword index
(learning_chunks_fts, SQLite FTS5) is created in migration 0009 and kept in step by triggers.
"""

from datetime import date, datetime

from sqlalchemy import Boolean, CheckConstraint, Date, DateTime, Float, ForeignKey, Index, Integer, LargeBinary, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TimestampMixin


def _user() -> Mapped[int]:
    return mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False)


class LearningCollection(TimestampMixin, Base):
    """A course: one or more sources studied together."""

    __tablename__ = "learning_collections"
    __table_args__ = (Index("ix_learning_collections_user", "user_id"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = _user()
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str | None] = mapped_column(String(1000))
    # hybrid: keyword search + embeddings | keyword: keyword search only (full text is never sent to the provider)
    search_mode: Mapped[str] = mapped_column(String(20), nullable=False, default="hybrid")
    # The provider the user agreed to send this material to. A different provider needs a new agreement.
    consent_provider: Mapped[str | None] = mapped_column(String(30))
    consent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class LearningSource(TimestampMixin, Base):
    """One uploaded file or one GitHub repository."""

    __tablename__ = "learning_sources"
    __table_args__ = (Index("ix_learning_sources_user_collection", "user_id", "collection_id"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = _user()
    collection_id: Mapped[int] = mapped_column(ForeignKey("learning_collections.id", ondelete="CASCADE"), nullable=False, index=True)
    kind: Mapped[str] = mapped_column(String(20), nullable=False)  # file | github
    title: Mapped[str] = mapped_column(String(300), nullable=False)
    # pending -> processing -> ready | no_text (scanned) | failed
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="pending", index=True)
    progress: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    error_message: Mapped[str | None] = mapped_column(String(500))
    notes_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
    # Increases whenever the content changes.
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    processed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # none (keyword only / no consent yet) | pending | ready | failed
    embedding_status: Mapped[str] = mapped_column(String(20), nullable=False, default="none")
    embedding_error: Mapped[str | None] = mapped_column(String(500))

    # Uploaded file
    extension: Mapped[str | None] = mapped_column(String(10))
    stored_name: Mapped[str | None] = mapped_column(String(80))
    content_hash: Mapped[str | None] = mapped_column(String(64))
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

    # GitHub repository
    repo_url: Mapped[str | None] = mapped_column(String(300))
    repo_owner: Mapped[str | None] = mapped_column(String(100))
    repo_name: Mapped[str | None] = mapped_column(String(100))
    branch: Mapped[str | None] = mapped_column(String(250))
    commit_sha: Mapped[str | None] = mapped_column(String(64))
    # The commit a running refresh is moving to; commit_sha changes only when that succeeds.
    pending_commit_sha: Mapped[str | None] = mapped_column(String(64))
    selected_paths_json: Mapped[str | None] = mapped_column(Text)


class LearningDocument(TimestampMixin, Base):
    """One file inside a source (an upload has exactly one)."""

    __tablename__ = "learning_documents"
    __table_args__ = (UniqueConstraint("source_id", "path", name="uq_learning_documents_source_path"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = _user()
    source_id: Mapped[int] = mapped_column(ForeignKey("learning_sources.id", ondelete="CASCADE"), nullable=False)
    path: Mapped[str] = mapped_column(String(600), nullable=False)
    title: Mapped[str] = mapped_column(String(300), nullable=False)
    kind: Mapped[str] = mapped_column(String(20), nullable=False)
    # SHA-256 of the upload, or the Git blob id. Unchanged files are not read again.
    content_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    position: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    page_count: Mapped[int | None] = mapped_column(Integer)


class LearningSection(TimestampMixin, Base):
    """A chapter, heading, slide, page range or code block in the outline."""

    __tablename__ = "learning_sections"
    __table_args__ = (UniqueConstraint("document_id", "key", name="uq_learning_sections_document_key"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = _user()
    collection_id: Mapped[int] = mapped_column(ForeignKey("learning_collections.id", ondelete="CASCADE"), nullable=False, index=True)
    source_id: Mapped[int] = mapped_column(ForeignKey("learning_sources.id", ondelete="CASCADE"), nullable=False, index=True)
    document_id: Mapped[int] = mapped_column(ForeignKey("learning_documents.id", ondelete="CASCADE"), nullable=False)
    # Hash of the heading path. Lets a refresh update a section in place, so its id (and progress) survives.
    key: Mapped[str] = mapped_column(String(64), nullable=False)
    level: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    title: Mapped[str] = mapped_column(String(300), nullable=False)
    position: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    page_start: Mapped[int | None] = mapped_column(Integer)
    page_end: Mapped[int | None] = mapped_column(Integer)
    line_start: Mapped[int | None] = mapped_column(Integer)
    line_end: Mapped[int | None] = mapped_column(Integer)
    content: Mapped[str] = mapped_column(Text, nullable=False, default="")
    content_hash: Mapped[str] = mapped_column(String(64), nullable=False)


class LearningChunk(TimestampMixin, Base):
    """A searchable passage."""

    __tablename__ = "learning_chunks"
    __table_args__ = (Index("ix_learning_chunks_user_collection", "user_id", "collection_id"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = _user()
    collection_id: Mapped[int] = mapped_column(ForeignKey("learning_collections.id", ondelete="CASCADE"), nullable=False, index=True)
    source_id: Mapped[int] = mapped_column(ForeignKey("learning_sources.id", ondelete="CASCADE"), nullable=False, index=True)
    section_id: Mapped[int] = mapped_column(ForeignKey("learning_sections.id", ondelete="CASCADE"), nullable=False, index=True)
    position: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    heading: Mapped[str] = mapped_column(String(600), nullable=False)
    text: Mapped[str] = mapped_column(Text, nullable=False)
    text_hash: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    token_estimate: Mapped[int] = mapped_column(Integer, nullable=False)
    page_start: Mapped[int | None] = mapped_column(Integer)
    page_end: Mapped[int | None] = mapped_column(Integer)
    line_start: Mapped[int | None] = mapped_column(Integer)
    line_end: Mapped[int | None] = mapped_column(Integer)


class LearningEmbedding(TimestampMixin, Base):
    """A search vector, keyed by the text it was made from: unchanged text is never embedded twice."""

    __tablename__ = "learning_embeddings"
    __table_args__ = (UniqueConstraint("user_id", "model", "dimensions", "text_hash", name="uq_learning_embeddings_key"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = _user()
    model: Mapped[str] = mapped_column(String(80), nullable=False)
    dimensions: Mapped[int] = mapped_column(Integer, nullable=False)
    text_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    vector: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)  # float32, unit length


class LearningSession(TimestampMixin, Base):
    """A study session: where the learner is, and the tutor conversation."""

    __tablename__ = "learning_sessions"
    __table_args__ = (Index("ix_learning_sessions_user_active", "user_id", "last_active_at"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = _user()
    collection_id: Mapped[int] = mapped_column(ForeignKey("learning_collections.id", ondelete="CASCADE"), nullable=False, index=True)
    current_section_id: Mapped[int | None] = mapped_column(ForeignKey("learning_sections.id", ondelete="SET NULL"))
    # Compact memory of messages that are too old to be sent again.
    summary: Mapped[str | None] = mapped_column(Text)
    summarized_through_id: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    last_active_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class LearningMessage(TimestampMixin, Base):
    __tablename__ = "learning_messages"
    __table_args__ = (Index("ix_learning_messages_session", "session_id", "id"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = _user()
    session_id: Mapped[int] = mapped_column(ForeignKey("learning_sessions.id", ondelete="CASCADE"), nullable=False)
    role: Mapped[str] = mapped_column(String(20), nullable=False)  # user | assistant
    content: Mapped[str] = mapped_column(Text, nullable=False)
    section_id: Mapped[int | None] = mapped_column(ForeignKey("learning_sections.id", ondelete="SET NULL"))
    deep: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    # Assistant only: cited passages, what came from general knowledge, and full | partial | none
    sources_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
    general_knowledge: Mapped[str | None] = mapped_column(Text)
    coverage: Mapped[str | None] = mapped_column(String(20))
    passages_sent: Mapped[int | None] = mapped_column(Integer)


class LearningUsage(TimestampMixin, Base):
    """Tokens of one AI call, as reported by the provider (empty when not reported). Cost is an estimate."""

    __tablename__ = "learning_usage"
    __table_args__ = (Index("ix_learning_usage_user_created", "user_id", "created_at"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = _user()
    # Kept when a collection is deleted, so totals stay correct.
    collection_id: Mapped[int | None] = mapped_column(ForeignKey("learning_collections.id", ondelete="SET NULL"), index=True)
    session_id: Mapped[int | None] = mapped_column(ForeignKey("learning_sessions.id", ondelete="SET NULL"), index=True)
    message_id: Mapped[int | None] = mapped_column(ForeignKey("learning_messages.id", ondelete="SET NULL"), index=True)
    operation: Mapped[str] = mapped_column(String(30), nullable=False)  # see learning_usage.LABELS
    provider: Mapped[str] = mapped_column(String(30), nullable=False)
    model: Mapped[str] = mapped_column(String(80), nullable=False)
    input_tokens: Mapped[int | None] = mapped_column(Integer)
    cached_input_tokens: Mapped[int | None] = mapped_column(Integer)
    output_tokens: Mapped[int | None] = mapped_column(Integer)
    # Web searches made by this call; they are billed separately from tokens.
    web_searches: Mapped[int | None] = mapped_column(Integer)
    # Speech that was written down or spoken. Never part of the token counts above, because audio has other prices.
    audio_seconds: Mapped[float | None] = mapped_column(Float)
    audio_tokens: Mapped[int | None] = mapped_column(Integer)
    estimated_cost_usd: Mapped[float | None] = mapped_column(Float)
    price_table_version: Mapped[str | None] = mapped_column(String(20))
    succeeded: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)


class LearningPlan(TimestampMixin, Base):
    """How the learner wants to study a collection. The topics are the roadmap itself."""

    __tablename__ = "learning_plans"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = _user()
    collection_id: Mapped[int] = mapped_column(ForeignKey("learning_collections.id", ondelete="CASCADE"), nullable=False, unique=True)
    level: Mapped[str] = mapped_column(String(20), nullable=False, default="beginner")  # beginner | intermediate | advanced
    goal: Mapped[str | None] = mapped_column(String(300))
    # ai | outline (made without AI) | none (only single topics were picked)
    origin: Mapped[str] = mapped_column(String(20), nullable=False, default="none")


class LearningTopic(TimestampMixin, Base):
    """One step of the roadmap, with the learner's progress."""

    __tablename__ = "learning_topics"
    __table_args__ = (Index("ix_learning_topics_collection_position", "collection_id", "position"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = _user()
    collection_id: Mapped[int] = mapped_column(ForeignKey("learning_collections.id", ondelete="CASCADE"), nullable=False)
    position: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    module: Mapped[str | None] = mapped_column(String(200))
    title: Mapped[str] = mapped_column(String(300), nullable=False)
    objective: Mapped[str | None] = mapped_column(String(600))
    completion: Mapped[str | None] = mapped_column(String(600))
    difficulty: Mapped[str | None] = mapped_column(String(20))
    prerequisites_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")  # topic ids
    picked: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)  # chosen from the outline by the learner
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="not_started")  # not_started | in_progress | completed
    part: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    step: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    last_studied_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Fingerprint of the text when it was last studied, to notice that the source changed.
    studied_hash: Mapped[str | None] = mapped_column(String(64))
    # Only for topics of a goal without material: an own identity for lessons and exercises, and what to teach.
    scope: Mapped[str | None] = mapped_column(String(64))
    points_json: Mapped[str | None] = mapped_column(Text)
    minutes: Mapped[int | None] = mapped_column(Integer)
    # Revision: position in the list of intervals, and when the topic is due again.
    review_stage: Mapped[int | None] = mapped_column(Integer)
    review_due_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    review_round: Mapped[str | None] = mapped_column(String(36))  # the quiz that set the date, so it counts once
    felt: Mapped[str | None] = mapped_column(String(10))  # easy | ok | hard, as reported by the learner


class LearningTopicSection(Base):
    """The sections a topic teaches, in order."""

    __tablename__ = "learning_topic_sections"

    topic_id: Mapped[int] = mapped_column(ForeignKey("learning_topics.id", ondelete="CASCADE"), primary_key=True)
    section_id: Mapped[int] = mapped_column(ForeignKey("learning_sections.id", ondelete="CASCADE"), primary_key=True, index=True)
    position: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    # False: only the section's own text, because its subsections belong to other topics.
    with_subsections: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)


class LearningLesson(TimestampMixin, Base):
    """A saved lesson or extra explanation. Keyed by the sections, not the topic, so it survives a new plan."""

    __tablename__ = "learning_lessons"
    __table_args__ = (UniqueConstraint("user_id", "collection_id", "scope_key", "part", "variant", name="uq_learning_lessons_key"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = _user()
    collection_id: Mapped[int] = mapped_column(ForeignKey("learning_collections.id", ondelete="CASCADE"), nullable=False, index=True)
    scope_key: Mapped[str] = mapped_column(String(64), nullable=False)
    part: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    variant: Mapped[str] = mapped_column(String(20), nullable=False)  # lesson | again | simple | examples | deep | diagram | code
    # What it was made from and how. A difference means "outdated"; nothing is made again without asking.
    source_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    settings_key: Mapped[str] = mapped_column(String(200), nullable=False)
    content_json: Mapped[str] = mapped_column(Text, nullable=False)
    citations_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
    model: Mapped[str] = mapped_column(String(80), nullable=False)
    input_tokens: Mapped[int | None] = mapped_column(Integer)
    output_tokens: Mapped[int | None] = mapped_column(Integer)
    estimated_cost_usd: Mapped[float | None] = mapped_column(Float)


class LearningResource(TimestampMixin, Base):
    """A web page found for a topic. Unsaved ones are replaced by the next search."""

    __tablename__ = "learning_resources"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = _user()
    collection_id: Mapped[int] = mapped_column(ForeignKey("learning_collections.id", ondelete="CASCADE"), nullable=False, index=True)
    topic_id: Mapped[int | None] = mapped_column(ForeignKey("learning_topics.id", ondelete="SET NULL"), index=True)
    topic_title: Mapped[str] = mapped_column(String(300), nullable=False)
    title: Mapped[str] = mapped_column(String(300), nullable=False)
    url: Mapped[str] = mapped_column(String(2000), nullable=False)
    kind: Mapped[str] = mapped_column(String(30), nullable=False)
    level: Mapped[str] = mapped_column(String(20), nullable=False)
    official: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    paid: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    why: Mapped[str] = mapped_column(String(600), nullable=False)
    # True: the page answered when we checked it. False: the site didn't let us check.
    link_ok: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    saved: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)


class LearningQuestion(TimestampMixin, Base):
    """A saved quiz question. Like all practice it belongs to sections (scope_key), so it survives a new plan.

    The answer stays on the server until the learner has answered."""

    __tablename__ = "learning_questions"
    __table_args__ = (Index("ix_learning_questions_scope", "collection_id", "scope_key"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = _user()
    collection_id: Mapped[int] = mapped_column(ForeignKey("learning_collections.id", ondelete="CASCADE"), nullable=False)
    topic_id: Mapped[int | None] = mapped_column(ForeignKey("learning_topics.id", ondelete="SET NULL"), index=True)
    topic_title: Mapped[str] = mapped_column(String(300), nullable=False)
    scope_key: Mapped[str] = mapped_column(String(64), nullable=False)
    part: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    section_id: Mapped[int | None] = mapped_column(ForeignKey("learning_sections.id", ondelete="SET NULL"))
    kind: Mapped[str] = mapped_column(String(20), nullable=False)  # choice | truefalse | short | explain | scenario | practical
    question: Mapped[str] = mapped_column(Text, nullable=False)
    # options + answer (index) for choice and truefalse; model_answer + points for the others; why
    content_json: Mapped[str] = mapped_column(Text, nullable=False)
    source_hash: Mapped[str] = mapped_column(String(64), nullable=False)


class LearningAttempt(TimestampMixin, Base):
    __tablename__ = "learning_attempts"
    __table_args__ = (UniqueConstraint("question_id", "round", name="uq_learning_attempts_round"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = _user()
    question_id: Mapped[int] = mapped_column(ForeignKey("learning_questions.id", ondelete="CASCADE"), nullable=False)
    round: Mapped[str] = mapped_column(String(36), nullable=False, index=True)
    answer: Mapped[str | None] = mapped_column(Text)  # empty: "I don't know"
    score: Mapped[int] = mapped_column(Integer, nullable=False)  # 0-100
    feedback_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}")


class LearningFlashcard(TimestampMixin, Base):
    __tablename__ = "learning_flashcards"
    __table_args__ = (Index("ix_learning_flashcards_scope", "collection_id", "scope_key"), Index("ix_learning_flashcards_due", "user_id", "due_at"))

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = _user()
    collection_id: Mapped[int] = mapped_column(ForeignKey("learning_collections.id", ondelete="CASCADE"), nullable=False)
    topic_id: Mapped[int | None] = mapped_column(ForeignKey("learning_topics.id", ondelete="SET NULL"), index=True)
    scope_key: Mapped[str | None] = mapped_column(String(64))
    section_id: Mapped[int | None] = mapped_column(ForeignKey("learning_sections.id", ondelete="SET NULL"))
    kind: Mapped[str] = mapped_column(String(20), nullable=False)  # term | concept | question | command | component
    front: Mapped[str] = mapped_column(String(500), nullable=False)
    back: Mapped[str] = mapped_column(Text, nullable=False)
    own: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)  # written by the learner
    stage: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    due_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    rating: Mapped[str | None] = mapped_column(String(10))  # again | hard | easy


class LearningNote(TimestampMixin, Base):
    __tablename__ = "learning_notes"
    __table_args__ = (Index("ix_learning_notes_collection", "collection_id"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = _user()
    collection_id: Mapped[int] = mapped_column(ForeignKey("learning_collections.id", ondelete="CASCADE"), nullable=False)
    topic_id: Mapped[int | None] = mapped_column(ForeignKey("learning_topics.id", ondelete="SET NULL"), index=True)
    topic_title: Mapped[str | None] = mapped_column(String(300))
    section_id: Mapped[int | None] = mapped_column(ForeignKey("learning_sections.id", ondelete="SET NULL"))
    kind: Mapped[str] = mapped_column(String(20), nullable=False)  # note | explanation | code | link | question
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    body: Mapped[str] = mapped_column(Text, nullable=False)
    done: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)  # a question that is answered


class LearningTask(TimestampMixin, Base):
    """A hands-on exercise or small project with a mentor. Submitted code is read by the AI and never run."""

    __tablename__ = "learning_tasks"
    __table_args__ = (Index("ix_learning_tasks_scope", "collection_id", "scope_key"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = _user()
    collection_id: Mapped[int] = mapped_column(ForeignKey("learning_collections.id", ondelete="CASCADE"), nullable=False)
    topic_id: Mapped[int | None] = mapped_column(ForeignKey("learning_topics.id", ondelete="SET NULL"), index=True)
    topic_title: Mapped[str] = mapped_column(String(300), nullable=False)
    scope_key: Mapped[str] = mapped_column(String(64), nullable=False)
    size: Mapped[str] = mapped_column(String(20), nullable=False)  # exercise | project
    title: Mapped[str] = mapped_column(String(300), nullable=False)
    # description, outcome, steps, criteria, hints
    content_json: Mapped[str] = mapped_column(Text, nullable=False)
    hints_shown: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    solution: Mapped[str | None] = mapped_column(Text)  # written only when the learner asks for it
    submission: Mapped[str | None] = mapped_column(Text)
    reviews_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")  # newest first
    done: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)


class LearningActivity(TimestampMixin, Base):
    """What the learner did and when: study time measured by the app (one row per day and topic) and milestones.

    Nothing is written for the time before this table existed; older milestones are read from their own tables."""

    __tablename__ = "learning_activities"
    __table_args__ = (
        UniqueConstraint("user_id", "event_key", name="uq_learning_activities_event"),
        Index("ix_learning_activities_user_day", "user_id", "day"),
        CheckConstraint("seconds >= 0", name="seconds"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = _user()
    kind: Mapped[str] = mapped_column(String(20), nullable=False)  # study | topic | quiz | task | revision | reflection | teachback
    # The learner's own calendar day.
    day: Mapped[date] = mapped_column(Date, nullable=False)
    # Active time with the page in view. Only for "study".
    seconds: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    collection_id: Mapped[int | None] = mapped_column(ForeignKey("learning_collections.id", ondelete="SET NULL"), index=True)
    topic_id: Mapped[int | None] = mapped_column(ForeignKey("learning_topics.id", ondelete="SET NULL"), index=True)
    label: Mapped[str] = mapped_column(String(300), nullable=False, default="")
    # The same event never counts twice.
    event_key: Mapped[str] = mapped_column(String(100), nullable=False)


class LearningJournalEntry(TimestampMixin, Base):
    """One journal entry. Titles of the course and topic are copied, so the entry outlives them."""

    __tablename__ = "learning_journal_entries"
    __table_args__ = (
        UniqueConstraint("user_id", "event_key", name="uq_learning_journal_entries_event"),
        Index("ix_learning_journal_entries_user_day", "user_id", "day"),
        CheckConstraint("understanding IS NULL OR understanding BETWEEN 1 AND 5", name="understanding"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = _user()
    day: Mapped[date] = mapped_column(Date, nullable=False)
    kind: Mapped[str] = mapped_column(String(20), nullable=False, default="note")  # note | topic | quiz | task | revision | reflection | teachback
    # manual: written by the learner | auto: put together by code from saved results | ai: from the learner's reflection
    origin: Mapped[str] = mapped_column(String(10), nullable=False, default="manual")
    draft: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    # An automatic entry the learner changed is never overwritten.
    edited: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    collection_id: Mapped[int | None] = mapped_column(ForeignKey("learning_collections.id", ondelete="SET NULL"), index=True)
    topic_id: Mapped[int | None] = mapped_column(ForeignKey("learning_topics.id", ondelete="SET NULL"), index=True)
    course: Mapped[str] = mapped_column(String(200), nullable=False, default="")
    topic: Mapped[str] = mapped_column(String(300), nullable=False, default="")
    covered: Mapped[str] = mapped_column(Text, nullable=False, default="")
    concepts: Mapped[str] = mapped_column(Text, nullable=False, default="")
    takeaways: Mapped[str] = mapped_column(Text, nullable=False, default="")
    understood: Mapped[str] = mapped_column(Text, nullable=False, default="")
    difficult: Mapped[str] = mapped_column(Text, nullable=False, default="")
    mistakes: Mapped[str] = mapped_column(Text, nullable=False, default="")
    questions: Mapped[str] = mapped_column(Text, nullable=False, default="")
    next_steps: Mapped[str] = mapped_column(Text, nullable=False, default="")
    reflections: Mapped[str] = mapped_column(Text, nullable=False, default="")
    # The learner's own rating, never the AI's.
    understanding: Mapped[int | None] = mapped_column(Integer)
    # What the entry was made from, e.g. "topic:12:2026-12-29". Makes repeated requests harmless.
    event_key: Mapped[str] = mapped_column(String(100), nullable=False)


class LearningVoiceSession(TimestampMixin, Base):
    """Learning by voice: listening to a topic, or explaining it. Holds what is needed to go on after a break. Never audio."""

    __tablename__ = "learning_voice_sessions"
    __table_args__ = (Index("ix_learning_voice_sessions_user", "user_id", "updated_at"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = _user()
    collection_id: Mapped[int] = mapped_column(ForeignKey("learning_collections.id", ondelete="CASCADE"), nullable=False, index=True)
    topic_id: Mapped[int | None] = mapped_column(ForeignKey("learning_topics.id", ondelete="SET NULL"), index=True)
    topic_title: Mapped[str] = mapped_column(String(300), nullable=False)
    mode: Mapped[str] = mapped_column(String(10), nullable=False)  # learn | explain
    # open: going on, or left without a word | ended: stopped before the end | completed
    status: Mapped[str] = mapped_column(String(10), nullable=False, default="open")
    # learn: the section to continue with
    part: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    position: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    # explain: the text so far. Moves to the teach-back when it has been checked, so it is stored once.
    transcript: Mapped[str] = mapped_column(Text, nullable=False, default="")
    # Recordings already written down: [{id, text, seconds}]. A recording that is sent again isn't paid for again.
    clips_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
    audio_seconds: Mapped[float] = mapped_column(Float, nullable=False, default=0)
    # The live conversation about this topic, if there was one.
    practice_session_id: Mapped[int | None] = mapped_column(ForeignKey("practice_sessions.id", ondelete="SET NULL"), index=True)
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class LearningTeachback(TimestampMixin, Base):
    """One explanation in the learner's own words, with its single evaluation. Every attempt is kept."""

    __tablename__ = "learning_teachbacks"
    __table_args__ = (
        UniqueConstraint("user_id", "scope_key", "transcript_hash", name="uq_learning_teachbacks_transcript"),
        Index("ix_learning_teachbacks_scope", "collection_id", "scope_key"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = _user()
    collection_id: Mapped[int] = mapped_column(ForeignKey("learning_collections.id", ondelete="CASCADE"), nullable=False)
    topic_id: Mapped[int | None] = mapped_column(ForeignKey("learning_topics.id", ondelete="SET NULL"), index=True)
    topic_title: Mapped[str] = mapped_column(String(300), nullable=False)
    scope_key: Mapped[str] = mapped_column(String(64), nullable=False)
    # Counts only explanations that could be scored. Empty: too unclear, so there is no score at all.
    number: Mapped[int | None] = mapped_column(Integer)
    transcript: Mapped[str | None] = mapped_column(Text)  # empty after the learner deleted it
    transcript_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    overall: Mapped[int | None] = mapped_column(Integer)
    scores_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}")
    # Key points with their result, misconceptions, next step, follow-up questions
    result_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}")
    # English, kept apart from the technical result on purpose
    language_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}")
    # The key points this was compared with. Two attempts are only compared when it is the same.
    reference_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    audio_seconds: Mapped[float] = mapped_column(Float, nullable=False, default=0)
    # The learner had already read the complete explanation.
    after_answer: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    answer_shown: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    model: Mapped[str] = mapped_column(String(80), nullable=False)
    prompt_version: Mapped[str] = mapped_column(String(40), nullable=False)
    input_tokens: Mapped[int | None] = mapped_column(Integer)
    output_tokens: Mapped[int | None] = mapped_column(Integer)
    estimated_cost_usd: Mapped[float | None] = mapped_column(Float)


class LearningMasteryHistory(TimestampMixin, Base):
    """The level of a topic from this day on. A row is written only when the level changes."""

    __tablename__ = "learning_mastery_history"
    __table_args__ = (Index("ix_learning_mastery_history_user_topic", "user_id", "topic_id"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = _user()
    collection_id: Mapped[int] = mapped_column(ForeignKey("learning_collections.id", ondelete="CASCADE"), nullable=False, index=True)
    topic_id: Mapped[int] = mapped_column(ForeignKey("learning_topics.id", ondelete="CASCADE"), nullable=False, index=True)
    day: Mapped[date] = mapped_column(Date, nullable=False)  # the learner's calendar day
    level: Mapped[str] = mapped_column(String(20), nullable=False)  # see learning/mastery.py
    score: Mapped[int | None] = mapped_column(Integer)
    results: Mapped[int] = mapped_column(Integer, nullable=False, default=0)


class LearningGoal(TimestampMixin, Base):
    """What the learner wants to reach: a daily or weekly target, topics to complete, or both. Progress is never stored, only counted."""

    __tablename__ = "learning_goals"
    __table_args__ = (Index("ix_learning_goals_user", "user_id", "status"), CheckConstraint("target IS NULL OR target > 0", name="target"))

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = _user()
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    period: Mapped[str | None] = mapped_column(String(10))  # day | week
    metric: Mapped[str | None] = mapped_column(String(20))  # minutes | topics | explanations | quizzes | revisions
    target: Mapped[int | None] = mapped_column(Integer)
    # Empty: all courses count.
    collection_id: Mapped[int | None] = mapped_column(ForeignKey("learning_collections.id", ondelete="SET NULL"), index=True)
    topic_scope: Mapped[str] = mapped_column(String(10), nullable=False, default="none")  # none | all (of the course) | chosen
    topics_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")  # [{id, title}] for "chosen"
    target_date: Mapped[date | None] = mapped_column(Date)
    activity: Mapped[str | None] = mapped_column(String(20))  # lesson | listen | explain | quiz | task | revision
    start_day: Mapped[date] = mapped_column(Date, nullable=False)
    status: Mapped[str] = mapped_column(String(10), nullable=False, default="active")  # active | finished
    finished_day: Mapped[date | None] = mapped_column(Date)
