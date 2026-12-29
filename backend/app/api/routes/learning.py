"""AI Learning Studio. Every route needs a login (router-level) and works only on the user's own records."""

from fastapi import APIRouter, Depends, Query, Request, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import current_user_id, get_db, learning_course, learning_lessons, learning_practice, learning_service, learning_tutor, learning_workbench
from app.core.errors import AppError
from app.schemas.learning import (
    AnswerIn,
    AskIn,
    AskOut,
    AttemptOut,
    CardIn,
    CardListOut,
    CardOut,
    CardRatingIn,
    CardUpdate,
    CollectionIn,
    CollectionListOut,
    CollectionOut,
    CollectionUpdate,
    LearningSessionOut,
    LearningUsageOut,
    LessonIn,
    LessonOut,
    LessonPageOut,
    NoteIn,
    NoteListOut,
    NoteOut,
    NoteUpdate,
    OutlineOut,
    PlanIn,
    PlanOut,
    PlanUpdate,
    PositionIn,
    PracticeIn,
    PracticeOut,
    QuizOut,
    RecapOut,
    RepoAddIn,
    RepoPreviewIn,
    RepoPreviewOut,
    ResourceListOut,
    ResourceOut,
    ResourceSearchIn,
    ResourceUpdate,
    ReviewIn,
    RevisionOut,
    SectionOut,
    SessionIn,
    SourceOut,
    TaskIn,
    TaskListOut,
    TaskOut,
    TaskReviewIn,
    TaskUpdate,
    TopicOrderIn,
    TopicOut,
    TopicPickIn,
    TopicUpdate,
)
from app.services.learning_course import LearningCourse
from app.services.learning_lessons import LearningLessons
from app.services.learning_practice import LearningPractice
from app.services.learning_service import LearningService
from app.services.learning_tutor import LearningTutor
from app.services.learning_workbench import LearningWorkbench
from app.services.learning_usage import usage_summary

router = APIRouter(prefix="/learning", tags=["learning"])


@router.get("/collections", response_model=CollectionListOut)
async def list_collections(user_id: int = Depends(current_user_id), svc: LearningService = Depends(learning_service)):
    return await svc.list_all(user_id)


@router.post("/collections", response_model=CollectionOut, status_code=201)
async def create_collection(data: CollectionIn, user_id: int = Depends(current_user_id), svc: LearningService = Depends(learning_service)):
    return await svc.create(user_id, data)


@router.get("/collections/{collection_id}", response_model=CollectionOut)
async def get_collection(collection_id: int, user_id: int = Depends(current_user_id), svc: LearningService = Depends(learning_service)):
    return await svc.get(user_id, collection_id)


@router.put("/collections/{collection_id}", response_model=CollectionOut)
async def update_collection(
    collection_id: int, data: CollectionUpdate, user_id: int = Depends(current_user_id), svc: LearningService = Depends(learning_service)
):
    """Rename, change the search mode, or give or withdraw consent to send this material to the AI provider."""
    return await svc.update(user_id, collection_id, data)


@router.delete("/collections/{collection_id}", status_code=204)
async def delete_collection(collection_id: int, user_id: int = Depends(current_user_id), svc: LearningService = Depends(learning_service)) -> Response:
    """Delete the collection with its files, index and conversations. Usage totals are kept."""
    await svc.delete(user_id, collection_id)
    return Response(status_code=204)


@router.post("/collections/{collection_id}/files", response_model=SourceOut, status_code=201)
async def upload_file(
    collection_id: int,
    request: Request,
    filename: str = Query(min_length=1, max_length=400),
    user_id: int = Depends(current_user_id),
    svc: LearningService = Depends(learning_service),
):
    """Body: the raw file. One file per request."""
    length = request.headers.get("content-length", "")
    if length == "0":
        raise AppError("This file is empty.", code="empty_file", status_code=422)
    return await svc.upload(user_id, collection_id, filename, request.stream())


