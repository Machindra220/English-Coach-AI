import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { actionLink } from "@/components/learning/actions";
import { mockBackend, renderWithProviders } from "@/test/render";
import type { LearningAnalytics, LearningGoal, ProgressSummary, TopicProfile, UsageReport } from "@/types/analytics";
import { usagePeriods } from "@/components/analytics/usagePeriods";
import { LearningAnalyticsPage } from "./LearningAnalyticsPage";
import { LearningGoalsPage } from "./LearningGoalsPage";

const topic = (id: number, over: Partial<TopicProfile> = {}): TopicProfile => ({
  topic_id: id, collection_id: 7, collection_title: "Kubernetes", title: `Topic ${id}`, level: "developing", score: 76, results: 5, previous_score: 60, minutes: 30.5, sessions: 2, quizzes: 6,
  quiz_average: 73, tasks_reviewed: 0, explanations: 2, latest_explanation: 88, previous_explanation: 60, last_studied: "2026-12-28", last_revised: null, own_rating: 4, felt: null, ...over,
});
const counts = { minutes: 30.5, sessions: 2, active_days: 7, topics: 0, quizzes: 6, tasks: 0, explanations: 2, revisions: 0 };
const data: LearningAnalytics = {
  today: "2026-12-29", start: "2026-12-19", end: "2026-12-29", first_day: "2026-12-19", measured_since: "2026-12-19", collections: [{ id: 7, title: "Kubernetes" }, { id: 8, title: "Linux" }],
  totals: { ...counts, unmeasured_days: 4 }, weeks: [{ start: "2026-12-14", ...counts, minutes: 10 }, { start: "2026-12-21", ...counts, minutes: 20.5 }], months: [{ start: "2026-12-01", ...counts }],
  trend_results: 5, trend_days: 3, quiz_trend: { results: 5, days: 5, enough: true, points: [17, 50, 67, 100, 64].map((score, i) => ({ day: `2026-12-2${i}`, score, topic: "Pods" })) },
  explanation_trend: { results: 2, days: 1, enough: false, points: [] },
  changes: [{ topic_id: 1, collection_id: 7, topic: "Pods", kind: "quiz", count: 5, first: 17, last: 64 }],
  level_changes: [{ day: "2026-12-27", topic_id: 1, topic: "Pods", before: "needs_practice", after: "developing" }], gaps_closed: 2, gaps_open: 1,
  levels: { not_started: 1, learning: 0, needs_practice: 0, developing: 1, proficient: 0, strong: 0 }, topics: [topic(1, { title: "Pods" }), topic(2, { title: "Nodes", level: "not_started", score: null })],
  repeated_mistakes: [{ topic_id: 1, collection_id: 7, topic: "Pods", text: "Who starts pods?", kind: "quiz", times: 4 }],
  gaps: [{ about_id: 3, about: "Services", action: "study", collection_id: 7, topic_id: 2, topic: "Nodes", reasons: ["It builds on “Nodes”."], advice: "Study “Nodes” first." }],
  recommendations: [{ kind: "explain", action: "explain", collection_id: 7, topic_id: 1, topic: "Pods", reason: "You answered its questions well." }],
};
const usage: UsageReport = {
  calls: 4, input_tokens: 7000, output_tokens: 1000, total_tokens: 8000, unreported_calls: 1, estimated_cost_usd: 0.012, audio_seconds: 90, note: "Costs are estimates.",
  rows: [
    { operation: "lesson", label: "Lessons", model: "luna", calls: 2, failed_calls: 1, input_tokens: 6000, output_tokens: 900, unreported_calls: 0, estimated_cost_usd: 0.005 },
    { operation: "grading", label: "Checking answers", model: "luna", calls: 1, failed_calls: 0, input_tokens: 1000, output_tokens: 100, unreported_calls: 0, estimated_cost_usd: null },
    { operation: "transcription", label: "Writing down recordings", model: "scribe", calls: 1, failed_calls: 0, input_tokens: 0, output_tokens: 0, unreported_calls: 1, estimated_cost_usd: 0.007, audio_seconds: 90 },
  ],
  start: "2026-11-30", end: "2026-12-29", failed_calls: 1, cached_input_tokens: 0,
  days: [
    { day: "2026-12-13", calls: 3, failed_calls: 1, input_tokens: 6000, output_tokens: 900, audio_seconds: null, estimated_cost_usd: 0.005 },
    { day: "2026-12-14", calls: 1, failed_calls: 0, input_tokens: 1000, output_tokens: 100, audio_seconds: 90, estimated_cost_usd: 0.007 },
  ],
  study_sessions: 4, tokens_per_session: 2000, lessons_written: 1, lessons_reused: 3, lesson_tokens_saved: 20700, quizzes: 6, quizzes_reused: 5,
};
const summary: ProgressSummary = {
  available: true, message: null, results: 16, new_results: 16, needed_results: 5, created_at: null, based_on_results: null, overview: null, going_well: [], needs_attention: [], next_steps: [],
};
const goal: LearningGoal = {
  id: 1, title: "Every day", period: "day", metric: "minutes", target: 30, collection_id: 7, collection_title: "Kubernetes", topic_scope: "all", topic_ids: [], target_date: "2027-01-10", activity: "explain",
  status: "active", start_day: "2026-12-26", finished_day: null, value: 12, remaining: 18,
  history: [{ start: "2026-12-26", value: 10, reached: false }, { start: "2026-12-27", value: 31, reached: true }], periods_reached: 1, periods_finished: 2,
  topics_total: 3, topics_completed: 1, topics_left: [{ id: 1, title: "Pods" }, { id: 2, title: "Nodes" }], topics_missing: 0, days_left: 12, topics_per_week: 2, message: "18 minutes to go today.",
  suggested_target: 15, next_step: { action: "explain", collection_id: 7, topic_id: 1, topic: "Pods" },
};
const collection = { id: 7, title: "Kubernetes", topic_count: 2, section_count: 2, sources: [] };
const open = (route: string, routes: Record<string, unknown>) => {
  const { calls } = mockBackend({ "GET /api/learning/collections": { items: [collection] }, ...routes } as never);
  renderWithProviders(
    <Routes>
      <Route path="learning/analytics" element={<LearningAnalyticsPage />} />
      <Route path="learning/goals" element={<LearningGoalsPage />} />
    </Routes>,
    { route },
  );
  return calls;
};
const analytics = (over: Partial<LearningAnalytics> = {}, s = summary) => open("/learning/analytics", { "GET /api/learning/analytics": { ...data, ...over }, "GET /api/learning/usage/report": usage, "GET /api/learning/analytics/summary": s });

