"""In-process background worker for session analysis.

A single local user doesn't need a separate job queue service. Reports are
persisted with a status, so work left pending by a restart is picked up again
at startup.
"""

import asyncio
import logging

from app.ai_providers.registry import ProviderRegistry
from app.core.crypto import SecretBox

log = logging.getLogger("app.analysis.runner")


class AnalysisRunner:
    def __init__(self, sessionmaker, registry: ProviderRegistry, box: SecretBox):
        self._sessionmaker = sessionmaker
        self._registry = registry
        self._box = box
        self._queue: asyncio.Queue[int] = asyncio.Queue()
        self._queued: set[int] = set()
        self._task: asyncio.Task | None = None

    async def start(self) -> None:
        from app.services.analysis_service import AnalysisService

        self._task = asyncio.create_task(self._worker(), name="analysis-worker")
        async with self._sessionmaker() as db:
            for report_id in await AnalysisService(db, self._registry, self._box).pending_report_ids():
                self.enqueue(report_id)

    def enqueue(self, report_id: int) -> None:
        if report_id in self._queued:
            return
        self._queued.add(report_id)
        self._queue.put_nowait(report_id)

    async def stop(self) -> None:
        if self._task:
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass

    async def _worker(self) -> None:
        from app.services.analysis_service import AnalysisService

        while True:
            report_id = await self._queue.get()
            try:
                async with self._sessionmaker() as db:
                    await AnalysisService(db, self._registry, self._box).run(report_id)
            except Exception:
                log.exception("analysis worker error", extra={"report_id": report_id})
            finally:
                self._queued.discard(report_id)
                self._queue.task_done()
