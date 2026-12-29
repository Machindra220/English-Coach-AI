import type {
  AskIn,
  Attempt,
  CardRating,
  CollectionIn,
  Felt,
  Flashcard,
  HandsOnTask,
  LearningCollection,
  LearningMessage,
  LearningNote,
  LearningOutline,
  LearningPlan,
  LearningResource,
  LearningResources,
  LearningSection,
  LearningSession,
  LearningSource,
  LearningTopic,
  LearningUsage,
  Lesson,
  LessonPage,
  LessonVariant,
  Level,
  NoteIn,
  Practice,
  Quiz,
  Recap,
  RepoPreview,
  Revision,
} from "@/types/learning";
import { request, uploadFile } from "./client";

const post = (body?: unknown): RequestInit => ({ method: "POST", body: body === undefined ? undefined : JSON.stringify(body) });
const put = (body: unknown): RequestInit => ({ method: "PUT", body: JSON.stringify(body) });

/** Longer than the backend waits for the AI provider, so its own error message arrives first. */
const ASK_TIMEOUT_MS = 150_000;
/** GitHub needs three requests, each of which may be slow. */
const GITHUB_TIMEOUT_MS = 90_000;

export const learningApi = {
  collections: () => request<{ items: LearningCollection[] }>("/learning/collections"),
  collection: (id: number) => request<LearningCollection>(`/learning/collections/${id}`),
  createCollection: (data: CollectionIn) => request<LearningCollection>("/learning/collections", post(data)),
  updateCollection: (id: number, data: Partial<CollectionIn>) => request<LearningCollection>(`/learning/collections/${id}`, put(data)),
  deleteCollection: (id: number) => request<void>(`/learning/collections/${id}`, { method: "DELETE" }),

  uploadFile: (collectionId: number, file: File, onProgress?: (percent: number) => void) =>
    uploadFile<LearningSource>(`/learning/collections/${collectionId}/files?filename=${encodeURIComponent(file.name)}`, file, onProgress),
  previewRepo: (url: string) => request<RepoPreview>("/learning/github/preview", post({ url }), GITHUB_TIMEOUT_MS),
  addRepo: (collectionId: number, data: { url: string; branch: string; commit_sha: string; paths: string[] }) =>
    request<LearningSource>(`/learning/collections/${collectionId}/github`, post(data)),

  reprocess: (sourceId: number) => request<LearningSource>(`/learning/sources/${sourceId}/reprocess`, post()),
  refresh: (sourceId: number) => request<LearningSource>(`/learning/sources/${sourceId}/refresh`, post(), GITHUB_TIMEOUT_MS),
  deleteSource: (sourceId: number) => request<void>(`/learning/sources/${sourceId}`, { method: "DELETE" }),

  outline: (collectionId: number) => request<LearningOutline>(`/learning/collections/${collectionId}/outline`),
  section: (id: number) => request<LearningSection>(`/learning/sections/${id}`),
  openSession: (collectionId: number, fresh = false) => request<LearningSession>(`/learning/collections/${collectionId}/session`, post({ fresh })),
  setPosition: (sessionId: number, sectionId: number) => request<void>(`/learning/sessions/${sessionId}/position`, put({ section_id: sectionId })),
  ask: (sessionId: number, data: AskIn) =>
    request<{ question: LearningMessage; answer: LearningMessage }>(`/learning/sessions/${sessionId}/ask`, post(data), ASK_TIMEOUT_MS),

  plan: (collectionId: number) => request<LearningPlan>(`/learning/collections/${collectionId}/plan`),
  createPlan: (collectionId: number, data: { method: "ai" | "outline" | "goal"; level: Level; goal?: string }) =>
    request<LearningPlan>(`/learning/collections/${collectionId}/plan`, post(data), ASK_TIMEOUT_MS),
  setLevel: (collectionId: number, level: Level) => request<LearningPlan>(`/learning/collections/${collectionId}/plan`, put({ level })),
  pickTopic: (collectionId: number, sectionId: number) => request<LearningTopic>(`/learning/collections/${collectionId}/topics`, post({ section_id: sectionId })),
  orderTopics: (collectionId: number, topicIds: number[]) =>
    request<LearningPlan>(`/learning/collections/${collectionId}/topics/order`, put({ topic_ids: topicIds })),
  updateTopic: (topicId: number, data: { title?: string; status?: "in_progress" | "completed"; felt?: Felt; part?: number; step?: number }) =>
    request<LearningTopic>(`/learning/topics/${topicId}`, put(data)),
  deleteTopic: (topicId: number) => request<void>(`/learning/topics/${topicId}`, { method: "DELETE" }),
  lessons: (topicId: number, part: number) => request<LessonPage>(`/learning/topics/${topicId}/lessons?part=${part}`),
  createLesson: (topicId: number, data: { part: number; variant: LessonVariant; renew?: boolean }) =>
    request<Lesson>(`/learning/topics/${topicId}/lessons`, post(data), ASK_TIMEOUT_MS),
  resources: (topicId: number) => request<LearningResources>(`/learning/topics/${topicId}/resources`),
  findResources: (topicId: number, wish: string) => request<LearningResources>(`/learning/topics/${topicId}/resources`, post({ wish }), ASK_TIMEOUT_MS),
  savedResources: (collectionId: number) => request<LearningResources>(`/learning/collections/${collectionId}/resources`),
  saveResource: (id: number, saved: boolean) => request<LearningResource>(`/learning/resources/${id}`, put({ saved })),

  practice: (topicId: number) => request<Practice>(`/learning/topics/${topicId}/practice`),
  makePractice: (topicId: number, data: { part: number; want: "both" | "questions" | "cards" }) =>
    request<Practice>(`/learning/topics/${topicId}/practice`, post(data), ASK_TIMEOUT_MS),
  startQuiz: (topicId: number) => request<Quiz>(`/learning/topics/${topicId}/quiz`, post()),
  answerQuestion: (id: number, data: { round: string; choice?: number; text?: string }) =>
    request<Attempt>(`/learning/questions/${id}/answer`, post(data), ASK_TIMEOUT_MS),
  deleteQuestion: (id: number) => request<void>(`/learning/questions/${id}`, { method: "DELETE" }),
  reviewTopic: (topicId: number, round?: string) => request<Practice>(`/learning/topics/${topicId}/review`, post({ round })),
  recap: (topicId: number) => request<Recap>(`/learning/topics/${topicId}/recap`),
  topicCards: (topicId: number) => request<{ items: Flashcard[] }>(`/learning/topics/${topicId}/cards`),
  addCard: (collectionId: number, data: { front: string; back: string; topic_id?: number }) => request<Flashcard>(`/learning/collections/${collectionId}/cards`, post(data)),
  updateCard: (id: number, data: { front: string; back: string }) => request<Flashcard>(`/learning/cards/${id}`, put(data)),
  deleteCard: (id: number) => request<void>(`/learning/cards/${id}`, { method: "DELETE" }),
  reviewCard: (id: number, rating: CardRating) => request<Flashcard>(`/learning/cards/${id}/review`, post({ rating })),
  revision: (collectionId?: number) => request<Revision>(`/learning/revision${collectionId ? `?collection_id=${collectionId}` : ""}`),

  notes: (collectionId: number) => request<{ items: LearningNote[] }>(`/learning/collections/${collectionId}/notes`),
  addNote: (collectionId: number, data: NoteIn) => request<LearningNote>(`/learning/collections/${collectionId}/notes`, post(data)),
  updateNote: (id: number, data: { title?: string; body?: string; done?: boolean }) => request<LearningNote>(`/learning/notes/${id}`, put(data)),
  deleteNote: (id: number) => request<void>(`/learning/notes/${id}`, { method: "DELETE" }),

  tasks: (topicId: number) => request<{ items: HandsOnTask[] }>(`/learning/topics/${topicId}/tasks`),
  createTask: (topicId: number, data: { size: "exercise" | "project"; wish?: string }) =>
    request<HandsOnTask>(`/learning/topics/${topicId}/tasks`, post(data), ASK_TIMEOUT_MS),
  updateTask: (id: number, data: { done?: boolean; submission?: string }) => request<HandsOnTask>(`/learning/tasks/${id}`, put(data)),
  deleteTask: (id: number) => request<void>(`/learning/tasks/${id}`, { method: "DELETE" }),
  nextHint: (id: number) => request<HandsOnTask>(`/learning/tasks/${id}/hint`, post()),
  solution: (id: number) => request<HandsOnTask>(`/learning/tasks/${id}/solution`, post(), ASK_TIMEOUT_MS),
  reviewWork: (id: number, data: { submission: string; deep: boolean }) => request<HandsOnTask>(`/learning/tasks/${id}/review`, post(data), ASK_TIMEOUT_MS),

  usage: (filter: { collectionId?: number; sessionId?: number } = {}) => {
    const q = filter.sessionId ? `?session_id=${filter.sessionId}` : filter.collectionId ? `?collection_id=${filter.collectionId}` : "";
    return request<LearningUsage>(`/learning/usage${q}`);
  },
};