@router.post("/github/preview", response_model=RepoPreviewOut)
async def preview_repository(
    data: RepoPreviewIn, request: Request, user_id: int = Depends(current_user_id), svc: LearningService = Depends(learning_service)
):
    """List a public repository's files, so the user can choose what to study. Nothing is saved."""
    request.app.state.learning_repo_limiter.check(f"repo:{user_id}")
    return await svc.preview_repo(data.url)


@router.post("/collections/{collection_id}/github", response_model=SourceOut, status_code=201)
async def add_repository(
    collection_id: int, data: RepoAddIn, user_id: int = Depends(current_user_id), svc: LearningService = Depends(learning_service)
):
    return await svc.add_repo(user_id, collection_id, data)


@router.get("/collections/{collection_id}/outline", response_model=OutlineOut)
async def get_outline(collection_id: int, user_id: int = Depends(current_user_id), svc: LearningService = Depends(learning_service)):
    return await svc.outline(user_id, collection_id)


@router.post("/collections/{collection_id}/session", response_model=LearningSessionOut)
async def open_session(
    collection_id: int, data: SessionIn, user_id: int = Depends(current_user_id), svc: LearningService = Depends(learning_service)
):
    """Continue the latest study session, or start a new conversation with {"fresh": true}."""
    return await svc.open_session(user_id, collection_id, fresh=data.fresh)


@router.get("/sources/{source_id}", response_model=SourceOut)
async def get_source(source_id: int, user_id: int = Depends(current_user_id), svc: LearningService = Depends(learning_service)):
    return await svc.source(user_id, source_id)


@router.post("/sources/{source_id}/reprocess", response_model=SourceOut)
async def reprocess_source(source_id: int, user_id: int = Depends(current_user_id), svc: LearningService = Depends(learning_service)):
    return await svc.reprocess(user_id, source_id)


@router.post("/sources/{source_id}/refresh", response_model=SourceOut)
async def refresh_source(
    source_id: int, request: Request, user_id: int = Depends(current_user_id), svc: LearningService = Depends(learning_service)
):
    """Update a GitHub repository to the latest commit of its branch."""
    request.app.state.learning_repo_limiter.check(f"repo:{user_id}")
    return await svc.refresh(user_id, source_id)


@router.delete("/sources/{source_id}", status_code=204)
async def delete_source(source_id: int, user_id: int = Depends(current_user_id), svc: LearningService = Depends(learning_service)) -> Response:
    await svc.delete_source(user_id, source_id)
    return Response(status_code=204)


@router.get("/sections/{section_id}", response_model=SectionOut)
async def get_section(section_id: int, user_id: int = Depends(current_user_id), svc: LearningService = Depends(learning_service)):
    return await svc.section(user_id, section_id)


@router.put("/sessions/{session_id}/position", status_code=204)
async def set_position(
    session_id: int, data: PositionIn, user_id: int = Depends(current_user_id), svc: LearningService = Depends(learning_service)
) -> Response:
    await svc.set_position(user_id, session_id, data.section_id)
    return Response(status_code=204)


@router.post("/sessions/{session_id}/ask", response_model=AskOut)
async def ask(
    session_id: int, data: AskIn, request: Request, user_id: int = Depends(current_user_id), tutor: LearningTutor = Depends(learning_tutor)
):
    """Ask about the material. Sends the question, a few matching passages and a short conversation memory to the AI provider."""
    request.app.state.learning_ask_limiter.check(f"ask:{user_id}")
    return await tutor.ask(user_id, session_id, data)


@router.get("/usage", response_model=LearningUsageOut)
async def get_usage(
    collection_id: int | None = None, session_id: int | None = None, user_id: int = Depends(current_user_id), db: AsyncSession = Depends(get_db)
):
    return await usage_summary(db, user_id, collection_id=collection_id, session_id=session_id)


# ---- guided learning --------------------------------------------------------
def _limit_ai(request: Request, user_id: int) -> None:
    request.app.state.learning_ask_limiter.check(f"ask:{user_id}")


@router.get("/collections/{collection_id}/plan", response_model=PlanOut)
async def get_plan(collection_id: int, user_id: int = Depends(current_user_id), course: LearningCourse = Depends(learning_course)):
    """The roadmap with progress. Without a plan, `origin` is "none"."""
    return await course.plan(user_id, collection_id)


