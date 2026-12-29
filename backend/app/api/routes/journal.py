"""Learning journal and learning activity. Only the reflection can use AI, and only when asked."""

from datetime import date

from fastapi import APIRouter, Depends, Query, Request, Response

from app.api.deps import current_user_id, learning_journal
from app.schemas.journal import (
    ActivityOut,
    EntryIn,
    EntryKind,
    EntryListOut,
    EntryOut,
    EntryUpdate,
    JournalSummaryOut,
    ReflectionIn,
    ReflectionOut,
    StudyTimeIn,
)
from app.services.learning_journal import LearningJournal

router = APIRouter(prefix="/learning", tags=["learning journal"])


@router.get("/journal", response_model=EntryListOut)
async def list_entries(
    q: str | None = Query(None, max_length=200),
    start: date | None = None,
    end: date | None = None,
    collection_id: int | None = Query(None, ge=1),
    topic_id: int | None = Query(None, ge=1),
    kind: EntryKind | None = None,
    understanding: int | None = Query(None, ge=1, le=5),
    drafts: bool | None = None,
    limit: int = Query(20, ge=1, le=100),
    offset: int = Query(0, ge=0, le=100_000),
    user_id: int = Depends(current_user_id),
    journal: LearningJournal = Depends(learning_journal),
):
    return await journal.entries(
        user_id, q=q, start=start, end=end, collection_id=collection_id, topic_id=topic_id, kind=kind, understanding=understanding, drafts=drafts, limit=limit, offset=offset
    )


@router.post("/journal", response_model=EntryOut, status_code=201)
async def create_entry(data: EntryIn, user_id: int = Depends(current_user_id), journal: LearningJournal = Depends(learning_journal)):
    return await journal.create(user_id, data)


@router.get("/journal/summary", response_model=JournalSummaryOut)
async def get_summary(user_id: int = Depends(current_user_id), journal: LearningJournal = Depends(learning_journal)):
    return await journal.summary(user_id)


@router.get("/journal/reflection", response_model=ReflectionOut)
async def get_reflection(user_id: int = Depends(current_user_id), journal: LearningJournal = Depends(learning_journal)):
    """Today's results and questions about them. Free."""
    return await journal.reflection(user_id)


@router.post("/journal/reflection", response_model=EntryOut, status_code=201)
async def save_reflection(data: ReflectionIn, request: Request, user_id: int = Depends(current_user_id), journal: LearningJournal = Depends(learning_journal)):
    """One AI call, or none with use_ai=false."""
    if data.use_ai:
        request.app.state.learning_ask_limiter.check(f"ask:{user_id}")
    return await journal.reflect(user_id, data)


@router.get("/journal/{entry_id}", response_model=EntryOut)
async def get_entry(entry_id: int, user_id: int = Depends(current_user_id), journal: LearningJournal = Depends(learning_journal)):
    return await journal.entry(user_id, entry_id)


@router.put("/journal/{entry_id}", response_model=EntryOut)
async def update_entry(entry_id: int, data: EntryUpdate, user_id: int = Depends(current_user_id), journal: LearningJournal = Depends(learning_journal)):
    return await journal.update(user_id, entry_id, data)


@router.delete("/journal/{entry_id}", status_code=204)
async def delete_entry(entry_id: int, user_id: int = Depends(current_user_id), journal: LearningJournal = Depends(learning_journal)) -> Response:
    await journal.delete(user_id, entry_id)
    return Response(status_code=204)


@router.get("/activity", response_model=ActivityOut)
async def get_activity(user_id: int = Depends(current_user_id), journal: LearningJournal = Depends(learning_journal)):
    """Measured study time and milestones. No AI."""
    return await journal.activity(user_id)


@router.post("/activity/time", status_code=204)
async def add_study_time(data: StudyTimeIn, user_id: int = Depends(current_user_id), journal: LearningJournal = Depends(learning_journal)) -> Response:
    await journal.add_time(user_id, data)
    return Response(status_code=204)
