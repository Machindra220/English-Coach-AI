export type LevelKey = "beginner" | "intermediate" | "advanced";
export type SessionStatus = "active" | "completed" | "interrupted" | "failed";

export interface Topic {
  key: string;
  title: string;
  description: string;
}

export interface Level {
  key: LevelKey;
  title: string;
  description: string;
}

export interface ModelOption {
  id: string;
  label: string;
  description: string;
}

export interface ProviderCatalog {
  id: string;
  name: string;
  realtime_voice: boolean;
  pronunciation_assessment: boolean;
  realtime_models: ModelOption[];
  transcription_models: ModelOption[];
  voices: ModelOption[];
  default_realtime_model: string;
  default_transcription_model: string;
  default_voice: string;
  analysis_models: ModelOption[];
  default_analysis_model: string;
  key_help_url: string;
}

export interface Catalog {
  topics: Topic[];
  levels: Level[];
  durations_min: number[];
  providers: ProviderCatalog[];
  pricing: {
    version: string;
    note: string;
    realtime: Record<string, Record<string, number | string>>;
    transcription_per_minute: Record<string, { usd: number; source: string }>;
    text?: Record<string, { text_in: number; text_cached_in: number; text_out: number; source: string }>;
  };
}

export interface UserSettings {
  preferred_provider: string;
  realtime_model: string;
  transcription_model: string;
  voice: string;
  default_level: LevelKey;
  default_duration_min: number;
  mic_type: "auto" | "headset" | "laptop" | "off";
  analysis_model: string;
  auto_analyze: boolean;
  store_audio: boolean;
  presentation_coach: CoachGender;
  /** Journal entries are added when a topic, quiz, task or revision is finished. */
  auto_journal: boolean;
}

export type ProviderKeyStatus = "valid" | "invalid" | "unchecked" | "not_configured";

export interface ProviderStatus {
  provider: string;
  name: string;
  configured: boolean;
  key_hint: string | null;
  status: ProviderKeyStatus;
  last_validated_at: string | null;
  last_error: string | null;
}

export interface RealtimeConnection {
  provider: string;
  transport: string;
  client_secret: string;
  expires_at: string;
  connect_url: string;
  model: string;
  /** Gemini Live only: the setup message to send first (also locked into the token). */
  setup?: Record<string, unknown> | null;
}

export interface SessionSummary {
  id: number;
  provider: string;
  model: string;
  voice: string;
  mode: string;
  topic_key: string;
  topic_title: string;
  level: LevelKey;
  planned_duration_min: number;
  status: SessionStatus;
  started_at: string;
  ended_at: string | null;
  duration_seconds: number | null;
  end_reason: string | null;
  message_count: number;
  user_message_count: number;
  report_status: ReportStatus | null;
  overall_score: number | null;
}

export interface SessionMessage {
  id: number;
  role: "user" | "assistant";
  text: string;
  sequence: number;
  is_complete: boolean;
  spoken_at: string;
  speech_ms: number | null;
}

export interface UsageSummary {
  responses: number;
  input_tokens: number;
  output_tokens: number;
  estimated_cost_usd: number | null;
  cost_complete: boolean;
  price_table_version: string;
}

export interface SessionDetail extends SessionSummary {
  messages: SessionMessage[];
  usage: UsageSummary;
  error_message: string | null;
}

export interface SessionStart {
  session: SessionSummary;
  connection: RealtimeConnection;
}

export interface SessionList {
  items: SessionSummary[];
  total: number;
}

export interface StatsSummary {
  total_sessions: number;
  completed_sessions: number;
  total_speaking_minutes: number;
  total_user_messages: number;
  current_level: LevelKey;
  recent_sessions: SessionSummary[];
  analysed_sessions: number;
  avg_grammar_score: number | null;
  avg_vocabulary_score: number | null;
  avg_fluency_score: number | null;
  sentences_to_practice: number;
  sentences_learned: number;
}

export interface MessageIn {
  provider_item_id: string;
  role: "user" | "assistant";
  text: string;
  is_complete: boolean;
  sequence?: number;
  spoken_at?: string;
  /** How long the learner spoke for this turn (from VAD start/stop), used for speaking-rate metrics. */
  speech_ms?: number;
}

export interface UsageIn {
  provider_response_id: string;
  kind: "response" | "transcription";
  model?: string;
  input_text_tokens?: number;
  input_audio_tokens?: number;
  input_cached_tokens?: number;
  output_text_tokens?: number;
  output_audio_tokens?: number;
  audio_seconds?: number;
}

export type EndReason = "user_ended" | "time_limit" | "page_closed" | "connection_lost" | "error" | "page_refresh";

// ---- Phase 2: coaching reports and sentence practice ----

