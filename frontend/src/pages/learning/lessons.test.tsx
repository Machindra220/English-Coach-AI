import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { catalogFixture, mockBackend, providerStatus, renderWithProviders, settingsFixture } from "@/test/render";
import type { Explanation, LearningCollection, LearningPlan, LearningResource, LearningTopic, MainLesson } from "@/types/learning";
import { LearningCollectionPage } from "./LearningCollectionPage";

const NOW = "2026-12-27T10:00:00Z";
const topic = (id: number, title: string, over: Partial<LearningTopic> = {}): LearningTopic => ({
  id, title, module: "Core", objective: `Explain ${title}.`, completion: null, difficulty: "beginner", minutes: 20, prerequisites: [], picked: false, status: "not_started",
  part: 1, parts: 1, step: 0, is_code: false, section_ids: [id + 10], last_studied_at: null, completed_at: null, source_updated: false, points: [], felt: null, review_due_at: null, ...over,
});
const plan = (topics: LearningTopic[], over: Partial<LearningPlan> = {}): LearningPlan => ({
  collection_id: 7, origin: topics.length ? "ai" : "none", level: "beginner", goal: null, topics, completed: topics.filter((t) => t.status === "completed").length,
  current_topic_id: topics.find((t) => t.status !== "completed")?.id ?? null, uncovered: [], ...over,
});
const usage = { model: "gpt-6-luna", input_tokens: 5200, output_tokens: 1400, estimated_cost_usd: 0.0012 };
const lesson: MainLesson = {
  variant: "lesson", part: 1, outdated: null, created_at: NOW, usage, citations: [{ number: 1, label: "book.pdf, page 12", section_id: 11, excerpt: "…" }],
  content: {
    introduction: "Pods run containers [S1].", simple: "Like a lunch box.", how_it_works: "The kubelet starts it.", example: "A web server.",
    diagram: { title: "Flow", nodes: [{ id: "a", label: "Kubelet" }, { id: "b", label: "Pod" }], edges: [{ from: "a", to: "b", label: "starts" }] },
    hands_on: "Draw a pod.", mistakes: ["A pod is not a machine."], questions: [{ question: "What is in a pod?", options: ["Laws", "Containers"], answer: 1, why: "It says so." }],
    takeaways: ["Pods run containers."],
  },
};
const again: Explanation = { variant: "again", part: 1, outdated: null, created_at: NOW, usage, citations: [], content: { text: "Think of a flat share.", diagram: null } };
const resource = (over: Partial<LearningResource> = {}): LearningResource => ({
  id: 3, topic_id: 1, topic_title: "Pods", title: "Pods docs", url: "https://kubernetes.io/docs/pods", kind: "documentation", level: "beginner", official: true, paid: false,
  why: "The reference.", link_ok: true, saved: false, created_at: NOW, ...over,
});
const collection = {
  id: 7, title: "Kubernetes", description: null, search_mode: "hybrid", consent: { provider: "openai", provider_name: "OpenAI", given: true, given_at: NOW },
  sources: [], section_count: 2, question_count: 0, current_section_id: null, current_section_title: null, last_active_at: null, created_at: NOW,
  topic_count: 2, completed_topic_count: 0, current_topic_id: 1, current_topic_title: "Pods",
} satisfies LearningCollection;
const row = (id: number, title: string) => ({ id, level: 1, title, page_start: 1, page_end: 1, line_start: null, line_end: null, has_text: true });
const routes = {
  "GET /api/settings": settingsFixture, "GET /api/catalog": catalogFixture, "GET /api/providers": providerStatus("valid"),
  "GET /api/learning/usage": { calls: 0, input_tokens: 0, output_tokens: 0, total_tokens: 0, unreported_calls: 0, estimated_cost_usd: null, rows: [], note: "" },
  "GET /api/learning/collections/7": collection as LearningCollection,
  "GET /api/learning/collections/7/outline": { documents: [{ id: 1, source_id: 1, path: "b", title: "book.pdf", kind: "pdf", sections: [row(11, "Pods"), row(12, "Nodes")] }] },
  "GET /api/learning/collections/7/plan": plan([topic(1, "Pods"), topic(2, "Nodes")]),
  "GET /api/learning/collections/7/resources": { items: [], available: true, message: null },
  "POST /api/learning/collections/7/session": { id: 5, collection_id: 7, current_section_id: null, last_active_at: NOW, messages: [] },
  "GET /api/learning/sections/11": { ...row(11, "Pods"), collection_id: 7, source_id: 1, document_title: "book.pdf", document_path: "b", kind: "pdf", content: "Original words", source_url: null },
  "PUT /api/learning/sessions/5/position": () => ({ status: 204 }),
  "GET /api/learning/topics/1/lessons": { part: 1, parts: 1, lessons: [lesson] },
  "GET /api/learning/topics/2/lessons": { part: 1, parts: 1, lessons: [] },
  "GET /api/learning/topics/1/resources": { items: [], available: true, message: null },
  "GET /api/learning/topics/2/resources": { items: [], available: true, message: null },
  "PUT /api/learning/topics/1": topic(1, "Pods", { status: "in_progress", step: 1 }),
};
const open = (route = "/learning/7") =>
  renderWithProviders(
    <Routes>
      <Route path="learning/:id" element={<LearningCollectionPage />} />
    </Routes>,
    { route },
  );

