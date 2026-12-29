import type { EntryChange, JournalEntry, JournalFilter, JournalSummary, LearningActivity, Reflection, ReflectionIn } from "@/types/journal";
import { beacon, request } from "./client";

const send = (method: "POST" | "PUT", body: unknown): RequestInit => ({ method, body: JSON.stringify(body) });

export interface StudyTime {
  seconds: number;
  collection_id?: number | null;
  topic_id?: number | null;
}

export const journalApi = {
  entries: (filter: JournalFilter, offset = 0, limit = 20) => {
    const query = new URLSearchParams({ limit: String(limit), offset: String(offset) });
    for (const [name, value] of Object.entries(filter)) if (value !== undefined && value !== "") query.set(name, String(value));
    return request<{ items: JournalEntry[]; total: number }>(`/learning/journal?${query}`);
  },
  /** Sending the same client_id again changes that entry; it never makes a second one. */
  create: (clientId: string, data: EntryChange) => request<JournalEntry>("/learning/journal", send("POST", { client_id: clientId, ...data })),
  update: (id: number, data: EntryChange) => request<JournalEntry>(`/learning/journal/${id}`, send("PUT", data)),
  remove: (id: number) => request<void>(`/learning/journal/${id}`, { method: "DELETE" }),
  /** For the moment the page closes. */
  saveOnClose: (target: { id: number } | { clientId: string }, data: EntryChange) =>
    "id" in target ? beacon(`/learning/journal/${target.id}`, data, "PUT") : beacon("/learning/journal", { client_id: target.clientId, ...data }),
  summary: () => request<JournalSummary>("/learning/journal/summary"),
  reflection: () => request<Reflection>("/learning/journal/reflection"),
  // Longer than the backend waits for the AI provider.
  reflect: (data: ReflectionIn) => request<JournalEntry>("/learning/journal/reflection", send("POST", data), 150_000),
  activity: () => request<LearningActivity>("/learning/activity"),
  addTime: (data: StudyTime) => request<void>("/learning/activity/time", send("POST", data)),
  addTimeOnClose: (data: StudyTime) => beacon("/learning/activity/time", data),
};
