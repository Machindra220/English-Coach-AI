/** Learning analytics and goals: mirrors backend/app/schemas/learning_analytics.py. */
import type { Named } from "./journal";
import type { Felt, LearningUsage, Understanding } from "./learning";

export type LearningAction = "study" | "listen" | "explain" | "practise" | "task" | "revise";

/** Where a gap, recommendation or goal leads to. */
export interface ActionTarget {
  action: LearningAction;
  collection_id: number;
  topic_id: number;
  topic: string;
}

export interface ActivityCounts {
  minutes: number;
  sessions: number;
  active_days: number;
  topics: number;
  quizzes: number;
  tasks: number;
  explanations: number;
  revisions: number;
}

export interface ActivityPeriod extends ActivityCounts {
  start: string;
}

export interface TopicProfile {
  topic_id: number;
  collection_id: number;
  collection_title: string;
  title: string;
  level: Understanding;
  score: number | null;
  results: number;
  previous_score: number | null;
  minutes: number;
  sessions: number;
  quizzes: number;
  quiz_average: number | null;
  tasks_reviewed: number;
  explanations: number;
  latest_explanation: number | null;
  previous_explanation: number | null;
  last_studied: string | null;
  last_revised: string | null;
  own_rating: number | null;
  felt: Felt | null;
}

export interface TrendPoint {
  day: string;
  score: number;
  topic: string;
}

export interface Trend {
  results: number;
  days: number;
  /** Without enough results there are no points. */
  enough: boolean;
  points: TrendPoint[];
}

export interface TopicChange {
  topic_id: number;
  collection_id: number;
  topic: string;
  kind: "quiz" | "explanation";
  count: number;
  first: number;
  last: number;
}

export interface LearningGap extends ActionTarget {
  about_id: number;
  about: string;
  reasons: string[];
  advice: string;
}

export interface LearningRecommendation extends ActionTarget {
  kind: "next" | "prerequisite" | "revise" | "explain" | "practise" | "task";
  reason: string;
}

export interface LearningAnalytics {
  today: string;
  start: string;
  end: string;
  first_day: string | null;
  measured_since: string | null;
  collections: Named[];
  totals: ActivityCounts & { unmeasured_days: number };
  weeks: ActivityPeriod[];
  months: ActivityPeriod[];
  trend_results: number;
  trend_days: number;
  quiz_trend: Trend;
  explanation_trend: Trend;
  changes: TopicChange[];
  level_changes: { day: string; topic_id: number; topic: string; before: Understanding; after: Understanding }[];
  gaps_closed: number;
  gaps_open: number;
  levels: Record<Understanding, number>;
  topics: TopicProfile[];
  repeated_mistakes: { topic_id: number; collection_id: number; topic: string; text: string; kind: "quiz" | "explanation"; times: number }[];
  gaps: LearningGap[];
  recommendations: LearningRecommendation[];
}

/** AI use by day, and how often saved work made a call unnecessary. */
export interface UsageReport extends LearningUsage {
  start: string;
  end: string;
  failed_calls: number;
  cached_input_tokens: number;
  days: { day: string; calls: number; failed_calls: number; input_tokens: number; output_tokens: number; audio_seconds: number | null; estimated_cost_usd: number | null }[];
  study_sessions: number;
  tokens_per_session: number | null;
  lessons_written: number;
  lessons_reused: number;
  lesson_tokens_saved: number | null;
  quizzes: number;
  quizzes_reused: number;
}

export interface AnalyticsFilter {
  start?: string;
  end?: string;
  collection_id?: number;
}

export interface ProgressSummary {
  available: boolean;
  message: string | null;
  results: number;
  new_results: number;
  needed_results: number;
  created_at: string | null;
  based_on_results: number | null;
  overview: string | null;
  going_well: string[];
  needs_attention: string[];
  next_steps: string[];
}

export type GoalMetric = "minutes" | "topics" | "explanations" | "quizzes" | "revisions";
export type GoalActivity = "lesson" | "listen" | "explain" | "quiz" | "task" | "revision";

export interface GoalIn {
  title: string;
  period: "day" | "week" | null;
  metric: GoalMetric | null;
  target: number | null;
  collection_id: number | null;
  topic_scope: "none" | "all" | "chosen";
  topic_ids: number[];
  target_date: string | null;
  activity: GoalActivity | null;
}

export interface LearningGoal extends GoalIn {
  id: number;
  collection_title: string | null;
  status: "active" | "finished";
  start_day: string;
  finished_day: string | null;
  value: number | null;
  remaining: number | null;
  /** Finished days or weeks, oldest first. */
  history: { start: string; value: number; reached: boolean }[];
  periods_reached: number;
  periods_finished: number;
  topics_total: number;
  topics_completed: number;
  topics_left: Named[];
  topics_missing: number;
  days_left: number | null;
  topics_per_week: number | null;
  message: string;
  suggested_target: number | null;
  next_step: ActionTarget | null;
}
