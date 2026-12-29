"""Collections, sources, outline and study sessions of the Learning Studio."""

import asyncio
import hashlib
import json
import logging
import secrets
from collections.abc import AsyncIterator
from pathlib import Path, PurePosixPath, PureWindowsPath
from urllib.parse import quote

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai_providers.registry import ProviderRegistry
from app.core.config import Settings
from app.core.errors import AppError, ConflictError, NotFoundError
from app.core.time import utcnow
from app.learning.extractors import ExtractError, check_office_zip
from app.learning.github import GitHubClient, RepoRef, classify, parse_repo_url, suggested_paths
from app.learning.text_utils import clean_text, decode_text
from app.models import (
    LearningCollection,
    LearningDocument,
    LearningMessage,
    LearningSection,
    LearningSession,
    LearningSource,
    LearningUsage,
)
from app.repositories.users import UserRepository
from app.schemas.learning import (
    CollectionIn,
    CollectionListOut,
    CollectionOut,
    CollectionUpdate,
    ConsentOut,
    LearningSessionOut,
    OutlineDocumentOut,
    OutlineOut,
    OutlineSectionOut,
    RepoAddIn,
    RepoFileOut,
    RepoPreviewOut,
    SectionOut,
    SourceOut,
)
from app.services.learning_course import topic_progress
from app.services.learning_ingest import FILE_KINDS, stored_path
from app.services.learning_tutor import message_out

log = logging.getLogger("app.learning")

ALLOWED = "PDF, Word (.docx), PowerPoint (.pptx), Markdown (.md) or text (.txt)"
MAX_COLLECTIONS = 200
MAX_SOURCES = 100
_LEGACY = {"doc": ".docx", "ppt": ".pptx", "rtf": ".docx", "odt": ".docx", "odp": ".pptx"}


