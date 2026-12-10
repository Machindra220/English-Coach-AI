"""In-process background worker for session analysis and Presentation Coach plans.

A single local user doesn't need a separate job queue service. Reports and plans
are persisted with a status, so work left pending by a restart is picked up again
at startup.
"""

import asyncio
import logging

from app.ai_providers.registry import ProviderRegistry
from app.core.crypto import SecretBox

log = logging.getLogger("app.analysis.runner")

Job = tuple[str, int]  # ("report", report_id) | ("plan", presentation_session_id)


class AnalysisRunner:
    def __init__(self, sessionmaker, registry: ProviderRegistry, box: SecretBox):
        self._sessionmaker = sessionmaker
        self._registry = registry
        self._box = box
        self._queue: asyncio.Queue[Job] = asyncio.Queue()
        self._queued: set[Job] = set()
        self._task: asyncio.Task | None = None

    async def start(self) -> None:
        from app.services.analysis_service import AnalysisService
        from app.services.presentation_plan_service import PresentationPlanService

        self._task = asyncio.create_task(self._worker(), name="analysis-worker")
        async with self._sessionmaker() as db:
            for report_id in await AnalysisService(db, self._registry, self._box).pending_report_ids():
                self.enqueue(report_id)
            for pres_id in await PresentationPlanService(db, self._registry, self._box).pending_ids():
                self.enqueue_plan(pres_id)

    def enqueue(self, report_id: int) -> None:
        self._put(("report", report_id))

    def enqueue_plan(self, presentation_id: int) -> None:
        self._put(("plan", presentation_id))

    def _put(self, job: Job) -> None:
        if job in self._queued:
            return
        self._queued.add(job)
        self._queue.put_nowait(job)

    async def stop(self) -> None:
        if self._task:
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass

    async def _worker(self) -> None:
        while True:
            job = await self._queue.get()
            try:
                await self.run_job(job)
            except Exception:
                log.exception("analysis worker error", extra={"job": job[0], "job_id": job[1]})
            finally:
                self._queued.discard(job)
                self._queue.task_done()

    async def run_job(self, job: Job) -> None:
        from app.models import SessionReport
        from app.services.analysis_service import AnalysisService
        from app.services.presentation_plan_service import PresentationPlanService

        kind, job_id = job
        async with self._sessionmaker() as db:
            if kind == "plan":
                await PresentationPlanService(db, self._registry, self._box).run(job_id)
                return
            await AnalysisService(db, self._registry, self._box).run(job_id)
            report = await db.get(SessionReport, job_id)
            if report is not None:
                # Presentation Coach plans waiting for this report can go now.
                for pres_id in await PresentationPlanService(db, self._registry, self._box).after_report(report.session_id):
                    self.enqueue_plan(pres_id)