@router.post("/collections/{collection_id}/plan", response_model=PlanOut)
async def create_plan(
    collection_id: int, data: PlanIn, request: Request, user_id: int = Depends(current_user_id), course: LearningCourse = Depends(learning_course)
):
    """Make or replace the plan. "ai" sends headings and first words to the AI provider; "outline" sends nothing."""
    if data.method == "ai":
        _limit_ai(request, user_id)
    return await course.create_plan(user_id, collection_id, data)


@router.put("/collections/{collection_id}/plan", response_model=PlanOut)
async def set_level(collection_id: int, data: PlanUpdate, user_id: int = Depends(current_user_id), course: LearningCourse = Depends(learning_course)):
    return await course.set_level(user_id, collection_id, data.level)


@router.post("/collections/{collection_id}/topics", response_model=TopicOut)
async def pick_topic(collection_id: int, data: TopicPickIn, user_id: int = Depends(current_user_id), course: LearningCourse = Depends(learning_course)):
    """The topic for one chosen section, made if there isn't one yet. No AI."""
    return await course.pick(user_id, collection_id, data.section_id)


@router.put("/collections/{collection_id}/topics/order", response_model=PlanOut)
async def reorder_topics(collection_id: int, data: TopicOrderIn, user_id: int = Depends(current_user_id), course: LearningCourse = Depends(learning_course)):
    return await course.reorder(user_id, collection_id, data.topic_ids)


@router.put("/topics/{topic_id}", response_model=TopicOut)
async def update_topic(topic_id: int, data: TopicUpdate, user_id: int = Depends(current_user_id), course: LearningCourse = Depends(learning_course)):
    """Rename, remember the place in the lesson, mark as completed or open it again."""
    return await course.update_topic(user_id, topic_id, data)


@router.delete("/topics/{topic_id}", status_code=204)
async def delete_topic(topic_id: int, user_id: int = Depends(current_user_id), course: LearningCourse = Depends(learning_course)) -> Response:
    await course.delete_topic(user_id, topic_id)
    return Response(status_code=204)


@router.get("/topics/{topic_id}/lessons", response_model=LessonPageOut)
async def get_lessons(
    topic_id: int, part: int = Query(default=1, ge=1), user_id: int = Depends(current_user_id), lessons: LearningLessons = Depends(learning_lessons)
):
    """Saved lesson and explanations of one part. Free."""
    return await lessons.page(user_id, topic_id, part)


@router.post("/topics/{topic_id}/lessons", response_model=LessonOut)
async def create_lesson(
    topic_id: int, data: LessonIn, request: Request, user_id: int = Depends(current_user_id), lessons: LearningLessons = Depends(learning_lessons)
):
    """The lesson or explanation; written by AI only if it isn't saved yet, or with `renew`."""
    _limit_ai(request, user_id)
    return await lessons.create(user_id, topic_id, data)


@router.get("/topics/{topic_id}/resources", response_model=ResourceListOut)
async def get_resources(topic_id: int, user_id: int = Depends(current_user_id), lessons: LearningLessons = Depends(learning_lessons)):
    return await lessons.resources(user_id, topic_id)


@router.post("/topics/{topic_id}/resources", response_model=ResourceListOut)
async def find_resources(
    topic_id: int, data: ResourceSearchIn, request: Request, user_id: int = Depends(current_user_id), lessons: LearningLessons = Depends(learning_lessons)
):
    """Search the web for the topic (only its title and objective are sent). Replaces results that weren't saved."""
    _limit_ai(request, user_id)
    return await lessons.find_resources(user_id, topic_id, data.wish)


@router.get("/collections/{collection_id}/resources", response_model=ResourceListOut)
async def saved_resources(collection_id: int, user_id: int = Depends(current_user_id), lessons: LearningLessons = Depends(learning_lessons)):
    return await lessons.saved_resources(user_id, collection_id)