class LearningService:
    def __init__(self, db: AsyncSession, registry: ProviderRegistry, settings: Settings, github: GitHubClient, runner):
        self.db = db
        self.registry = registry
        self.settings = settings
        self.github = github
        self.runner = runner

    # ---- ownership ------------------------------------------------------
    async def _owned(self, model, user_id: int, item_id: int, name: str):
        row = (await self.db.execute(select(model).where(model.id == item_id, model.user_id == user_id))).scalar_one_or_none()
        if row is None:
            raise NotFoundError(f"{name} not found.")
        return row

    async def _collection(self, user_id: int, collection_id: int) -> LearningCollection:
        return await self._owned(LearningCollection, user_id, collection_id, "Collection")

    async def _source(self, user_id: int, source_id: int) -> LearningSource:
        return await self._owned(LearningSource, user_id, source_id, "Material")

    async def _provider(self, user_id: int) -> str:
        settings = await UserRepository(self.db).get_settings(user_id)
        if settings is None:
            raise NotFoundError("Settings not found.")
        return settings.preferred_provider

    # ---- collections ----------------------------------------------------
    async def create(self, user_id: int, data: CollectionIn) -> CollectionOut:
        count = (await self.db.execute(select(func.count()).select_from(LearningCollection).where(LearningCollection.user_id == user_id))).scalar_one()
        if count >= MAX_COLLECTIONS:
            raise ConflictError(f"You can have up to {MAX_COLLECTIONS} collections. Delete one you no longer need first.", code="too_many_collections")
        row = LearningCollection(user_id=user_id, title=data.title, description=(data.description or "").strip() or None, search_mode=data.search_mode)
        if data.consent:
            row.consent_provider, row.consent_at = await self._provider(user_id), utcnow()
        self.db.add(row)
        await self.db.commit()
        return await self.get(user_id, row.id)

    async def list_all(self, user_id: int) -> CollectionListOut:
        rows = (await self.db.execute(select(LearningCollection).where(LearningCollection.user_id == user_id))).scalars().all()
        items = await self._out(user_id, list(rows))
        # Most recently studied first; new collections count from when they were made.
        return CollectionListOut(items=sorted(items, key=lambda c: (c.last_active_at or c.created_at).replace(tzinfo=None), reverse=True))

    async def get(self, user_id: int, collection_id: int) -> CollectionOut:
        row = await self._collection(user_id, collection_id)
        await self.db.refresh(row)
        return (await self._out(user_id, [row]))[0]

    async def _out(self, user_id: int, rows: list[LearningCollection]) -> list[CollectionOut]:
        if not rows:
            return []
        ids = [r.id for r in rows]
        provider = await self._provider(user_id)
        name = self.registry.get(provider).info.name
        sources: dict[int, list[SourceOut]] = {i: [] for i in ids}
        docs = {
            sid: (n, pages)
            for sid, n, pages in (
                await self.db.execute(
                    select(LearningDocument.source_id, func.count(), func.sum(LearningDocument.page_count))
                    .where(LearningDocument.user_id == user_id)
                    .group_by(LearningDocument.source_id)
                )
            ).all()
        }
        for s in (await self.db.execute(select(LearningSource).where(LearningSource.collection_id.in_(ids)).order_by(LearningSource.id))).scalars():
            sources[s.collection_id].append(_source_out(s, *docs.get(s.id, (0, None))))
        sections = dict(
            (
                await self.db.execute(
                    select(LearningSection.collection_id, func.count()).where(LearningSection.collection_id.in_(ids)).group_by(LearningSection.collection_id)
                )
            ).all()
        )
        questions = dict(
            (
                await self.db.execute(
                    select(LearningSession.collection_id, func.count())
                    .join(LearningMessage, LearningMessage.session_id == LearningSession.id)
                    .where(LearningSession.collection_id.in_(ids), LearningMessage.role == "user")
                    .group_by(LearningSession.collection_id)
                )
            ).all()
        )
        latest: dict[int, tuple] = {}
        for cid, sid, title, active in (
            await self.db.execute(
                select(LearningSession.collection_id, LearningSession.current_section_id, LearningSection.title, LearningSession.last_active_at)
                .outerjoin(LearningSection, LearningSection.id == LearningSession.current_section_id)
                .where(LearningSession.collection_id.in_(ids))
                .order_by(LearningSession.last_active_at, LearningSession.id)
            )
        ).all():
            latest[cid] = (sid, title, active)
        progress = await topic_progress(self.db, user_id, ids)
        return [
            CollectionOut(
                id=r.id, title=r.title, description=r.description, search_mode=r.search_mode,
                consent=ConsentOut(
                    provider=provider, provider_name=name, given=r.consent_provider == provider, given_at=r.consent_at if r.consent_provider == provider else None
                ),
                sources=sources[r.id], section_count=sections.get(r.id, 0), question_count=questions.get(r.id, 0),
                current_section_id=latest.get(r.id, (None,) * 3)[0], current_section_title=latest.get(r.id, (None,) * 3)[1],
                last_active_at=latest.get(r.id, (None,) * 3)[2], created_at=r.created_at,
                **dict(zip(("topic_count", "completed_topic_count", "current_topic_id", "current_topic_title"), progress.get(r.id, (0, 0, None, None)))),
            )
            for r in rows
        ]

    async def update(self, user_id: int, collection_id: int, data: CollectionUpdate) -> CollectionOut:
        row = await self._collection(user_id, collection_id)
        changes = data.model_dump(exclude_unset=True)
        if changes.get("title"):
            row.title = changes["title"]
        if "description" in changes:
            row.description = (changes["description"] or "").strip() or None
        if changes.get("search_mode"):
            row.search_mode = changes["search_mode"]
        if changes.get("consent") is True:
            row.consent_provider, row.consent_at = await self._provider(user_id), utcnow()
        elif changes.get("consent") is False:
            row.consent_provider = row.consent_at = None
        reindex: list[int] = []
        if "search_mode" in changes or "consent" in changes:
            wanted = row.search_mode == "hybrid" and row.consent_provider is not None
            for s in (await self.db.execute(select(LearningSource).where(LearningSource.collection_id == row.id, LearningSource.status == "ready"))).scalars():
                if wanted:
                    # Passages that already have a vector are skipped, so this is free when nothing changed.
                    s.embedding_status, s.embedding_error = "pending", None
                    reindex.append(s.id)
                else:
                    s.embedding_status, s.embedding_error = "none", None
        await self.db.commit()
        for source_id in reindex:
            self.runner.enqueue("embed", source_id)
        return await self.get(user_id, collection_id)

    async def delete(self, user_id: int, collection_id: int) -> None:
        row = await self._collection(user_id, collection_id)
        sources = (await self.db.execute(select(LearningSource).where(LearningSource.collection_id == row.id))).scalars().all()
        paths = [stored_path(self.settings, s) for s in sources if s.stored_name]
        await self.db.delete(row)
        await self.db.commit()
        await asyncio.to_thread(_remove_files, paths)
        self.runner.enqueue("clean", user_id)

    # ---- uploads --------------------------------------------------------
    async def upload(self, user_id: int, collection_id: int, filename: str, stream: AsyncIterator[bytes]) -> SourceOut:
        """Save one file and queue it. `stream` is the raw request body."""
        s = self.settings
        collection = await self._collection(user_id, collection_id)
        title, ext = _file_name(filename)
        await self._check_source_count(collection.id)
        used = (
            await self.db.execute(select(func.coalesce(func.sum(LearningSource.size_bytes), 0)).where(LearningSource.user_id == user_id))
        ).scalar_one()
        folder = s.learning_dir / str(user_id)
        await asyncio.to_thread(folder.mkdir, parents=True, exist_ok=True)
        name = f"{secrets.token_hex(16)}.{ext}"
        path = folder / name
        digest, size, kept = hashlib.sha256(), 0, False
        try:
            with path.open("wb") as f:
                async for part in stream:
                    size += len(part)
                    if size > s.learning_max_file_bytes:
                        raise AppError(f"This file is larger than the limit of {_mb(s.learning_max_file_bytes)}.", code="file_too_large", status_code=413)
                    if used + size > s.learning_max_user_bytes:
                        raise AppError(
                            f"Your storage limit of {_mb(s.learning_max_user_bytes)} is used up. Remove material you no longer need.", code="storage_full", status_code=413
                        )
                    digest.update(part)
                    f.write(part)
            if size == 0:
                raise AppError("This file is empty.", code="empty_file", status_code=422)
            await asyncio.to_thread(_check_content, path, ext)
            content_hash = digest.hexdigest()
            same = (
                await self.db.execute(
                    select(LearningSource.title).where(LearningSource.collection_id == collection.id, LearningSource.content_hash == content_hash).limit(1)
                )
            ).scalar_one_or_none()
            if same is not None:
                raise ConflictError(f"This file is already in the collection (as \"{same}\").", code="duplicate_file")
            source = LearningSource(
                user_id=user_id, collection_id=collection.id, kind="file", title=title, extension=ext, stored_name=name, content_hash=content_hash, size_bytes=size
            )
            self.db.add(source)
            await self.db.commit()
            kept = True
        finally:
            if not kept:
                await asyncio.to_thread(_remove_files, [path])
        self.runner.enqueue("ingest", source.id)
        log.info("material uploaded", extra={"source_id": source.id, "size": size, "extension": ext})
        return await self.source(user_id, source.id)

    async def _check_source_count(self, collection_id: int) -> None:
        count = (await self.db.execute(select(func.count()).select_from(LearningSource).where(LearningSource.collection_id == collection_id))).scalar_one()
        if count >= MAX_SOURCES:
            raise ConflictError(f"A collection can hold up to {MAX_SOURCES} items.", code="too_many_sources")

    # ---- GitHub ---------------------------------------------------------
    async def preview_repo(self, url: str) -> RepoPreviewOut:
        ref = parse_repo_url(url)
        tree = await self.github.tree(ref)
        if not tree.files:
            raise AppError("This repository has no documentation or source files that can be studied here.", code="repo_no_files", status_code=422)
        limit = self.settings.learning_max_repo_files
        return RepoPreviewOut(
            url=tree.url, owner=tree.owner, name=tree.name, description=tree.description, branch=tree.branch, commit_sha=tree.commit_sha,
            files=[RepoFileOut(path=f.path, size=f.size, kind=f.kind) for f in sorted(tree.files, key=lambda f: f.path.lower())],
            suggested=suggested_paths(tree.files, limit, tree.folder), excluded=tree.excluded, truncated=tree.truncated, max_files=limit,
        )

    async def add_repo(self, user_id: int, collection_id: int, data: RepoAddIn) -> SourceOut:
        collection = await self._collection(user_id, collection_id)
        ref = parse_repo_url(data.url)
        paths = list(dict.fromkeys(data.paths))
        limit = self.settings.learning_max_repo_files
        if len(paths) > limit:
            raise AppError(f"Choose up to {limit} files. You selected {len(paths)}.", code="too_many_files", status_code=422)
        # The same rules as in the preview; the browser's list isn't trusted.
        if any(classify(p, 1, self.settings.learning_max_repo_file_bytes)[0] is None or ".." in p.split("/") for p in paths):
            raise AppError("Some of the selected files can't be studied here. Check the repository again.", code="invalid_selection", status_code=422)
        source = (
            await self.db.execute(
                select(LearningSource).where(
                    LearningSource.collection_id == collection.id, LearningSource.kind == "github",
                    func.lower(LearningSource.repo_owner) == ref.owner.lower(), func.lower(LearningSource.repo_name) == ref.name.lower(),
                    LearningSource.branch == data.branch,
                )
            )
        ).scalar_one_or_none()
        if source is None:
            await self._check_source_count(collection.id)
            source = LearningSource(
                user_id=user_id, collection_id=collection.id, kind="github", title=f"{ref.owner}/{ref.name}", repo_owner=ref.owner, repo_name=ref.name,
                repo_url=f"https://github.com/{ref.owner}/{ref.name}", branch=data.branch, commit_sha=data.commit_sha,
            )
            self.db.add(source)
        elif source.status in ("pending", "processing"):
            raise ConflictError("This repository is still being processed.", code="busy")
        else:
            source.pending_commit_sha = data.commit_sha  # same repository again: change the selection
        source.selected_paths_json = json.dumps(paths)
        source.status, source.progress, source.error_message = "pending", 0, None
        await self.db.commit()
        self.runner.enqueue("ingest", source.id)
        return await self.source(user_id, source.id)

    # ---- sources --------------------------------------------------------
    async def source(self, user_id: int, source_id: int) -> SourceOut:
        s = await self._source(user_id, source_id)
        await self.db.refresh(s)
        count, pages = (
            await self.db.execute(select(func.count(), func.sum(LearningDocument.page_count)).where(LearningDocument.source_id == s.id))
        ).one()
        return _source_out(s, count, pages)

    async def reprocess(self, user_id: int, source_id: int) -> SourceOut:
        """Read the material again (after a failure, or when the outline looks wrong). Vectors of unchanged text are kept."""
        s = await self._source(user_id, source_id)
        if s.status in ("pending", "processing"):
            raise ConflictError("This material is already being processed.", code="busy")
        if s.status == "ready" and s.embedding_status == "failed" and not s.error_message:
            s.embedding_status, s.embedding_error = "pending", None  # only the indexing step failed
            job = "embed"
        else:
            if s.kind == "github":
                for doc in (await self.db.execute(select(LearningDocument).where(LearningDocument.source_id == s.id))).scalars():
                    doc.content_hash = ""  # read every file again
            s.status, s.progress, s.error_message = "pending", 0, None
            job = "ingest"
        await self.db.commit()
        self.runner.enqueue(job, s.id)
        return await self.source(user_id, source_id)

    async def refresh(self, user_id: int, source_id: int) -> SourceOut:
        """Move a repository to the latest commit of its branch. Only files that changed are read again."""
        s = await self._source(user_id, source_id)
        if s.kind != "github":
            raise AppError("Only GitHub repositories can be updated. Upload a new version of the file instead.", code="not_refreshable", status_code=422)
        if s.status in ("pending", "processing"):
            raise ConflictError("This material is already being processed.", code="busy")
        tree = await self.github.tree(RepoRef(s.repo_owner, s.repo_name), branch=s.branch)
        if tree.commit_sha == s.commit_sha and s.status == "ready":
            s.notes_json = json.dumps(["Already up to date with GitHub."])
            s.error_message = None
            await self.db.commit()
            return await self.source(user_id, source_id)
        s.pending_commit_sha = tree.commit_sha
        s.status, s.progress, s.error_message = "pending", 0, None
        await self.db.commit()
        self.runner.enqueue("ingest", s.id)
        return await self.source(user_id, source_id)

    async def delete_source(self, user_id: int, source_id: int) -> None:
        s = await self._source(user_id, source_id)
        paths = [stored_path(self.settings, s)] if s.stored_name else []
        await self.db.delete(s)
        await self.db.commit()
        await asyncio.to_thread(_remove_files, paths)
        self.runner.enqueue("clean", user_id)

    # ---- outline and reading --------------------------------------------
    async def outline(self, user_id: int, collection_id: int) -> OutlineOut:
        await self._collection(user_id, collection_id)
        docs = (
            await self.db.execute(
                select(LearningDocument)
                .join(LearningSource, LearningSource.id == LearningDocument.source_id)
                .where(LearningSource.collection_id == collection_id, LearningDocument.user_id == user_id)
                .order_by(LearningDocument.source_id, LearningDocument.position, LearningDocument.id)
            )
        ).scalars().all()
        c = LearningSection
        by_doc: dict[int, list[OutlineSectionOut]] = {d.id: [] for d in docs}
        for doc_id, sid, level, title, ps, pe, ls, le, length in (
            await self.db.execute(
                select(c.document_id, c.id, c.level, c.title, c.page_start, c.page_end, c.line_start, c.line_end, func.length(c.content))
                .where(c.collection_id == collection_id, c.user_id == user_id)
                .order_by(c.document_id, c.position)
            )
        ).all():
            if doc_id in by_doc:
                by_doc[doc_id].append(
                    OutlineSectionOut(id=sid, level=level, title=title, page_start=ps, page_end=pe, line_start=ls, line_end=le, has_text=bool(length))
                )
        return OutlineOut(
            documents=[OutlineDocumentOut(id=d.id, source_id=d.source_id, path=d.path, title=d.title, kind=d.kind, sections=by_doc[d.id]) for d in docs]
        )

    async def section(self, user_id: int, section_id: int) -> SectionOut:
        sec = await self._owned(LearningSection, user_id, section_id, "Section")
        doc = await self.db.get(LearningDocument, sec.document_id)
        source = await self.db.get(LearningSource, sec.source_id)
        url = None
        if source.kind == "github" and source.commit_sha:
            url = f"https://github.com/{source.repo_owner}/{source.repo_name}/blob/{source.commit_sha}/{quote(doc.path)}"
            if sec.line_start and doc.kind == "code":
                url += f"#L{sec.line_start}-L{sec.line_end or sec.line_start}"
        return SectionOut(
            id=sec.id, collection_id=sec.collection_id, source_id=sec.source_id, document_title=doc.title, document_path=doc.path, kind=doc.kind,
            level=sec.level, title=sec.title, page_start=sec.page_start, page_end=sec.page_end, line_start=sec.line_start, line_end=sec.line_end,
            content=sec.content, source_url=url,
        )

    # ---- study sessions -------------------------------------------------
    async def open_session(self, user_id: int, collection_id: int, *, fresh: bool) -> LearningSessionOut:
        await self._collection(user_id, collection_id)
        row = (
            await self.db.execute(
                select(LearningSession)
                .where(LearningSession.collection_id == collection_id, LearningSession.user_id == user_id)
                .order_by(LearningSession.last_active_at.desc(), LearningSession.id.desc())
                .limit(1)
            )
        ).scalar_one_or_none()
        if row is None or fresh:
            row = LearningSession(
                user_id=user_id, collection_id=collection_id, last_active_at=utcnow(), current_section_id=row.current_section_id if row else None
            )
            self.db.add(row)
            await self.db.commit()
        return await self._session_out(row)

    async def _session_out(self, row: LearningSession) -> LearningSessionOut:
        messages = (
            await self.db.execute(select(LearningMessage).where(LearningMessage.session_id == row.id).order_by(LearningMessage.id.desc()).limit(200))
        ).scalars().all()[::-1]
        usage = {
            u.message_id: u
            for u in (
                await self.db.execute(
                    select(LearningUsage).where(LearningUsage.session_id == row.id, LearningUsage.operation == "answer", LearningUsage.message_id.is_not(None))
                )
            ).scalars()
        }
        return LearningSessionOut(
            id=row.id, collection_id=row.collection_id, current_section_id=row.current_section_id, last_active_at=row.last_active_at,
            messages=[message_out(m, usage.get(m.id)) for m in messages],
        )

    async def set_position(self, user_id: int, session_id: int, section_id: int) -> None:
        row = await self._owned(LearningSession, user_id, session_id, "Learning session")
        section = await self._owned(LearningSection, user_id, section_id, "Section")
        if section.collection_id != row.collection_id:
            raise NotFoundError("Section not found.")
        row.current_section_id, row.last_active_at = section.id, utcnow()
        await self.db.commit()


