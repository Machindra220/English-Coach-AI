import type {
  PasswordChangeIn,
  ProfileIn,
  AuthConfig,
  AuthUser,
  LoginIn,
  RegisterIn,
  Analytics,
  Catalog,
  Comparison,
  ExerciseResult,
  PresentationSession,
  PresentationSessionIn,
  PresentationSessionList,
  PresentationProgress,
  PresentationMode,
  ReconnectParams,
  RealtimeConnection,
  AppUsage,
  Writing,
  WritingKind,
  WritingList,
  EndReason,
  LevelKey,
  Attempt,
  Correction,
  MessageIn,
  PracticeList,
  PracticeStatus,
  ProviderStatus,
  SessionDetail,
  SessionList,
  SessionReport,
  SessionStart,
  StatsSummary,
  UsageIn,
  UserSettings,
  Variant,
  VocabularyItem,
  VocabularyList,
  VocabularyStatus,
} from "@/types/api";
import { beacon, request, upload } from "./client";

const json = (body: unknown) => JSON.stringify(body);

export const api = {
  authConfig: () => request<AuthConfig>("/auth/config"),
  me: () => request<AuthUser>("/auth/me"),
  login: (data: LoginIn) => request<AuthUser>("/auth/login", { method: "POST", body: json(data) }),
  register: (data: RegisterIn) => request<AuthUser>("/auth/register", { method: "POST", body: json(data) }),
  logout: () => request<void>("/auth/logout", { method: "POST" }),
  updateMe: (data: ProfileIn) => request<AuthUser>("/auth/me", { method: "PATCH", body: json(data) }),
  changePassword: (data: PasswordChangeIn) => request<AuthUser>("/auth/password", { method: "POST", body: json(data) }),

  catalog: () => request<Catalog>("/catalog"),

  getSettings: () => request<UserSettings>("/settings"),
  updateSettings: (data: Partial<UserSettings>) => request<UserSettings>("/settings", { method: "PUT", body: json(data) }),

  providers: () => request<ProviderStatus[]>("/providers"),
  saveKey: (provider: string, apiKey: string) =>
    request<ProviderStatus>(`/providers/${provider}/key`, { method: "PUT", body: json({ api_key: apiKey }) }),
  testKey: (provider: string) => request<ProviderStatus>(`/providers/${provider}/test`, { method: "POST" }),
  deleteKey: (provider: string) => request<ProviderStatus>(`/providers/${provider}/key`, { method: "DELETE" }),

  startSession: (data: { topic_key: string; level: LevelKey; duration_min: number } & ReconnectParams) =>
    request<SessionStart>("/sessions", { method: "POST", body: json(data) }),
  /** A new voice connection for a running session, after the old one was lost. */
  reconnectSession: (sessionId: number, data: ReconnectParams) =>
    request<RealtimeConnection>(`/sessions/${sessionId}/reconnect`, { method: "POST", body: json(data) }),
  usage: (days = 30) => request<AppUsage>(`/usage${qs({ days })}`),
  addMessages: (sessionId: number, messages: MessageIn[]) =>
    request<{ saved: number }>(`/sessions/${sessionId}/messages`, { method: "POST", body: json({ messages }) }),
  addUsage: (sessionId: number, usage: UsageIn) =>
    request<void>(`/sessions/${sessionId}/usage`, { method: "POST", body: json(usage) }),
  heartbeat: (sessionId: number) => request<void>(`/sessions/${sessionId}/heartbeat`, { method: "POST" }),
  endSession: (sessionId: number, reason: EndReason, errorMessage?: string) =>
    request<SessionDetail>(`/sessions/${sessionId}/end`, {
      method: "POST",
      body: json({ reason, error_message: errorMessage }),
    }),
  endSessionBeacon: (sessionId: number, reason: EndReason) => beacon(`/sessions/${sessionId}/end`, { reason }),
  addMessagesBeacon: (sessionId: number, messages: MessageIn[]) => beacon(`/sessions/${sessionId}/messages`, { messages }),

  sessions: (limit = 20, offset = 0, topicKey?: string) => request<SessionList>(`/sessions${qs({ limit, offset, topic_key: topicKey })}`),
  session: (id: number) => request<SessionDetail>(`/sessions/${id}`),
  stats: () => request<StatsSummary>("/stats/summary"),

  report: (sessionId: number) => request<SessionReport | null>(`/sessions/${sessionId}/report`),
  requestReport: (sessionId: number, force = false) =>
    request<SessionReport>(`/sessions/${sessionId}/report${force ? "?force=true" : ""}`, { method: "POST" }),

  practiceItems: (
    status: PracticeStatus | "all" = "to_practice",
    opts: { sessionId?: number; category?: string; q?: string; limit?: number; offset?: number } = {},
  ) => request<PracticeList>(`/practice/items${qs({ status, session_id: opts.sessionId, category: opts.category, q: opts.q, limit: opts.limit, offset: opts.offset })}`),
  setPracticeStatus: (itemId: number, status: PracticeStatus) =>
    request<Correction>(`/practice/items/${itemId}/status`, { method: "PUT", body: json({ status }) }),
  /** URL of the spoken sentence (audio/mpeg), generated once and cached by the backend. */
  speechUrl: (itemId: number, variant: Variant) => `/api/practice/items/${itemId}/speech?variant=${variant}`,
  submitAttempt: (itemId: number, variant: Variant, audio: Blob) =>
    upload<Attempt>(`/practice/items/${itemId}/attempts?variant=${variant}`, audio),

  vocabulary: (status: VocabularyStatus | "all", q?: string) => request<VocabularyList>(`/vocabulary${qs({ status, q })}`),
  setVocabularyStatus: (id: number, status: VocabularyStatus) =>
    request<VocabularyItem>(`/vocabulary/${id}/status`, { method: "PUT", body: json({ status }) }),
  vocabularySpeechUrl: (id: number) => `/api/vocabulary/${id}/speech`,

  providerComparison: () => request<Comparison>("/providers/compare"),

  submitWriting: (data: { kind: WritingKind; context?: string; text: string }) =>
    request<Writing>("/writing", { method: "POST", body: json(data) }),
  writingList: (limit = 20, offset = 0) => request<WritingList>(`/writing${qs({ limit, offset })}`),
  writing: (id: number) => request<Writing>(`/writing/${id}`),
  deleteWriting: (id: number) => request<void>(`/writing/${id}`, { method: "DELETE" }),
  checkExercise: (id: number, index: number, answer: string) =>
    request<ExerciseResult>(`/writing/${id}/exercises/${index}/attempts`, { method: "POST", body: json({ answer }) }),

  savePresentationSession: (data: PresentationSessionIn) =>
    request<PresentationSession>("/presentation/sessions", { method: "POST", body: json(data) }),
  savePresentationSessionOnUnload: (data: PresentationSessionIn) => beacon("/presentation/sessions", data),
  presentationSessions: (limit = 10, offset = 0) => request<PresentationSessionList>(`/presentation/sessions${qs({ limit, offset })}`),
  presentationSession: (id: number) => request<PresentationSession>(`/presentation/sessions/${id}`),
  deletePresentationSession: (id: number) => request<void>(`/presentation/sessions/${id}`, { method: "DELETE" }),
  presentationProgress: (mode?: PresentationMode, days?: number) =>
    request<PresentationProgress>(`/presentation/progress${qs({ mode, days })}`),
  retryPresentationPlan: (id: number) => request<PresentationSession>(`/presentation/sessions/${id}/plan`, { method: "POST" }),

  analytics: (weeks = 12) => request<Analytics>(`/analytics${qs({ weeks, tz_offset_minutes: new Date().getTimezoneOffset() })}`),
};

/** Build a query string, skipping empty values. */
function qs(params: Record<string, string | number | undefined | null>): string {
  const parts = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== null && v !== "")
    .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`);
  return parts.length ? `?${parts.join("&")}` : "";
}

export type Api = typeof api;