@router.put("/resources/{resource_id}", response_model=ResourceOut)
async def save_resource(resource_id: int, data: ResourceUpdate, user_id: int = Depends(current_user_id), lessons: LearningLessons = Depends(learning_lessons)):
    return await lessons.save_resource(user_id, resource_id, data.saved)


# ---- practice ----------------------------------------------------------------
@router.get("/topics/{topic_id}/practice", response_model=PracticeOut)
async def get_practice(topic_id: int, user_id: int = Depends(current_user_id), practice: LearningPractice = Depends(learning_practice)):
    """Saved questions and cards of a topic, understanding and next revision. Free."""
    return await practice.practice(user_id, topic_id)


@router.post("/topics/{topic_id}/practice", response_model=PracticeOut)
async def make_practice(
    topic_id: int, data: PracticeIn, request: Request, user_id: int = Depends(current_user_id), practice: LearningPractice = Depends(learning_practice)
):
    """Write new questions and/or flashcards for one part of the topic."""
    _limit_ai(request, user_id)
    return await practice.make(user_id, topic_id, data)


@router.post("/topics/{topic_id}/quiz", response_model=QuizOut)
async def start_quiz(topic_id: int, user_id: int = Depends(current_user_id), practice: LearningPractice = Depends(learning_practice)):
    """Choose up to five saved questions. Free. The answers are not included."""
    return await practice.quiz(user_id, topic_id)


@router.post("/questions/{question_id}/answer", response_model=AttemptOut)
async def answer_question(question_id: int, data: AnswerIn, request: Request, user_id: int = Depends(current_user_id), practice: LearningPractice = Depends(learning_practice)):
    """Check an answer. Only answers in your own words need the AI."""
    if data.text:
        _limit_ai(request, user_id)
    return await practice.answer(user_id, question_id, data)


@router.delete("/questions/{question_id}", status_code=204)
async def delete_question(question_id: int, user_id: int = Depends(current_user_id), practice: LearningPractice = Depends(learning_practice)) -> Response:
    await practice.delete_question(user_id, question_id)
    return Response(status_code=204)


@router.post("/topics/{topic_id}/review", response_model=PracticeOut)
async def review_topic(topic_id: int, data: ReviewIn, user_id: int = Depends(current_user_id), practice: LearningPractice = Depends(learning_practice)):
    """Set the next revision date after a quiz, or after reading the recap."""
    return await practice.review_topic(user_id, topic_id, data)


@router.get("/topics/{topic_id}/recap", response_model=RecapOut)
async def get_recap(topic_id: int, user_id: int = Depends(current_user_id), practice: LearningPractice = Depends(learning_practice)):
    """Revision notes from saved lessons, cards and answers. Free."""
    return await practice.recap(user_id, topic_id)


@router.get("/topics/{topic_id}/cards", response_model=CardListOut)
async def get_topic_cards(topic_id: int, user_id: int = Depends(current_user_id), practice: LearningPractice = Depends(learning_practice)):
    return await practice.topic_cards(user_id, topic_id)


@router.get("/collections/{collection_id}/cards", response_model=CardListOut)
async def get_cards(collection_id: int, user_id: int = Depends(current_user_id), practice: LearningPractice = Depends(learning_practice)):
    return await practice.cards(user_id, collection_id)


@router.post("/collections/{collection_id}/cards", response_model=CardOut, status_code=201)
async def add_card(collection_id: int, data: CardIn, user_id: int = Depends(current_user_id), practice: LearningPractice = Depends(learning_practice)):
    return await practice.add_card(user_id, collection_id, data)


@router.put("/cards/{card_id}", response_model=CardOut)
async def update_card(card_id: int, data: CardUpdate, user_id: int = Depends(current_user_id), practice: LearningPractice = Depends(learning_practice)):
    return await practice.update_card(user_id, card_id, data)


@router.delete("/cards/{card_id}", status_code=204)
async def delete_card(card_id: int, user_id: int = Depends(current_user_id), practice: LearningPractice = Depends(learning_practice)) -> Response:
    await practice.delete_card(user_id, card_id)
    return Response(status_code=204)