export type ReportStatus = "pending" | "running" | "completed" | "failed" | "insufficient";
export type ScoreKey = "grammar" | "vocabulary" | "fluency" | "pronunciation" | "overall";
export type PracticeStatus = "to_practice" | "learned";
export type Variant = "corrected" | "natural" | "professional";

export interface Correction {
  id: number;
  session_id: number;
  message_id: number | null;
  original: string;
  corrected: string;
  natural: string | null;
  professional: string | null;
  explanation: string;
  category: string;
  category_label: string;
  severity: "important" | "minor" | string;
  is_grammar_error: boolean;
  status: PracticeStatus;
  attempts: number;
  correct_attempts: number;
  last_practiced_at: string | null;
  learned_at: string | null;
}

export interface VocabularyItem {
  id: number;
  message_id: number | null;
  original_phrase: string;
  suggestion: string;
  meaning: string;
  example: string;
  when_to_use: string;
  status: VocabularyStatus;
  learned_at: string | null;
}

export type VocabularyStatus = "new" | "learned";

export interface VocabularyNotebookItem extends VocabularyItem {
  session_id: number;
  session_topic: string;
  session_started_at: string;
}

export interface VocabularyList {
  items: VocabularyNotebookItem[];
  total: number;
  counts: { new: number; learned: number };
}

export interface Score {
  key: ScoreKey;
  label: string;
  value: number | null;
  methodology: string;
}

export interface FluencyMetrics {
  turns: number;
  total_words: number;
  avg_words_per_turn: number;
  longest_turn_words: number;
  filler_count: number;
  fillers_per_100_words: number;
  repeated_word_count: number;
  speaking_seconds: number | null;
  words_per_minute: number | null;
  timing_coverage: number;
}

export interface ReportContent {
  summary: string;
  strengths: string[];
  improvement_areas: { title: string; detail: string }[];
  repeated_mistakes: { pattern: string; count: number; examples: string[] }[];
  exercises: { title: string; instructions: string; example: string }[];
  vocabulary_to_practice: string[];
  fluency_observations: string[];
  next_topic: { topic_key: string; title: string; reason: string } | null;
  grammar_counts: { sentences_total: number; sentences_with_errors: number };
  vocabulary_rationale: string;
  fluency_components: string[];
}

export interface SessionReport {
  id: number;
  session_id: number;
  status: ReportStatus;
  model: string;
  error_message: string | null;
  created_at: string;
  completed_at: string | null;
  scores: Score[];
  cefr_estimate: string | null;
  metrics: FluencyMetrics | null;
  content: ReportContent | null;
  corrections: Correction[];
  vocabulary: VocabularyItem[];
  estimated_cost_usd: number | null;
}

export interface PracticeItem extends Correction {
  provider: string;
  session_topic: string;
  session_started_at: string;
}

export interface CategoryCount {
  key: string;
  label: string;
  count: number;
}

export interface PracticeList {
  items: PracticeItem[];
  total: number;
  counts: { to_practice: number; learned: number };
  categories: CategoryCount[];
}

export interface DiffToken {
  text: string;
  status: "match" | "missing" | "extra";
}

export interface Attempt {
  id: number;
  transcript: string;
  similarity: number;
  is_correct: boolean;
  repeated_original_mistake: boolean;
  feedback: string;
  tokens: DiffToken[];
  item: Correction;
}

// ---- Phase 3: progress analytics ----

export interface Streak {
  current_days: number;
  longest_days: number;
  practiced_today: boolean;
  active_days_last_30: number;
}

export interface WeekStat {
  week_start: string;
  sessions: number;
  minutes: number;
  sentences_practised: number;
  grammar: number | null;
  vocabulary: number | null;
  fluency: number | null;
}

export interface ScorePoint {
  session_id: number;
  date: string;
  topic_title: string;
  overall: number | null;
  grammar: number | null;
  vocabulary: number | null;
  fluency: number | null;
}

export interface RecurringMistake {
  category: string;
  label: string;
  total: number;
  sessions: number;
  to_practice: number;
  learned: number;
  recent_per_session: number | null;
  earlier_per_session: number | null;
  trend: "improving" | "worse" | "steady" | "not_enough_data";
  example_original: string;
  example_corrected: string;
}

export interface Improvement {
  metric: "overall" | "grammar" | "vocabulary" | "fluency";
  label: string;
  earlier: number;
  recent: number;
  change: number;
  reports_compared: number;
}

export interface Recommendation {
  kind: string;
  title: string;
  detail: string;
  action_label: string;
  action_url: string;
}

export interface Analytics {
  total_sessions: number;
  total_minutes: number;
  analysed_sessions: number;
  streak: Streak;
  weekly: WeekStat[];
  score_history: ScorePoint[];
  recurring_mistakes: RecurringMistake[];
  top_mistakes: RecurringMistake[];
  mistakes: { total: number; to_practice: number; learned: number; practised: number; attempts: number; correct_attempts: number };
  vocabulary_total: number;
  vocabulary_learned: number;
  improvement: Improvement[];
  recommendations: Recommendation[];
}

