import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { dayTitle, isoDay } from "@/components/journal/fields";
import { mockBackend, renderWithProviders, settingsFixture } from "@/test/render";
import type { JournalEntry, JournalSummary, LearningActivity } from "@/types/journal";
import { LearningJournalPage } from "./LearningJournalPage";
import { LearningOverviewPage } from "./LearningOverviewPage";

const NOW = "2026-12-27T10:00:00Z";
const entry = (id: number, over: Partial<JournalEntry> = {}): JournalEntry => ({
  id, day: "2026-12-27", kind: "topic", origin: "auto", draft: false, edited: false, title: `Entry ${id}`, collection_id: 7, topic_id: 1, course: "Kubernetes", topic: "Pods",
  covered: "", concepts: "", takeaways: "- Pods run containers.", understood: "", difficult: "", mistakes: "", questions: "", next_steps: "", reflections: "", understanding: null,
  created_at: NOW, updated_at: NOW, ...over,
});
const summary: JournalSummary = {
  entries: 2, drafts: 1, journal_days: 2, topics_covered: 1, average_understanding: 3.5, rated_entries: 2, collections: [{ id: 7, title: "Kubernetes" }], topics: [{ id: 1, title: "Pods" }],
};
const week = { week_start: "2026-12-21", minutes: 12.5, active_days: 2, topics: 1, quizzes: 2, tasks: 0, explanations: 1 };
const activity: LearningActivity = {
  today: "2026-12-27", measured_since: "2026-12-26", minutes_today: 0.5, minutes_this_week: 12.5, minutes_last_30_days: 75, current_streak: 2, longest_streak: 4, active_days_last_30: 6,
  topics_completed: 3, quizzes: 5, tasks_done: 1, explanations: 2, topics_to_revise: 2, weeks: [week],
};
const reflection = {
  day: "2026-12-27", facts: ["Completed the topic “Pods”"], ai_available: true, ai_message: null,
  questions: [{ key: "learned", question: "How would you explain “Pods”?" }, { key: "next", question: "What will you do next?" }],
};
const routes = {
  "GET /api/settings": settingsFixture,
  "GET /api/learning/collections": { items: [] },
  "GET /api/learning/revision": { due_cards: [], due_card_count: 0, card_count: 0, topics: [], upcoming: [], mistakes: [], mistake_count: 0, understanding: {}, next_card_due_at: null, intervals: [] },
  "GET /api/learning/activity": activity,
  "GET /api/learning/goals": { today: "2026-12-29", items: [] },
  "GET /api/learning/journal": { items: [entry(2), entry(1, { day: "2026-12-26", kind: "note", origin: "manual" })], total: 2 },
  "GET /api/learning/journal/summary": summary,
  "GET /api/learning/journal/reflection": reflection,
};
const open = (route = "/learning/journal") =>
  renderWithProviders(
    <Routes>
      <Route path="learning/overview" element={<LearningOverviewPage />} />
      <Route path="learning/journal" element={<LearningJournalPage />} />
    </Routes>,
    { route },
  );
const none = { ...summary, entries: 0, drafts: 0 };