describe("Learning plan", () => {
  it("offers both kinds of plan on an unused collection and sends the choices", async () => {
    let made = false;
    const { calls } = mockBackend({
      ...routes,
      "GET /api/learning/collections/7/plan": () => ({ body: made ? plan([topic(1, "Pods")]) : plan([]) }),
      "POST /api/learning/collections/7/plan": () => {
        made = true;
        return { body: plan([topic(1, "Pods")]) };
      },
    });
    open();
    const user = userEvent.setup();
    await user.click(await screen.findByLabelText("Know the basics"));
    await user.type(screen.getByLabelText(/Your goal/), "pass the exam");
    await user.click(screen.getByRole("button", { name: "Make a plan with AI" }));
    expect(await screen.findByRole("heading", { name: "Your learning plan" })).toBeInTheDocument();
    expect(calls.find((c) => c.key === "POST /api/learning/collections/7/plan")!.body).toEqual({ method: "ai", level: "intermediate", goal: "pass the exam" });
  });

  it("shows the roadmap and lets you reorder, rename and remove", async () => {
    const topics = [topic(1, "Pods", { status: "completed" }), topic(2, "Nodes", { prerequisites: [1], source_updated: true, completion: "You can name them." })];
    const { calls } = mockBackend({
      ...routes,
      "GET /api/learning/collections/7/plan": plan(topics, { uncovered: [12] }),
      "PUT /api/learning/collections/7/topics/order": plan(topics.toReversed()),
      "PUT /api/learning/topics/2": topic(2, "Machines"),
      "DELETE /api/learning/topics/2": () => ({ status: 204 }),
    });
    open();
    const user = userEvent.setup();
    expect(await screen.findByText("Done when: You can name them.")).toBeInTheDocument();
    expect(screen.getByText("First: Pods")).toBeInTheDocument();
    expect(screen.getByText("Material updated")).toBeInTheDocument();
    expect(screen.getByText("1 section is not in the plan")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Continue" })).getByText("Nodes")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Edit" }));
    expect(screen.getByRole("button", { name: "Move Pods up" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Move Nodes up" }));
    await waitFor(() => expect(calls.find((c) => c.key.endsWith("/order"))?.body).toEqual({ topic_ids: [2, 1] }));
    const name = screen.getByLabelText("Name of Nodes");
    await user.clear(name);
    await user.type(name, "Machines{Enter}");
    await waitFor(() => expect(calls.find((c) => c.key === "PUT /api/learning/topics/2")?.body).toEqual({ title: "Machines" }));
  });
});

describe("Lesson", () => {
  it("is written only when asked", async () => {
    const { calls } = mockBackend({ ...routes, "POST /api/learning/topics/2/lessons": lesson });
    open("/learning/7?topic=2");
    const start = await screen.findByRole("button", { name: "Start the lesson" });
    expect(calls.some((c) => c.key.startsWith("POST") && c.key.includes("/lessons"))).toBe(false);
    await userEvent.click(start);
    await waitFor(() => expect(calls.find((c) => c.key === "POST /api/learning/topics/2/lessons")?.body).toEqual({ part: 1, variant: "lesson", renew: false }));
  });

  it("teaches step by step, saves the step, and checks answers without AI", async () => {
    const { calls } = mockBackend(routes);
    open("/learning/7?topic=1");
    const user = userEvent.setup();
    expect(await screen.findByRole("heading", { name: "What it is and why it matters" })).toBeInTheDocument();
    expect(screen.queryByText("Like a lunch box.")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Continue: In simple words" }));
    expect(screen.getByText("Like a lunch box.")).toBeInTheDocument();
    await waitFor(() => expect(calls.find((c) => c.key === "PUT /api/learning/topics/1")?.body).toEqual({ part: 1, step: 1 }));
    await user.click(screen.getByRole("button", { name: "Show all" }));
    expect(screen.getByText("Kubelet leads to Pod: starts")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Laws" }));
    expect(screen.getByText("Not quite. Try another answer.")).toBeInTheDocument();
    expect(screen.queryByText("It says so.")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Containers" }));
    expect(screen.getByText("Correct now.")).toBeInTheDocument();
    expect(screen.getByText("It says so.")).toBeInTheDocument();
    expect(screen.getByText(/5,200 tokens in, 1,400 out, est\. \$0\.0012/)).toBeInTheDocument();
    expect(calls.some((c) => c.key.startsWith("POST") && c.key.includes("topics"))).toBe(false);
  });

  it("resumes at the saved step and opens the source and back", async () => {
    mockBackend({ ...routes, "GET /api/learning/collections/7/plan": plan([topic(1, "Pods", { status: "in_progress", step: 2 }), topic(2, "Nodes")]) });
    open("/learning/7?topic=1");
    const user = userEvent.setup();
    expect(await screen.findByText("The kubelet starts it.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Open source 1" }));
    expect(await screen.findByText("Original words")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Back to the lesson: Pods" }));
    expect(await screen.findByText("The kubelet starts it.")).toBeInTheDocument();
  });

  it("reuses a saved explanation and writes a missing one", async () => {
    const { calls } = mockBackend({
      ...routes, "GET /api/learning/topics/1/lessons": { part: 1, parts: 1, lessons: [lesson, again] },
      "POST /api/learning/topics/1/lessons": () => ({ status: 503, body: { error: { code: "provider_error", message: "OpenAI is busy." } } }),
    });
    open("/learning/7?topic=1");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Explain again" }));
    expect(screen.getByText("Think of a flat share.")).toBeInTheDocument();
    const posts = () => calls.filter((c) => c.key === "POST /api/learning/topics/1/lessons").map((c) => c.body);
    expect(posts()).toEqual([]);
    expect(screen.queryByRole("button", { name: "Explain the code" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Simplify" }));
    expect(await screen.findByText("OpenAI is busy.")).toBeInTheDocument();
    expect(posts()).toEqual([{ part: 1, variant: "simple", renew: false }]);
  });

  it("completes, revises and moves between topics", async () => {
    let done = false;
    const now = () => topic(1, "Pods", { status: done ? "completed" : "in_progress" });
    const { calls } = mockBackend({
      ...routes,
      "GET /api/learning/collections/7/plan": () => ({ body: plan([now(), topic(2, "Nodes")]) }),
      "PUT /api/learning/topics/1": () => {
        done = !done;
        return { body: now() };
      },
    });
    open("/learning/7?topic=1");
    const user = userEvent.setup();
    expect(await screen.findByRole("button", { name: "Previous topic" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Mark as completed" }));
    await user.click(await screen.findByRole("button", { name: "Revise this topic" }));
    expect(await screen.findByRole("button", { name: "Mark as completed" })).toBeInTheDocument();
    expect(calls.filter((c) => c.key === "PUT /api/learning/topics/1").map((c) => c.body)).toEqual([{ status: "completed" }, { status: "in_progress", part: 1, step: 0 }]);
    await user.click(screen.getByRole("button", { name: "Next topic" }));
    expect(await screen.findByRole("heading", { name: "Nodes" })).toBeInTheDocument();
  });

  it("says when the material changed and never rewrites by itself", async () => {
    const { calls } = mockBackend({ ...routes, "GET /api/learning/topics/1/lessons": { part: 1, parts: 1, lessons: [{ ...lesson, outdated: "source" }] }, "POST /api/learning/topics/1/lessons": lesson });
    open("/learning/7?topic=1");
    expect(await screen.findByText("Your material changed after this lesson was written")).toBeInTheDocument();
    expect(calls.some((c) => c.key === "POST /api/learning/topics/1/lessons")).toBe(false);
    await userEvent.click(screen.getByRole("button", { name: "Write it again" }));
    await waitFor(() => expect(calls.find((c) => c.key === "POST /api/learning/topics/1/lessons")?.body).toEqual({ part: 1, variant: "lesson", renew: true }));
  });

  it("asks for consent before the first lesson", async () => {
    mockBackend({ ...routes, "GET /api/learning/collections/7": { ...collection, consent: { ...collection.consent, given: false } } });
    open("/learning/7?topic=2");
    expect(await screen.findByText("Learn this topic with AI")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Start the lesson" })).toBeNull();
  });

  it("finds and saves web resources, and marks unchecked and paid links", async () => {
    const found = [resource(), resource({ id: 4, title: "A course", url: "https://b.example/c", official: false, paid: true, link_ok: false })];
    const { calls } = mockBackend({
      ...routes,
      "POST /api/learning/topics/1/resources": { items: found, available: true, message: null },
      "PUT /api/learning/resources/3": resource({ saved: true }),
    });
    open("/learning/7?topic=1");
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText(/What kind of page/), "videos");
    await user.click(screen.getByRole("button", { name: "Find resources" }));
    const link = await screen.findByRole("link", { name: /Pods docs/ });
    expect(link).toHaveAttribute("href", "https://kubernetes.io/docs/pods");
    expect(link).toHaveAttribute("rel", "noopener noreferrer nofollow");
    expect(screen.getAllByText("Link not checked")).toHaveLength(1);
    expect(screen.getByText("Paid")).toBeInTheDocument();
    expect(calls.find((c) => c.key === "POST /api/learning/topics/1/resources")!.body).toEqual({ wish: "videos" });
    await user.click(screen.getByRole("button", { name: "Save Pods docs" }));
    await waitFor(() => expect(calls.find((c) => c.key === "PUT /api/learning/resources/3")?.body).toEqual({ saved: true }));
  });

  it("sends questions about the open topic", async () => {
    const { calls } = mockBackend({ ...routes, "POST /api/learning/sessions/5/ask": () => ({ status: 503, body: { error: { code: "x", message: "Busy." } } }) });
    open("/learning/7?topic=1");
    await userEvent.type(await screen.findByLabelText("Your question"), "Why?{Enter}");
    await waitFor(() => expect(calls.find((c) => c.key.endsWith("/ask"))?.body).toEqual({ question: "Why?", section_id: null, topic_id: 1, scope: "auto", deep: false, request_id: expect.any(String) }));
  });
});

describe("Reading", () => {
  it("turns the open section into a lesson", async () => {
    let picked = false;
    const { calls } = mockBackend({
      ...routes,
      "GET /api/learning/collections/7/plan": () => ({ body: picked ? plan([topic(1, "Pods", { picked: true })]) : plan([]) }),
      "POST /api/learning/collections/7/topics": () => {
        picked = true;
        return { body: topic(1, "Pods", { picked: true }) };
      },
    });
    open("/learning/7?section=11");
    await userEvent.click(await screen.findByRole("button", { name: "Teach me this" }));
    expect(await screen.findByRole("heading", { name: "What it is and why it matters" })).toBeInTheDocument();
    expect(calls.find((c) => c.key === "POST /api/learning/collections/7/topics")!.body).toEqual({ section_id: 11 });
  });
});
