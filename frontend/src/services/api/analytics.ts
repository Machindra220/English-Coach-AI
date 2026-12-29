import type { AnalyticsFilter, GoalIn, LearningAnalytics, LearningGoal, ProgressSummary, UsageReport } from "@/types/analytics";
import { request } from "./client";

const send = (method: "POST" | "PUT", body: unknown): RequestInit => ({ method, body: JSON.stringify(body) });

function withFilter(path: string, filter: AnalyticsFilter): string {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(filter)) if (value) query.set(name, String(value));
  return query.size ? `${path}?${query}` : path;
}

export const analyticsApi = {
  get: (filter: AnalyticsFilter) => request<LearningAnalytics>(withFilter("/learning/analytics", filter)),
  usage: (filter: AnalyticsFilter) => request<UsageReport>(withFilter("/learning/usage/report", filter)),
  summary: () => request<ProgressSummary>("/learning/analytics/summary"),
  // Longer than the backend waits for the AI provider.
  writeSummary: () => request<ProgressSummary>("/learning/analytics/summary", { method: "POST" }, 150_000),
  removeSummary: () => request<void>("/learning/analytics/summary", { method: "DELETE" }),
  goals: () => request<{ today: string; items: LearningGoal[] }>("/learning/goals"),
  createGoal: (data: GoalIn) => request<LearningGoal>("/learning/goals", send("POST", data)),
  updateGoal: (id: number, data: GoalIn) => request<LearningGoal>(`/learning/goals/${id}`, send("PUT", data)),
  setGoalStatus: (id: number, status: LearningGoal["status"]) => request<LearningGoal>(`/learning/goals/${id}/status`, send("PUT", { status })),
  removeGoal: (id: number) => request<void>(`/learning/goals/${id}`, { method: "DELETE" }),
};
