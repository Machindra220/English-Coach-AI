/** AI Learning Studio: mirrors backend/app/schemas/learning.py. */

export type SearchMode = "hybrid" | "keyword";
export type SourceStatus = "pending" | "processing" | "ready" | "no_text" | "failed";

export interface LearningSource {
  id: number;
  collection_id: number;
  kind: "file" | "github";
  title: string;
  status: SourceStatus;
  progress: number;
  error_message: string | null;
  notes: string[];
  version: number;
  processed_at: string | null;
  embedding_status: "none" | "pending" | "ready" | "failed";
  embedding_error: string | null;
  extension: string | null;
  size_bytes: number;
  repo_url: string | null;
  branch: string | null;
  commit_sha: string | null;
  file_count: number;
  page_count: number | null;
  created_at: string;
}

export interface LearningCollection {
  id: number;
  title: string;
  description: string | null;
  search_mode: SearchMode;
  consent: { provider: string; provider_name: string; given: boolean; given_at: string | null };
  sources: LearningSource[];
  section_count: number;
  question_count: number;
  current_section_id: number | null;
  current_section_title: string | null;
  last_active_at: string | null;
  created_at: string;
  topic_count: number;
  completed_topic_count: number;
  current_topic_id: number | null;
  current_topic_title: string | null;
}

export interface OutlineSection {
  id: number;
  level: number;
  title: string;
  page_start: number | null;
  page_end: number | null;
  line_start: number | null;
  line_end: number | null;
  has_text: boolean;
}

export interface OutlineDocument {
  id: number;
  source_id: number;
  path: string;
  title: string;
  kind: string;
  sections: OutlineSection[];
}

export interface LearningOutline {
  documents: OutlineDocument[];
}

export interface LearningSection extends Omit<OutlineSection, "has_text"> {
  collection_id: number;
  source_id: number;
  document_title: string;
  document_path: string;
  kind: string;
  content: string;
  source_url: string | null;
}

export interface RepoPreview {
  url: string;
  owner: string;
  name: string;
  description: string | null;
  branch: string;
  commit_sha: string;
  files: { path: string; size: number; kind: string }[];
  suggested: string[];
  excluded: Record<string, number>;
  truncated: boolean;
  max_files: number;
}

export interface Citation {
  number: number;
  label: string;
  section_id: number | null;
  excerpt: string;
}

export interface LearningMessage {
  id: number;
  role: "user" | "assistant";
  content: string;
  section_id: number | null;
  deep: boolean;
  citations: Citation[];
  general_knowledge: string | null;
  coverage: "full" | "partial" | "none" | null;
  passages_sent: number | null;
  usage: { model: string; input_tokens: number | null; output_tokens: number | null; estimated_cost_usd: number | null } | null;
  created_at: string;
}

export interface LearningSession {
  id: number;
  collection_id: number;
  current_section_id: number | null;
  last_active_at: string;
  messages: LearningMessage[];
}

export interface AskIn {
  question: string;
  section_id?: number | null;
  topic_id?: number;
  scope: "auto" | "section";
  deep: boolean;
  request_id?: string;
}

export interface LearningUsage {
  calls: number;
  input_tokens: number;
  output_tokens: number;
  total_tokens: number;
  unreported_calls: number;
  estimated_cost_usd: number | null;
  /** Speech, which is never part of the token counts. Missing or null: none, or not reported. */
  audio_seconds?: number | null;
  audio_tokens?: number | null;
  rows: {
    operation: string;
    label: string;
    model: string;
    calls: number;
    failed_calls: number;
    input_tokens: number;
    output_tokens: number;
    unreported_calls: number;
    estimated_cost_usd: number | null;
    audio_seconds?: number | null;
    audio_tokens?: number | null;
  }[];
  note: string;
}

export interface CollectionIn {
  title: string;
  description?: string;
  search_mode: SearchMode;
  consent: boolean;
}

// ---- guided learning ---------------------------------------------------------
export type Level = "beginner" | "intermediate" | "advanced";
export type Felt = "easy" | "ok" | "hard";
export type LessonVariant = "lesson" | "again" | "simple" | "examples" | "deep" | "diagram" | "code";

export interface LearningTopic {
  id: number;
  module: string | null;
  title: string;
  objective: string | null;
  completion: string | null;
  difficulty: Level | null;
  minutes: number;
  prerequisites: number[];
  picked: boolean;
  status: "not_started" | "in_progress" | "completed";
  part: number;
  parts: number;
  step: number;
  is_code: boolean;
  section_ids: number[];
  last_studied_at: string | null;
  completed_at: string | null;
  source_updated: boolean;
  /** Subtopics of a goal without material; empty for topics from the material. */
  points: string[];
  felt: Felt | null;
  review_due_at: string | null;
}

export interface LearningPlan {
  collection_id: number;
  origin: "ai" | "outline" | "goal" | "none";
  level: Level;
  goal: string | null;
  topics: LearningTopic[];
  completed: number;
  current_topic_id: number | null;
  uncovered: number[];
}

