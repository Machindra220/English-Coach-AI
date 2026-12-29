import type { JournalEntry } from "@/types/journal";
import type { Clip, LearningVoiceSession, ModelAnswer, Teachback, VoiceMode, VoiceOverview, VoiceStatusInfo } from "@/types/voice";
import { beacon, request, requestBlob, upload } from "./client";

const send = (method: "POST" | "PUT", body: unknown): RequestInit => ({ method, body: JSON.stringify(body) });
/** Longer than the backend waits for the AI provider, so its own error message arrives first. */
const CHECK_TIMEOUT_MS = 150_000;
const SPEECH_TIMEOUT_MS = 100_000;

export type SessionChange = Partial<Pick<LearningVoiceSession, "transcript" | "part" | "position">> & { status?: "ended" | "completed" };

export const voiceApi = {
  overview: () => request<VoiceOverview>("/learning/voice"),
  status: () => request<VoiceStatusInfo>("/learning/voice/status"),
  consent: (allow: boolean) => request<VoiceStatusInfo>("/learning/voice/consent", send("PUT", { allow })),
  start: (topicId: number, mode: VoiceMode, fresh = false) => request<LearningVoiceSession>("/learning/voice/sessions", send("POST", { topic_id: topicId, mode, fresh })),
  update: (id: number, data: SessionChange) => request<LearningVoiceSession>(`/learning/voice/sessions/${id}`, send("PUT", data)),
  updateOnClose: (id: number, data: SessionChange) => beacon(`/learning/voice/sessions/${id}`, data, "PUT"),
  remove: (id: number) => request<void>(`/learning/voice/sessions/${id}`, { method: "DELETE" }),
  /** `clipId`: the same recording sent again after a lost reply isn't written down (and paid for) twice. */
  addClip: (id: number, clipId: string, audio: Blob, seconds: number) =>
    upload<Clip>(`/learning/voice/sessions/${id}/clips?clip_id=${clipId}&seconds=${Math.min(900, seconds).toFixed(1)}`, audio),
  check: (id: number, transcript: string) => request<Teachback>(`/learning/voice/sessions/${id}/check`, send("POST", { transcript }), CHECK_TIMEOUT_MS),
  history: (topicId: number) => request<{ items: Teachback[] }>(`/learning/topics/${topicId}/teachbacks`),
  modelAnswer: (id: number) => request<ModelAnswer>(`/learning/teachbacks/${id}/answer`, { method: "POST" }),
  toJournal: (id: number) => request<JournalEntry>(`/learning/teachbacks/${id}/journal`, { method: "POST" }),
  forgetTranscript: (id: number) => request<void>(`/learning/teachbacks/${id}/transcript`, { method: "DELETE" }),
  speech: (topicId: number, text: string) => requestBlob("/learning/voice/speech", send("POST", { topic_id: topicId, text }), SPEECH_TIMEOUT_MS),
};
