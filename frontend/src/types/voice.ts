/** Learning by voice: mirrors backend/app/schemas/learning_voice.py. */

export interface VoiceStatusInfo {
  provider: string;
  provider_name: string;
  consent: boolean;
  natural_voice: boolean;
}

export type VoiceMode = "learn" | "explain";

export interface LearningVoiceSession {
  id: number;
  collection_id: number;
  topic_id: number | null;
  topic_title: string;
  mode: VoiceMode;
  status: "open" | "ended" | "completed";
  part: number;
  position: number;
  transcript: string;
  audio_seconds: number;
  created_at: string;
  updated_at: string;
}

export interface Clip {
  text: string;
  transcript: string;
  audio_seconds: number;
}

export type PointResult = "explained" | "partly" | "missing" | "wrong" | "unchecked";

export interface KeyPoint {
  text: string;
  result: PointResult;
  note: string;
  label: string | null;
  section_id: number | null;
}

export type ScoreKey = "completeness" | "accuracy" | "concepts" | "practical" | "clarity";

export interface Teachback {
  id: number;
  collection_id: number;
  topic_id: number | null;
  topic_title: string;
  /** null: too unclear to be scored */
  number: number | null;
  created_at: string;
  transcript: string | null;
  audio_seconds: number;
  overall: number | null;
  scores: Record<ScoreKey, number> | null;
  points: KeyPoint[];
  misconceptions: { said: string; why: string; correct: string }[];
  beyond: string[];
  followups: string[];
  next_step: string;
  language: {
    structure: string;
    corrections: { said: string; better: string; why: string }[];
    filler_count: number | null;
    repeated_words: number | null;
    words_per_minute: number | null;
  } | null;
  change: { overall: number; improved: string[]; weaker: string[] } | null;
  after_answer: boolean;
  answer_shown: boolean;
  journal_entry_id: number | null;
  usage: { model: string; input_tokens: number | null; output_tokens: number | null; estimated_cost_usd: number | null };
}

export interface VoiceOverview {
  unfinished: LearningVoiceSession[];
  explanations: { id: number; collection_id: number; topic_id: number | null; topic_title: string; number: number; overall: number; created_at: string }[];
}

export interface ModelAnswer {
  explanation: string;
  example: string;
  points: KeyPoint[];
}
