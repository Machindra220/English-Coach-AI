"""In-process background worker for the Learning Studio.

Separate from the session analysis worker, so reading a large book never delays a coaching report.
One job at a time; the state is in the database, so interrupted work starts again at the next start.
"""

import asyncio
import logging

from app.ai_providers.registry import ProviderRegistry
from app.core.config import Settings
from app.core.crypto import SecretBox
from app.learning.extract_process import stop_all
from app.learning.github import GitHubClient

log = logging.getLogger("app.learning.runner")

Job = tuple[str, int]  # ("ingest", source_id) | ("embed", source_id) | ("summary", session_id) | ("clean", user_id)


class LearningRunner:
    def __init__(self, sessionmaker, registry: ProviderRegistry, box: SecretBox, settings: Settings, github: GitHubClient):
        self._sessionmaker = sessionmaker
        self._registry = registry
        self._box = box
        self._settings = settings
        self._github = github
        self._queue: asyncio.Queue[Job] = asyncio.Queue()
        self._waiting: set[Job] = set()
        self._task: asyncio.Task | None = None

    async def start(self) -> None:
        async with self._sessionmaker() as db:
            for job in await self._ingest(db).pending_jobs():
                self.enqueue(*job)
        self._task = asyncio.create_task(self._worker(), name="learning-worker")

    def enqueue(self, kind: str, item_id: int) -> None:
        job = (kind, item_id)
        if job not in self._waiting:
            self._waiting.add(job)
            self._queue.put_nowait(job)

    async def stop(self) -> None:
        if self._task:
            self._task.cancel()
            stop_all()
            try:
                await self._task
            except asyncio.CancelledError:
                pass

    async def idle(self) -> None:
        """Wait until all queued work is done (used by tests)."""
        await self._queue.join()

    def _ingest(self, db):
        from app.services.learning_ingest import IngestService

        return IngestService(db, self._registry, self._box, self._settings, self._github)

    async def _worker(self) -> None:
        while True:
            job = await self._queue.get()
            # Removed before running, so a change made while it runs can queue it again.
            self._waiting.discard(job)
            try:
                await self._run(*job)
            except Exception:
                log.exception("learning worker error", extra={"job": job[0], "job_id": job[1]})
            finally:
                self._queue.task_done()

    async def _run(self, kind: str, item_id: int) -> None:
        async with self._sessionmaker() as db:
            if kind == "ingest":
                if await self._ingest(db).ingest(item_id):
                    self.enqueue("embed", item_id)
            elif kind == "embed":
                await self._ingest(db).embed(item_id)
            elif kind == "clean":
                await self._ingest(db).remove_unused_embeddings(item_id)
            elif kind == "summary":
                from app.services.learning_tutor import LearningTutor

                await LearningTutor(db, self._registry, self._box, self._settings, self).summarise(item_id)