def _source_out(s: LearningSource, file_count: int, page_count: int | None) -> SourceOut:
    return SourceOut(
        id=s.id, collection_id=s.collection_id, kind=s.kind, title=s.title, status=s.status, progress=s.progress, error_message=s.error_message,
        notes=json.loads(s.notes_json or "[]"), version=s.version, processed_at=s.processed_at, embedding_status=s.embedding_status,
        embedding_error=s.embedding_error, extension=s.extension, size_bytes=s.size_bytes, repo_url=s.repo_url, branch=s.branch, commit_sha=s.commit_sha,
        file_count=file_count, page_count=page_count, created_at=s.created_at,
    )


def _file_name(filename: str) -> tuple[str, str]:
    """(display name, extension). Only used for display; the stored name is random."""
    name = PureWindowsPath(PurePosixPath(clean_text(filename)).name).name.strip()
    ext = name.rsplit(".", 1)[-1].lower() if "." in name else ""
    if ext in _LEGACY:
        raise AppError(f".{ext} files aren't supported. Save the file as {_LEGACY[ext]} or PDF and upload that.", code="unsupported_file", status_code=415)
    if ext not in FILE_KINDS:
        raise AppError(f"This file type isn't supported. Use {ALLOWED}.", code="unsupported_file", status_code=415)
    return (" ".join(name.split())[-300:], ext)


def _check_content(path: Path, ext: str) -> None:
    """The content must match the extension, whatever the file is called."""
    mismatch = AppError(f"This doesn't look like a real .{ext} file. It may be damaged or renamed.", code="invalid_file", status_code=422)
    if ext == "pdf":
        with path.open("rb") as f:
            if b"%PDF-" not in f.read(1024):
                raise mismatch
    elif ext in ("docx", "pptx"):
        try:
            if check_office_zip(path) != ext:
                raise mismatch
        except ExtractError as exc:
            raise AppError(str(exc), code="invalid_file", status_code=422) from exc
    else:
        with path.open("rb") as f:
            head = f.read(65_536)
        if decode_text(head[: len(head) // 2 * 2]) is None:
            raise mismatch


def _remove_files(paths: list[Path]) -> None:
    for p in paths:
        try:
            p.unlink(missing_ok=True)
        except OSError:  # e.g. still being read on Windows
            log.warning("could not remove a stored file", extra={"file": p.name})


def _mb(size: int) -> str:
    return f"{size / 1_000_000:.0f} MB"