export interface Diagram {
  title: string;
  nodes: { id: string; label: string }[];
  edges: { from: string; to: string; label: string }[];
}

export interface LessonQuestion {
  question: string;
  options: string[];
  answer: number;
  why: string;
}

export interface LessonContent {
  introduction: string;
  simple: string;
  how_it_works: string;
  example: string;
  diagram: Diagram | null;
  hands_on: string;
  mistakes: string[];
  questions: LessonQuestion[];
  takeaways: string[];
}

export interface ExplanationContent {
  text: string;
  diagram: Diagram | null;
}

interface LessonBase {
  part: number;
  citations: Citation[];
  outdated: "source" | "settings" | null;
  created_at: string;
  usage: { model: string; input_tokens: number | null; output_tokens: number | null; estimated_cost_usd: number | null };
}
export type MainLesson = LessonBase & { variant: "lesson"; content: LessonContent };
export type Explanation = LessonBase & { variant: Exclude<LessonVariant, "lesson">; content: ExplanationContent };
export type Lesson = MainLesson | Explanation;

export interface LessonPage {
  part: number;
  parts: number;
  lessons: Lesson[];
}

export interface LearningResource {
  id: number;
  topic_id: number | null;
  topic_title: string;
  title: string;
  url: string;
  kind: string;
  level: Level;
  official: boolean;
  paid: boolean;
  why: string;
  link_ok: boolean;
  saved: boolean;
  created_at: string;
}

export interface LearningResources {
  items: LearningResource[];
  available: boolean;
  message: string | null;
}

// ---- practice ------------------------------------------------------------------
export type Understanding = "not_started" | "learning" | "needs_practice" | "developing" | "proficient" | "strong";

export interface Practice {
  topic_id: number;
  questions: number;
  outdated_questions: number;
  answered: number;
  understanding: Understanding;
  average: number | null;
  parts: number;
  parts_with_questions: number[];
  cards: number;
  due_cards: number;
  felt: Felt | null;
  review_due_at: string | null;
  reviewed_at: string | null;
}

export interface QuizQuestion {
  id: number;
  kind: "choice" | "truefalse" | "short" | "explain" | "scenario" | "practical";
  question: string;
  options: string[];
  section_id: number | null;
}

export interface Quiz {
  topic_id: number;
  round: string;
  questions: QuizQuestion[];
}

export interface Attempt {
  question_id: number;
  score: number;
  answer: number | null;
  model_answer: string | null;
  why: string;
  feedback: string | null;
  points: { text: string; met: boolean }[];
}

export type CardRating = "again" | "hard" | "easy";

export interface Flashcard {
  id: number;
  collection_id: number;
  topic_id: number | null;
  section_id: number | null;
  kind: string;
  front: string;
  back: string;
  own: boolean;
  due_at: string;
  reviewed_at: string | null;
  rating: CardRating | null;
}

export interface Mistake {
  question_id: number;
  topic_id: number | null;
  topic_title: string;
  collection_id: number;
  question: string;
  your_answer: string | null;
  correct_answer: string;
  why: string;
  score: number;
  answered_at: string;
}

export interface RevisionTopic {
  topic_id: number;
  collection_id: number;
  collection_title: string;
  title: string;
  understanding: Understanding;
  average: number | null;
  due_at: string | null;
  reasons: string[];
}

export interface Revision {
  due_cards: Flashcard[];
  due_card_count: number;
  card_count: number;
  topics: RevisionTopic[];
  upcoming: RevisionTopic[];
  mistakes: Mistake[];
  mistake_count: number;
  understanding: Partial<Record<Understanding, number>>;
  next_card_due_at: string | null;
  intervals: number[];
}

export interface Recap {
  topic_id: number;
  takeaways: string[];
  mistakes: string[];
  diagrams: Diagram[];
  terms: Flashcard[];
  wrong: Mistake[];
  outdated: boolean;
}

// ---- notes and hands-on tasks --------------------------------------------------
export type NoteKind = "note" | "explanation" | "code" | "link" | "question";

export interface LearningNote {
  id: number;
  collection_id: number;
  topic_id: number | null;
  topic_title: string | null;
  section_id: number | null;
  kind: NoteKind;
  title: string;
  body: string;
  done: boolean;
  created_at: string;
  updated_at: string;
}

export interface NoteIn {
  kind: NoteKind;
  title: string;
  body: string;
  topic_id?: number;
  section_id?: number;
}

export interface WorkReview {
  criteria: { text: string; result: "yes" | "partly" | "no"; note: string }[];
  good: string[];
  improve: { issue: string; why: string; hint: string }[];
  next: string;
  model: string;
  created_at: string;
}

export interface HandsOnTask {
  id: number;
  topic_id: number | null;
  topic_title: string;
  size: "exercise" | "project";
  title: string;
  description: string;
  outcome: string;
  steps: string[];
  criteria: string[];
  hints: string[];
  hint_count: number;
  solution: string | null;
  submission: string | null;
  reviews: WorkReview[];
  done: boolean;
  created_at: string;
}
