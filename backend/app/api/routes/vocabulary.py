from fastapi import APIRouter, Depends, Query, Response

from app.api.deps import current_user_id, vocabulary_service
from app.schemas.coaching import VocabularyListOut, VocabularyOut, VocabularyStatusIn
from app.services.vocabulary_service import VocabularyService

router = APIRouter(prefix="/vocabulary", tags=["vocabulary"])


@router.get("", response_model=VocabularyListOut)
async def list_vocabulary(
    status: str = Query("all", pattern="^(new|learned|all)$"),
    q: str | None = Query(None, max_length=200),
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
    user_id: int = Depends(current_user_id),
    svc: VocabularyService = Depends(vocabulary_service),
):
    return await svc.list(user_id, status=status, q=q, limit=limit, offset=offset)


@router.put("/{vocab_id}/status", response_model=VocabularyOut)
async def set_status(
    vocab_id: int, data: VocabularyStatusIn, user_id: int = Depends(current_user_id), svc: VocabularyService = Depends(vocabulary_service)
):
    return VocabularyOut.model_validate(await svc.set_status(user_id, vocab_id, data.status))


@router.get("/{vocab_id}/speech")
async def speech(vocab_id: int, user_id: int = Depends(current_user_id), svc: VocabularyService = Depends(vocabulary_service)) -> Response:
    """The example sentence spoken in the coach's voice (cached after the first time)."""
    audio, media_type = await svc.speech(user_id, vocab_id)
    return Response(content=audio, media_type=media_type, headers={"Cache-Control": "private, max-age=86400"})
