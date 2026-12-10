"""AI Presentation Coach sessions. Stores the browser's numeric summary.

Voice modes link the voice conversation; the improvement plan itself is written by
PresentationPlanService in the background runner."""

import json
from collections import Counter
from datetime import timedelta

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError, NotFoundError
from app.core.time import as_utc, utcnow
from app.models import PracticeSession, PresentationSession, SessionReport
from app.prompts.catalog import PRESENTATION_TOPIC_BY_MODE
from app.schemas.presentation import (
    Improvement,
    PresentationMetrics,
    PresentationPlanOut,
    PresentationProgressOut,
    ProgressPoint,
    AreaCount,
    PresentationSessionIn,
    PresentationSessionListOut,
    PresentationSessionOut,
    PresentationSessionSummaryOut,
)


class PresentationService:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def create(self, user_id: int, data: PresentationSessionIn) -> PresentationSession:
        if data.mode == "camera_only" and data.practice_session_id is not None:
            raise AppError("Camera-only practice has no voice conversation to link.", code="invalid_link", status_code=422)
        if data.practice_session_id is not None:
            linked = await self.db.get(PracticeSession, data.practice_session_id)
            if linked is None or linked.user_id != user_id:
                raise NotFoundError("Voice session not found.")
            if linked.topic_key != PRESENTATION_TOPIC_BY_MODE.get(data.mode):
                raise AppError("That voice session wasn't a Presentation Coach session in this mode.", code="invalid_link", status_code=422)
            taken = (
                await self.db.execute(select(PresentationSession.id).where(PresentationSession.practice_session_id == linked.id))
            ).first()
            if taken:
                raise AppError("That voice session is already linked to another practice.", code="already_linked", status_code=409)
        row = PresentationSession(
            user_id=user_id,
            scenario=data.scenario,
            topic=(data.topic or "").strip() or None,
            posture_mode=data.posture_mode,
            coach=data.coach,
            planned_duration_sec=data.planned_duration_sec,
            duration_sec=data.duration_sec,
            analysed_sec=min(data.analysed_sec, float(data.duration_sec)),
            end_reason=data.end_reason,
            data_quality=data.data_quality,
            metrics_json=data.metrics.model_dump_json(),
            highlights_json=json.dumps(data.highlights),
            improvements_json=json.dumps([i.model_dump() for i in data.improvements]),
            exercises_json=json.dumps(data.exercises),
            tips_shown=data.tips_shown,
            client_version=data.client_version,
            started_at=data.started_at,
            mode=data.mode,
            practice_session_id=data.practice_session_id,
            plan_status="none",
        )
        self.db.add(row)
        await self.db.commit()
        await self.db.refresh(row)
        return row

    async def list(self, user_id: int, *, limit: int, offset: int) -> PresentationSessionListOut:
        where = PresentationSession.user_id == user_id
        total = (await self.db.execute(select(func.count()).select_from(PresentationSession).where(where))).scalar_one()
        rows = (
            await self.db.execute(
                select(PresentationSession)
                .where(where)
                .order_by(PresentationSession.started_at.desc(), PresentationSession.id.desc())
                .limit(limit)
                .offset(offset)
            )
        ).scalars()
        return PresentationSessionListOut(items=[PresentationSessionSummaryOut.model_validate(r) for r in rows], total=total)

    async def progress(self, user_id: int, *, mode: str | None, days: int | None) -> PresentationProgressOut:
        """Trends over time, computed from the stored numbers. Sessions with too little data are
        counted in the totals but left out of the trend points."""
        now = utcnow()
        stmt = select(PresentationSession).where(PresentationSession.user_id == user_id)
        if mode:
            stmt = stmt.where(PresentationSession.mode == mode)
        if days:
            stmt = stmt.where(PresentationSession.started_at >= now - timedelta(days=days))
        rows = list((await self.db.execute(stmt.order_by(PresentationSession.started_at, PresentationSession.id))).scalars())

        month_start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        last_month_start = (month_start - timedelta(days=1)).replace(day=1)
        this_m = last_m = 0.0
        points: list[ProgressPoint] = []
        areas: Counter[str] = Counter()
        for r in rows:
            started = as_utc(r.started_at)
            if started >= month_start:
                this_m += r.duration_sec / 60
            elif started >= last_month_start:
                last_m += r.duration_sec / 60
            if r.data_quality == "insufficient":
                continue
            m = PresentationMetrics.model_validate_json(r.metrics_json)
            minutes = r.analysed_sec / 60
            points.append(
                ProgressPoint(
                    id=r.id,
                    started_at=started,
                    mode=r.mode,
                    data_quality=r.data_quality,
                    duration_sec=r.duration_sec,
                    facing_camera_pct=m.head.facing_camera_pct if m.head.available else None,
                    looking_down_pct=m.head.looking_down_pct if m.head.available else None,
                    shoulders_level_pct=m.posture.shoulders_level_pct if m.posture.available else None,
                    out_of_frame_per_min=round(m.framing.out_of_frame_events / minutes, 2) if minutes >= 0.5 else None,
                )
            )
            areas.update({i["area"] for i in json.loads(r.improvements_json or "[]")})
        return PresentationProgressOut(
            sessions=len(rows),
            usable_sessions=len(points),
            practice_minutes=round(sum(r.duration_sec for r in rows) / 60, 1),
            this_month_minutes=round(this_m, 1),
            last_month_minutes=round(last_m, 1),
            points=points,
            frequent_areas=[AreaCount(area=a, sessions=n) for a, n in areas.most_common(6)],
        )

    async def get(self, user_id: int, session_id: int) -> PresentationSessionOut:
        return await self.to_out(await self._get(user_id, session_id))

    async def to_out(self, row: PresentationSession) -> PresentationSessionOut:
        report_status = None
        if row.practice_session_id is not None:
            report_status = (
                await self.db.execute(select(SessionReport.status).where(SessionReport.session_id == row.practice_session_id))
            ).scalar_one_or_none()
        return _full(row, report_status)

    async def delete(self, user_id: int, session_id: int) -> None:
        await self.db.delete(await self._get(user_id, session_id))
        await self.db.commit()

    async def _get(self, user_id: int, session_id: int) -> PresentationSession:
        row = await self.db.get(PresentationSession, session_id)
        if row is None or row.user_id != user_id:
            raise NotFoundError("Presentation session not found.")
        return row


def _full(row: PresentationSession, report_status: str | None) -> PresentationSessionOut:
    base = PresentationSessionSummaryOut.model_validate(row).model_dump()
    return PresentationSessionOut(
        **base,
        planned_duration_sec=row.planned_duration_sec,
        metrics=PresentationMetrics.model_validate_json(row.metrics_json),
        highlights=json.loads(row.highlights_json or "[]"),
        improvements=[Improvement.model_validate(i) for i in json.loads(row.improvements_json or "[]")],
        exercises=json.loads(row.exercises_json or "[]"),
        tips_shown=row.tips_shown,
        client_version=row.client_version,
        plan=PresentationPlanOut.model_validate_json(row.plan_json) if row.plan_json and row.plan_status == "completed" else None,
        plan_error=row.plan_error,
        plan_model=row.plan_model,
        plan_cost_usd=row.plan_cost_usd,
        report_status=report_status,
    )
