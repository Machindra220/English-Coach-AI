from fastapi import APIRouter, Depends, Query, Request, Response

from app.api.deps import current_user_id, writing_service
from app.schemas.writing import ExerciseAnswerIn, ExerciseResultOut, WritingIn, WritingListOut, WritingOut
from app.services.writing_service import WritingService

router = APIRouter(prefix="/writing", tags=["writing"])


@router.post("", response_model=WritingOut, status_code=201)
async def submit(data: WritingIn, request: Request, user_id: int = Depends(current_user_id), svc: WritingService = Depends(writing_service)):
    """Correct a piece of writing. Sends the text to the selected AI provider."""
    request.app.state.writing_limiter.check(f"writing:{user_id}")
    return await svc.submit(user_id, data)


@router.get("", response_model=WritingListOut)
async def list_writing(
    limit: int = Query(20, ge=1, le=100),
    offset: int = Query(0, ge=0),
    user_id: int = Depends(current_user_id),
    svc: WritingService = Depends(writing_service),
):
    return await svc.list(user_id, limit=limit, offset=offset)


@router.get("/{submission_id}", response_model=WritingOut)
async def get_writing(submission_id: int, user_id: int = Depends(current_user_id), svc: WritingService = Depends(writing_service)):
    return await svc.get(user_id, submission_id)


@router.delete("/{submission_id}", status_code=204)
async def delete_writing(submission_id: int, user_id: int = Depends(current_user_id), svc: WritingService = Depends(writing_service)) -> Response:
    await svc.delete(user_id, submission_id)
    return Response(status_code=204)


@router.post("/{submission_id}/exercises/{index}/attempts", response_model=ExerciseResultOut)
async def check_exercise(
    submission_id: int,
    index: int,
    data: ExerciseAnswerIn,
    request: Request,
    user_id: int = Depends(current_user_id),
    svc: WritingService = Depends(writing_service),
):
    request.app.state.practice_limiter.check(f"writing-ex:{user_id}")
    return await svc.check_exercise(user_id, submission_id, index, data.answer)