// ---- Phase 4: provider comparison -------------------------------------------

export interface ProviderUsage {
  sessions: number;
  speaking_minutes: number;
  estimated_cost_usd: number;
  average_overall_score: number | null;
  reports: number;
  writing_submissions: number;
  last_used_at: string | null;
}

export interface ProviderComparison {
  id: string;
  name: string;
  key_status: ProviderStatus["status"];
  is_preferred: boolean;
  realtime_transport: string;
  default_realtime_model: string;
  default_analysis_model: string;
  voices: number;
  built_in_transcription: boolean;
  pronunciation_assessment: boolean;
  audio_in_per_million: number | null;
  audio_out_per_million: number | null;
  notes: string[];
  usage: ProviderUsage;
}

export interface Comparison {
  providers: ProviderComparison[];
  price_note: string;
}

// ---- Phase 4: writing practice ----------------------------------------------

export type WritingKind = "sentence" | "paragraph" | "email" | "message";

export interface WritingChange {
  original: string;
  improved: string;
  explanation: string;
  category: string;
  category_label: string;
  is_mistake: boolean;
}

export interface WritingExercise {
  index: number;
  instruction: string;
  sentence: string;
  model_answer: string;
  attempts: number;
  solved: boolean;
}

export interface WritingSummary {
  id: number;
  kind: WritingKind;
  preview: string;
  mistake_count: number;
  created_at: string;
}

export interface Writing extends WritingSummary {
  provider: string;
  model: string;
  context: string | null;
  original_text: string;
  corrected_text: string;
  natural_text: string;
  professional_text: string;
  summary: string;
  changes: WritingChange[];
  vocabulary: { original: string; suggestion: string; why: string }[];
  exercises: WritingExercise[];
  estimated_cost_usd: number | null;
}

export interface WritingList {
  items: WritingSummary[];
  total: number;
  repeated_mistakes: { key: string; label: string; count: number; submissions: number }[];
}

export interface ExerciseResult {
  is_correct: boolean;
  feedback: string;
  suggestion: string | null;
  model_answer: string;
  exercise: WritingExercise;
}

// ---------- AI Presentation Coach ----------

export type CoachGender = "male" | "female";
export type PresentationScenario =
  | "free"
  | "self_introduction"
  | "project_update"
  | "technical_explanation"
  | "business_idea"
  | "incident_explanation"
  | "interview_answer"
  | "client_presentation"
  | "product_demo"
  | "short_speech"
  | "standup_update";
export type PresentationEndReason = "completed" | "time_limit" | "user_ended" | "camera_stopped" | "left_page" | "error";
export type PresentationDataQuality = "good" | "limited" | "insufficient";
export type PresentationArea = "framing" | "head" | "posture" | "movement" | "hands" | "lighting";

export interface PresentationMetrics {
  framing: {
    face_visible_pct: number | null;
    centered_pct: number | null;
    too_close_pct: number | null;
    too_far_pct: number | null;
    out_of_frame_events: number;
    low_light_pct: number | null;
  };
  head: {
    available: boolean;
    facing_camera_pct: number | null;
    looking_down_pct: number | null;
    head_tilt_pct: number | null;
    looking_away_pct: number | null;
  };
  posture: {
    available: boolean;
    shoulders_level_pct: number | null;
    uneven_shoulders_pct: number | null;
    leaning_in_pct: number | null;
    slumped_pct: number | null;
    leaning_side_pct: number | null;
    stance: "sitting" | "standing" | "unknown";
  };
  movement: {
    available: boolean;
    level: "still" | "natural" | "restless" | null;
    restless_pct: number | null;
    still_pct: number | null;
  };
  hands: {
    available: boolean;
    visible_pct: number | null;
    gesture_level: "limited" | "natural" | "a_lot" | null;
    active_gesture_pct: number | null;
    hand_on_face_events: number;
  };
}

export interface PresentationImprovement {
  area: PresentationArea;
  observation: string;
  suggestion: string;
}

export type PresentationMode = "camera_only" | "interview" | "presentation" | "meeting";
export type VoicePresentationMode = Exclude<PresentationMode, "camera_only">;
export type PresentationPlanStatus = "none" | "waiting" | "pending" | "running" | "completed" | "failed" | "skipped";
export type PresentationTopicKey =
  | "self_introduction"
  | "technical_project"
  | "business_idea"
  | "production_incident"
  | "status_update"
  | "client_pitch"
  | "product_demo"
  | "public_speech";