describe("Learning analytics", () => {
  it("shows measured time, what isn't measured, changes and reasons with a way forward", async () => {
    analytics();
    expect(await screen.findByText("30 min")).toBeInTheDocument();
    expect(screen.getByText(/On 4 active days no time was measured.*It is not estimated/)).toBeInTheDocument();
    expect(screen.getByText("Your quiz results for Pods went up from 17% to 64% across your last 5 quizzes.")).toBeInTheDocument();
    expect(screen.getByText("Needs practice → Developing")).toBeInTheDocument();
    expect(screen.getByText(/A trend needs at least 5 results on 3 different days.*2 results on 1 day\./)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open the lesson: Nodes" })).toHaveAttribute("href", "/learning/7?topic=2");
    expect(screen.getByRole("link", { name: "Explain it: Pods" })).toHaveAttribute("href", "/learning/voice/7/1/explain");
    expect(screen.getByText(/Your rating: well \(4 of 5\)/)).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Show as table" })).toBeInTheDocument();
  });

  it("shows AI use by task and model, and what saved work avoided", async () => {
    analytics();
    expect(await screen.findByText(/4 requests · 1 failed · 8,000 tokens · 1 min of speech · about \$0.01 · on average 2,000 tokens per study session/)).toBeInTheDocument();
    const models = screen.getByRole("region", { name: "AI use by model" });
    expect(within(models).getByRole("row", { name: "luna 3 8,000 – $0.0050" })).toBeInTheDocument();
    expect(screen.getByText(/3 study sessions.*75% of the time.*21K tokens/)).toBeInTheDocument();
    expect(screen.getByText("5 of 6 quizzes used only saved questions.")).toBeInTheDocument();
  });

  it("adds up AI use by day, week and month without hiding empty periods", () => {
    expect(usagePeriods(usage, "weeks").map((p) => [p.start, p.tokens])).toEqual([["2026-11-30", 0], ["2026-12-07", 6900], ["2026-12-14", 1100], ["2026-12-21", 0], ["2026-12-28", 0]]);
    expect(usagePeriods(usage, "months").map((p) => [p.start, p.calls, p.failed])).toEqual([["2026-11-01", 0, 0], ["2026-12-01", 4, 1]]);
    expect(usagePeriods(usage, "days")).toHaveLength(30);
    expect(usagePeriods({ ...usage, start: "2026-01-01" }, "days")).toHaveLength(31);
  });

  it("filters by date and course", async () => {
    const calls = analytics();
    await screen.findByText("30 min");
    await userEvent.selectOptions(screen.getByLabelText("Course"), "8");
    await userEvent.selectOptions(screen.getByLabelText("Dates"), "all");
    const urls = () => calls.map((c) => c.url);
    await waitFor(() => expect(urls().some((u) => u.endsWith("/learning/analytics?collection_id=8"))).toBe(true));
    await userEvent.click(screen.getByRole("button", { name: /Not started 1/ }));
    expect(screen.getByRole("link", { name: "Nodes" })).toBeInTheDocument();
    await userEvent.click(within(screen.getByRole("tablist", { name: "Group by" })).getByRole("tab", { name: "Months" }));
    expect(screen.getByRole("columnheader", { name: "Month" })).toBeInTheDocument();
  });

  it("invents nothing for a new learner", async () => {
    analytics({ first_day: null, topics: [], collections: [] });
    expect(await screen.findByText("Nothing to show yet")).toBeInTheDocument();
    expect(screen.queryByText("Learning activity")).not.toBeInTheDocument();
  });

  it("writes a summary only after a click", async () => {
    const calls = open("/learning/analytics", {
      "GET /api/learning/analytics": data, "GET /api/learning/analytics/summary": summary,
      "POST /api/learning/analytics/summary": { ...summary, available: false, message: "A summary makes sense after 5 new checked results. You have 0.", created_at: "2026-12-29T12:00:00Z", based_on_results: 16, overview: "You practise often." },
    });
    const button = await screen.findByRole("button", { name: "Write a summary" });
    const posts = () => calls.filter((c) => c.key.startsWith("POST")).length;
    expect(posts()).toBe(0);
    await userEvent.click(button);
    expect(await screen.findByText("You practise often.")).toBeInTheDocument();
    expect(posts()).toBe(1);
  });

  it("knows where each action leads", () => {
    const to = { collection_id: 7, topic_id: 1 };
    expect((["study", "practise", "revise", "task", "listen"] as const).map((action) => actionLink({ action, ...to }))).toEqual([
      "/learning/7?topic=1", "/learning/7?topic=1&tab=practice", "/learning/7?topic=1&tab=practice", "/learning/7?topic=1&tab=tasks", "/learning/voice/7/1/listen",
    ]);
  });
});

describe("Learning goals", () => {
  it("shows progress and offers a smaller target without blame", async () => {
    const calls = open("/learning/goals", { "GET /api/learning/goals": { today: "2026-12-29", items: [goal] }, "PUT /api/learning/goals/1": goal });
    const card = await screen.findByRole("article", { name: "Every day" });
    expect(within(card).getByRole("progressbar", { name: "Today" })).toHaveAttribute("aria-valuetext", "12 of 30");
    expect(within(card).getByText("Reached on 1 of 2 days so far")).toBeInTheDocument();
    expect(card).not.toHaveTextContent(/missed|failed/i);
    expect(within(card).getByRole("link", { name: /Explain it: Pods/ })).toHaveAttribute("href", "/learning/voice/7/1/explain");
    await userEvent.click(within(card).getByRole("button", { name: "Change to 15 minutes a day" }));
    const put = calls.find((c) => c.key.startsWith("PUT"))!;
    expect(put.body).toMatchObject({ target: 15, title: "Every day", topic_scope: "all" });
  });

  it("creates a goal and explains what is missing", async () => {
    const calls = open("/learning/goals?new=1", { "GET /api/learning/goals": { today: "2026-12-29", items: [] }, "POST /api/learning/goals": goal });
    await userEvent.click(await screen.findByRole("button", { name: "Save goal" }));
    expect(screen.getByText("Give the goal a name.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Explain three topics a week" }));
    await userEvent.selectOptions(await screen.findByLabelText("Course"), "7");
    await userEvent.click(screen.getByLabelText("The whole course"));
    await userEvent.click(screen.getByRole("button", { name: "Save goal" }));
    await waitFor(() => expect(screen.queryByRole("form")).not.toBeInTheDocument());
    const post = calls.find((c) => c.key.startsWith("POST"))!;
    expect(post.body).toEqual({
      title: "Explain three topics a week", period: "week", metric: "explanations", target: 3, collection_id: 7, topic_scope: "all", topic_ids: [], target_date: null, activity: "explain",
    });
  });
});