@router.post("/cards/{card_id}/review", response_model=CardOut)
async def review_card(card_id: int, data: CardRatingIn, user_id: int = Depends(current_user_id), practice: LearningPractice = Depends(learning_practice)):
    return await practice.review_card(user_id, card_id, data.rating)


@router.get("/revision", response_model=RevisionOut)
async def get_revision(
    collection_id: int | None = Query(default=None), user_id: int = Depends(current_user_id), practice: LearningPractice = Depends(learning_practice)
):
    """What to revise now, in one collection or in all. Free."""
    return await practice.revision(user_id, collection_id)


# ---- notes and hands-on tasks ------------------------------------------------

@router.get("/collections/{collection_id}/notes", response_model=NoteListOut)
async def get_notes(collection_id: int, user_id: int = Depends(current_user_id), bench: LearningWorkbench = Depends(learning_workbench)):
    return await bench.notes(user_id, collection_id)


@router.post("/collections/{collection_id}/notes", response_model=NoteOut, status_code=201)
async def add_note(collection_id: int, data: NoteIn, user_id: int = Depends(current_user_id), bench: LearningWorkbench = Depends(learning_workbench)):
    return await bench.add_note(user_id, collection_id, data)


@router.put("/notes/{note_id}", response_model=NoteOut)
async def update_note(note_id: int, data: NoteUpdate, user_id: int = Depends(current_user_id), bench: LearningWorkbench = Depends(learning_workbench)):
    return await bench.update_note(user_id, note_id, data)


@router.delete("/notes/{note_id}", status_code=204)
async def delete_note(note_id: int, user_id: int = Depends(current_user_id), bench: LearningWorkbench = Depends(learning_workbench)) -> Response:
    await bench.delete_note(user_id, note_id)
    return Response(status_code=204)


@router.get("/topics/{topic_id}/tasks", response_model=TaskListOut)
async def get_tasks(topic_id: int, user_id: int = Depends(current_user_id), bench: LearningWorkbench = Depends(learning_workbench)):
    return await bench.tasks(user_id, topic_id)


@router.post("/topics/{topic_id}/tasks", response_model=TaskOut)
async def create_task(
    topic_id: int, data: TaskIn, request: Request, user_id: int = Depends(current_user_id), bench: LearningWorkbench = Depends(learning_workbench)
):
    """Write a hands-on task with hints."""
    _limit_ai(request, user_id)
    return await bench.create_task(user_id, topic_id, data)


@router.put("/tasks/{task_id}", response_model=TaskOut)
async def update_task(task_id: int, data: TaskUpdate, user_id: int = Depends(current_user_id), bench: LearningWorkbench = Depends(learning_workbench)):
    return await bench.update_task(user_id, task_id, data)


@router.delete("/tasks/{task_id}", status_code=204)
async def delete_task(task_id: int, user_id: int = Depends(current_user_id), bench: LearningWorkbench = Depends(learning_workbench)) -> Response:
    await bench.delete_task(user_id, task_id)
    return Response(status_code=204)


@router.post("/tasks/{task_id}/hint", response_model=TaskOut)
async def next_hint(task_id: int, user_id: int = Depends(current_user_id), bench: LearningWorkbench = Depends(learning_workbench)):
    """Show the next hint. Free."""
    return await bench.next_hint(user_id, task_id)


@router.post("/tasks/{task_id}/solution", response_model=TaskOut)
async def show_solution(task_id: int, request: Request, user_id: int = Depends(current_user_id), bench: LearningWorkbench = Depends(learning_workbench)):
    """Written by the AI the first time, then saved."""
    _limit_ai(request, user_id)
    return await bench.solution(user_id, task_id)


@router.post("/tasks/{task_id}/review", response_model=TaskOut)
async def review_work(
    task_id: int, data: TaskReviewIn, request: Request, user_id: int = Depends(current_user_id), bench: LearningWorkbench = Depends(learning_workbench)
):
    """The mentor reads the work. It is never executed."""
    _limit_ai(request, user_id)
    return await bench.review(user_id, task_id, data)