describe("Learning journal", () => {
  it("shows a timeline with the learner's own numbers", async () => {
    mockBackend(routes);
    open();
    expect(await screen.findByText("3.5 of 5")).toBeInTheDocument();
    expect(await screen.findAllByTestId("entry")).toHaveLength(2);
    expect(screen.getByRole("heading", { name: dayTitle("2026-12-26") })).toBeInTheDocument();
    const first = screen.getByRole("article", { name: "Entry 2" });
    expect(within(first).getByText("Added automatically")).toBeInTheDocument();
    expect(within(first).getByRole("link", { name: "Open the topic" })).toHaveAttribute("href", "/learning/7?topic=1");
    expect(screen.getByRole("link", { name: "Journal" })).toHaveAttribute("aria-current", "page");
  });

  it("searches and filters on the server", async () => {
    const { calls } = mockBackend(routes);
    open("/learning/journal?topic=1");
    const user = userEvent.setup();
    await screen.findAllByTestId("entry");
    expect(calls.some((c) => c.url.includes("topic_id=1"))).toBe(true);
    await user.type(screen.getByRole("searchbox", { name: "Search the journal" }), "a & b");
    await user.selectOptions(screen.getByLabelText("Type"), "quiz");
    await waitFor(() => expect(calls.some((c) => c.url.includes("q=a+%26+b") && c.url.includes("kind=quiz") && c.url.includes("topic_id=1"))).toBe(true));
    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(screen.getByLabelText("Topic")).toHaveValue("");
  });

  it("saves a new entry as a draft while typing, and once as an entry", async () => {
    const saved = entry(9, { title: "Pods", draft: true, kind: "note", origin: "manual" });
    const { calls } = mockBackend({ ...routes, "POST /api/learning/journal": { ...saved }, "PUT /api/learning/journal/9": { ...saved, draft: false } });
    open();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "New entry" }));
    const form = screen.getByRole("group", { name: "New entry" });
    expect(within(form).getByRole("button", { name: "Save entry" })).toBeDisabled();
    await user.type(within(form).getByLabelText("Title"), "Pods");
    expect(await within(form).findByText("Saved as a draft", {}, { timeout: 4000 })).toBeInTheDocument();
    const posts = calls.filter((c) => c.key === "POST /api/learning/journal");
    expect(posts).toHaveLength(1);
    expect(posts[0].body).toMatchObject({ draft: true, title: "Pods" });
    expect(posts[0].headers["x-time-offset"]).toBe(String(new Date().getTimezoneOffset()));
    await user.type(within(form).getByLabelText("What I learned"), "x");
    await user.click(within(form).getByRole("button", { name: "Save entry" }));
    await waitFor(() => expect(screen.queryByRole("group", { name: "New entry" })).toBeNull());
    expect(calls.filter((c) => c.key.startsWith("PUT")).map((c) => c.body)).toEqual([{ covered: "x", draft: false, title: "Pods" }]);
  });

  it("keeps the text when saving fails", async () => {
    let fail = true;
    const { calls } = mockBackend({
      ...routes,
      "PUT /api/learning/journal/2": () => (fail ? { status: 500, body: { error: { code: "x", message: "Database is busy." } } } : { body: entry(2) }),
    });
    open();
    const user = userEvent.setup();
    await user.click(within(await screen.findByRole("article", { name: "Entry 2" })).getByRole("button", { name: "Edit" }));
    const form = screen.getByRole("group", { name: "Edit entry" });
    await user.type(within(form).getByLabelText("Reflections"), "Useful");
    await user.click(within(form).getByRole("button", { name: "Done" }));
    expect(await within(form).findByText("Database is busy.")).toBeInTheDocument();
    expect(within(form).getByLabelText("Reflections")).toHaveValue("Useful");
    fail = false;
    await user.click(within(form).getByRole("button", { name: "Done" }));
    await waitFor(() => expect(screen.queryByRole("group", { name: "Edit entry" })).toBeNull());
    expect(calls.filter((c) => c.key === "PUT /api/learning/journal/2").at(-1)?.body).toEqual({ reflections: "Useful" });
  });

  it("rates and deletes an entry, and asks before deleting", async () => {
    const { calls } = mockBackend({ ...routes, "PUT /api/learning/journal/2": entry(2, { understanding: 4 }), "DELETE /api/learning/journal/2": () => ({ status: 204 }) });
    open();
    const user = userEvent.setup();
    const card = await screen.findByRole("article", { name: "Entry 2" });
    await user.click(within(card).getByRole("radio", { name: "4, Well" }));
    expect(calls.find((c) => c.key === "PUT /api/learning/journal/2")?.body).toEqual({ understanding: 4 });
    await waitFor(() => expect(within(card).getByRole("button", { name: "Delete Entry 2" })).toBeEnabled());
    await user.click(within(card).getByRole("button", { name: "Delete Entry 2" }));
    expect(calls.some((c) => c.key.startsWith("DELETE"))).toBe(false);
    await user.click(within(card).getByRole("button", { name: "Yes, delete" }));
    await waitFor(() => expect(calls.some((c) => c.key === "DELETE /api/learning/journal/2")).toBe(true));
  });

  it("reflects with one AI request, or without AI", async () => {
    const { calls } = mockBackend({ ...routes, "POST /api/learning/journal/reflection": entry(5, { kind: "reflection", origin: "ai" }) });
    open("/learning/journal?reflect=1");
    const user = userEvent.setup();
    const panel = screen.getByRole("group", { name: "Reflect on today's learning" });
    expect(await within(panel).findByText("Completed the topic “Pods”")).toBeInTheDocument();
    expect(within(panel).getByRole("button", { name: "Write my entry" })).toBeDisabled();
    await user.type(within(panel).getByLabelText("How would you explain “Pods”?"), "They run containers");
    expect(within(panel).getByRole("button", { name: "Save my answers as they are" })).toBeEnabled();
    await user.click(within(panel).getByRole("button", { name: "Write my entry" }));
    await waitFor(() => expect(screen.queryByRole("group", { name: "Reflect on today's learning" })).toBeNull());
    expect(calls.filter((c) => c.key === "POST /api/learning/journal/reflection").map((c) => c.body)).toEqual([
      { answers: [{ key: "learned", text: "They run containers" }], use_ai: true, understanding: null },
    ]);
  });

  it("is honest when it is empty, and automatic entries can be switched off", async () => {
    const { calls } = mockBackend({
      ...routes, "GET /api/learning/journal/summary": none, "GET /api/learning/journal": { items: [], total: 0 }, "PUT /api/settings": { ...settingsFixture, auto_journal: false },
    });
    open();
    expect(await screen.findByText("Your journal is empty")).toBeInTheDocument();
    await userEvent.click(await screen.findByRole("checkbox", { name: /Add entries automatically/ }));
    await waitFor(() => expect(calls.find((c) => c.key === "PUT /api/settings")?.body).toEqual({ auto_journal: false }));
  });
});