export type MeetingScenarioKey =
  | "project_update"
  | "technical_issue"
  | "delay"
  | "stakeholder_questions"
  | "risks"
  | "daily_standup"
  | "giving_feedback"
  | "negotiation"
  | "client_call";
export type InterviewType = "general" | "technical" | "behavioural";

/** Sent with POST /sessions for Presentation Coach voice modes. */
export interface PresentationVoiceOptions {
  mode: VoicePresentationMode;
  interview_type?: InterviewType;
  role?: string | null;
  presentation_topic?: PresentationTopicKey | null;
  meeting_scenario?: MeetingScenarioKey | null;
  topic?: string | null;
}

export interface PresentationPlanPoint {
  point: string;
  evidence_type: "camera" | "transcript" | "report";
  evidence: string;
  suggestion?: string | null;
}

export interface PresentationPlan {
  summary: string;
  clarity: string;
  professionalism: string;
  did_well: PresentationPlanPoint[];
  improve: PresentationPlanPoint[];
  body_language_exercises: string[];
  speaking_exercises: string[];
  next_session: { mode: PresentationMode; topic: string; duration_min: number; reason: string } | null;
  camera_limited: string[];
  communication_available: boolean;
}

export interface PresentationSessionIn {
  scenario: PresentationScenario;
  topic: string | null;
  posture_mode: "sitting" | "standing";
  coach: CoachGender;
  planned_duration_sec: number;
  duration_sec: number;
  analysed_sec: number;
  end_reason: PresentationEndReason;
  data_quality: PresentationDataQuality;
  started_at: string;
  metrics: PresentationMetrics;
  highlights: string[];
  improvements: PresentationImprovement[];
  exercises: string[];
  tips_shown: number;
  client_version: string;
  mode?: PresentationMode;
  practice_session_id?: number | null;
}

export interface PresentationSessionSummary {
  id: number;
  scenario: PresentationScenario;
  topic: string | null;
  posture_mode: "sitting" | "standing";
  coach: CoachGender;
  duration_sec: number;
  analysed_sec: number;
  data_quality: PresentationDataQuality;
  end_reason: PresentationEndReason;
  started_at: string;
  created_at: string;
  mode: PresentationMode;
  practice_session_id: number | null;
  plan_status: PresentationPlanStatus;
}

export interface PresentationSession extends PresentationSessionSummary {
  planned_duration_sec: number;
  metrics: PresentationMetrics;
  highlights: string[];
  improvements: PresentationImprovement[];
  exercises: string[];
  tips_shown: number;
  client_version: string;
  plan: PresentationPlan | null;
  plan_error: string | null;
  plan_model: string | null;
  plan_cost_usd: number | null;
  /** Status of the linked communication report, if any. */
  report_status: string | null;
}

export interface PresentationProgressPoint {
  id: number;
  started_at: string;
  mode: PresentationMode;
  data_quality: PresentationDataQuality;
  duration_sec: number;
  facing_camera_pct: number | null;
  looking_down_pct: number | null;
  shoulders_level_pct: number | null;
  out_of_frame_per_min: number | null;
}

export interface PresentationProgress {
  sessions: number;
  usable_sessions: number;
  practice_minutes: number;
  this_month_minutes: number;
  last_month_minutes: number;
  points: PresentationProgressPoint[];
  frequent_areas: { area: PresentationArea; sessions: number }[];
}

export interface PresentationSessionList {
  items: PresentationSessionSummary[];
  total: number;
}

export interface ProfileIn {
  name: string;
}

export interface PasswordChangeIn {
  current_password: string;
  new_password: string;
}

export interface AuthUser {
  id: number;
  name: string;
  email: string;
  /** Sent back on every change; kept in memory only. */
  csrf_token?: string;
}

export type RegistrationMode = "invite" | "open" | "closed";

export interface AuthConfig {
  registration_mode: RegistrationMode;
  /** True when no account can sign in yet (fresh install, or old data not claimed). */
  needs_setup: boolean;
}

export interface LoginIn {
  email: string;
  password: string;
  remember: boolean;
}

export interface RegisterIn {
  name: string;
  email: string;
  password: string;
  invite_code?: string;
  remember: boolean;
}

/** Sent again when a lost voice connection is replaced. */
export interface ReconnectParams {
  presentation?: PresentationVoiceOptions;
  /** Live tutor of the AI Learning Studio. */
  learning?: { voice_session_id: number };
  /** The kind of microphone in use, for automatic noise reduction. */
  microphone?: "headset" | "laptop";
}

export interface AppUsage {
  days: number;
  areas: {
    key: string;
    label: string;
    calls: number;
    input_tokens: number;
    cached_input_tokens: number | null;
    output_tokens: number;
    estimated_cost_usd: number | null;
  }[];
  total_tokens: number;
  estimated_cost_usd: number | null;
  note: string;
}
