/** Learning journal and activity: mirrors backend/app/schemas/journal.py. */

export type EntryKind = "note" | "topic" | "quiz" | "task" | "revision" | "reflection" | "teachback";

export interface EntryTexts {
  covered: string;
  concepts: string;
  takeaways: string;
  understood: string;
  difficult: string;
  mistakes: string;
  questions: string;
  next_steps: string;
  reflections: string;
}

export interface JournalEntry extends EntryTexts {
  id: number;
  day: string;
  kind: EntryKind;
  origin: "manual" | "auto" | "ai";
  draft: boolean;
  edited: boolean;
  title: string;
  collection_id: number | null;
  topic_id: number | null;
  course: string;
  topic: string;
  /** The learner's own rating, 1 to 5. */
  understanding: number | null;
  created_at: string;
  updated_at: string;
}

export type EntryChange = Partial<EntryTexts & Pick<JournalEntry, "title" | "day" | "draft" | "collection_id" | "topic_id" | "understanding">>;

export interface JournalFilter {
  q?: string;
  start?: string;
  end?: string;
  collection_id?: number;
  topic_id?: number;
  kind?: EntryKind;
  understanding?: number;
  drafts?: boolean;
}

export interface Named {
  id: number;
  title: string;
}

export interface JournalSummary {
  entries: number;
  drafts: number;
  journal_days: number;
  topics_covered: number;
  average_understanding: number | null;
  rated_entries: number;
  collections: Named[];
  topics: Named[];
}

export interface Reflection {
  day: string;
  facts: string[];
  questions: { key: string; question: string }[];
  ai_available: boolean;
  ai_message: string | null;
}

export interface ReflectionIn {
  answers: { key: string; text: string }[];
  use_ai: boolean;
  understanding: number | null;
}

export interface ActivityWeek {
  week_start: string;
  minutes: number;
  active_days: number;
  topics: number;
  quizzes: number;
  tasks: number;
  explanations: number;
}

export interface LearningActivity {
  today: string;
  measured_since: string | null;
  minutes_today: number;
  minutes_this_week: number;
  minutes_last_30_days: number;
  current_streak: number;
  longest_streak: number;
  active_days_last_30: number;
  topics_completed: number;
  quizzes: number;
  tasks_done: number;
  explanations: number;
  topics_to_revise: number;
  weeks: ActivityWeek[];
}