describe("Learning overview", () => {
  it("shows measured time and saved results", async () => {
    mockBackend(routes);
    open("/learning/overview");
    expect(await screen.findByText("12 min")).toBeInTheDocument();
    expect(screen.getByText("<1 min today · 1 h 15 min in 30 days")).toBeInTheDocument();
    expect(screen.getByText("2 days")).toBeInTheDocument();
    expect(screen.getByText("5 quizzes · 1 hands-on task · 2 explanations aloud")).toBeInTheDocument();
    expect(screen.getByText(/Measured since .*Earlier study time isn't known/)).toBeInTheDocument();
    expect(await screen.findByText("Entry 2")).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: "Set a goal" })).toHaveAttribute("href", "/learning/goals?new=1");
  });

  it("puts the daily goal before other goals", async () => {
    const goal = {
      id: 1, title: "Weekly quizzes", period: "week", metric: "quizzes", target: 3, status: "active", value: 1, message: "2 quizzes to go this week.", next_step: null, topics_total: 0, topics_completed: 0,
    };
    const daily = { ...goal, id: 2, title: "Every day", period: "day", metric: "minutes", target: 20, value: 12, message: "8 minutes to go today.", next_step: { action: "study", collection_id: 7, topic_id: 1, topic: "Pods" } };
    mockBackend({ ...routes, "GET /api/learning/goals": { today: "2026-12-29", items: [goal, daily] } });
    open("/learning/overview");
    expect(await screen.findByText("12 of 20 minutes a day. 8 minutes to go today.")).toBeInTheDocument();
    expect(screen.queryByText("Weekly quizzes")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open the lesson" })).toHaveAttribute("href", "/learning/7?topic=1");
  });

  it("shows no chart and no history before anything is measured", async () => {
    mockBackend({ ...routes, "GET /api/learning/activity": { ...activity, measured_since: null, minutes_this_week: 0, current_streak: 0 } });
    open("/learning/overview");
    expect(await screen.findByText(/Nothing is measured yet/)).toBeInTheDocument();
    expect(screen.getByText("0 days")).toBeInTheDocument();
  });
});

it("names days in words", () => {
  const now = new Date(2026, 2, 1, 0, 30);
  expect(isoDay(now)).toBe("2026-03-01");
  expect(dayTitle("2026-03-01", now)).toBe("Today");
  expect(dayTitle("2026-02-28", now)).toBe("Yesterday");
});
