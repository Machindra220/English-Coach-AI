import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { catalogFixture, mockBackend, providerStatus, renderWithProviders, settingsFixture } from "@/test/render";
import type { Flashcard, HandsOnTask, LearningCollection, LearningNote, LearningPlan, LearningTopic, Practice, Recap, Revision } from "@/types/learning";
import { LearningCollectionPage } from "./LearningCollectionPage";
import { LearningStudioPage } from "./LearningStudioPage";
import { NewCollectionPage } from "./NewCollectionPage";
import { RevisionPage } from "./RevisionPage";

const NOW = "2026-12-27T10:00:00Z";
const ROUND = "a".repeat(32);
const topic: LearningTopic = {
  id: 1, title: "Pods", module: null, objective: null, completion: null, difficulty: null, minutes: 20, prerequisites: [], picked: false, status: "in_progress",
  part: 1, parts: 1, step: 0, is_code: false, section_ids: [11], last_studied_at: null, completed_at: null, source_updated: false, points: [], felt: null, review_due_at: null,
};
const plan: LearningPlan = { collection_id: 7, origin: "ai", level: "beginner", goal: null, topics: [topic], completed: 0, current_topic_id: 1, uncovered: [] };
const collection: LearningCollection = {
  id: 7, title: "Kubernetes", description: null, search_mode: "hybrid", consent: { provider: "openai", provider_name: "OpenAI", given: true, given_at: NOW },
  sources: [], section_count: 1, question_count: 0, current_section_id: null, current_section_title: null, last_active_at: NOW, created_at: NOW,
  topic_count: 1, completed_topic_count: 0, current_topic_id: 1, current_topic_title: "Pods",
};
const practice: Practice = {
  topic_id: 1, questions: 2, outdated_questions: 0, answered: 0, understanding: "not_started", average: null, parts: 1, parts_with_questions: [1], cards: 2, due_cards: 2,
  felt: null, review_due_at: null, reviewed_at: null,
};
const card = (id: number, front: string): Flashcard => ({
  id, collection_id: 7, topic_id: 1, section_id: 11, kind: "term", front, back: `About ${front}`, own: false, due_at: "2020-01-01T00:00:00Z", reviewed_at: null, rating: null,
});
const recap: Recap = { topic_id: 1, takeaways: ["Pods run containers [S1]."], mistakes: [], diagrams: [], terms: [], wrong: [], outdated: false };
const task: HandsOnTask = {
  id: 4, topic_id: 1, topic_title: "Pods", size: "exercise", title: "Run a pod", description: "Start a server.", outcome: "It answers.", steps: ["Write YAML"], criteria: ["It names an image"],
  hints: [], hint_count: 2, solution: null, submission: null, reviews: [], done: false, created_at: NOW,
};
const note = (id: number, title: string, over: Partial<LearningNote> = {}): LearningNote => ({
  id, collection_id: 7, topic_id: 1, topic_title: "Pods", section_id: null, kind: "note", title, body: "", done: false, created_at: NOW, updated_at: NOW, ...over,
});
const revision: Revision = {
  due_cards: [card(1, "Pod")], due_card_count: 1, card_count: 2, upcoming: [], mistake_count: 1, understanding: { needs_practice: 1 }, next_card_due_at: null, intervals: [1, 3, 7],
  topics: [{ topic_id: 1, collection_id: 7, collection_title: "Kubernetes", title: "Pods", understanding: "needs_practice", average: 40, due_at: NOW, reasons: ["Quiz results are 40%"] }],
  mistakes: [{ question_id: 1, topic_id: 1, topic_title: "Pods", collection_id: 7, question: "What is a pod?", your_answer: null, correct_answer: "A unit", why: "", score: 0, answered_at: NOW }],
};
const routes = {
  "GET /api/settings": settingsFixture, "GET /api/catalog": catalogFixture, "GET /api/providers": providerStatus("valid"),
  "GET /api/learning/usage": { calls: 0, input_tokens: 0, output_tokens: 0, total_tokens: 0, unreported_calls: 0, estimated_cost_usd: null, rows: [], note: "" },
  "GET /api/learning/collections": { items: [collection] },
  "GET /api/learning/collections/7": collection,
  "GET /api/learning/collections/7/outline": { documents: [] },
  "GET /api/learning/collections/7/plan": plan,
  "GET /api/learning/collections/7/resources": { items: [], available: true, message: null },
  "GET /api/learning/collections/7/notes": { items: [] },
  "POST /api/learning/collections/7/session": { id: 5, collection_id: 7, current_section_id: null, last_active_at: NOW, messages: [] },
  "GET /api/learning/topics/1/lessons": { part: 1, parts: 1, lessons: [] },
  "GET /api/learning/topics/1/resources": { items: [], available: true, message: null },
  "GET /api/learning/topics/1/practice": practice,
  "GET /api/learning/topics/1/cards": { items: [card(1, "Pod"), card(2, "Node")] },
  "GET /api/learning/topics/1/recap": recap,
  "GET /api/learning/topics/1/tasks": { items: [task] },
  "GET /api/learning/revision": revision,
};
const open = (route: string) =>
  renderWithProviders(
    <Routes>
      <Route path="learning" element={<LearningStudioPage />} />
      <Route path="learning/new" element={<NewCollectionPage />} />
      <Route path="learning/revision" element={<RevisionPage />} />
      <Route path="learning/:id" element={<LearningCollectionPage />} />
    </Routes>,
    { route },
  );

describe("Practice", () => {
  it("is written only when asked", async () => {
    const none = { ...practice, questions: 0, cards: 0, parts_with_questions: [] };
    const { calls } = mockBackend({
      ...routes, "GET /api/learning/topics/1/practice": none, "GET /api/learning/topics/1/cards": { items: [] }, "POST /api/learning/topics/1/practice": practice,
    });
    open("/learning/7?topic=1&tab=practice");
    const make = await screen.findByRole("button", { name: "Make practice for this topic" });
    expect(calls.some((c) => c.key === "POST /api/learning/topics/1/practice")).toBe(false);
    await userEvent.click(make);
    await waitFor(() => expect(calls.find((c) => c.key === "POST /api/learning/topics/1/practice")?.body).toEqual({ part: 1, want: "both" }));
  });

  it("asks for consent before anything is sent", async () => {
    mockBackend({
      ...routes, "GET /api/learning/collections/7": { ...collection, consent: { ...collection.consent, given: false } },
      "GET /api/learning/topics/1/practice": { ...practice, questions: 0, cards: 0 }, "GET /api/learning/topics/1/cards": { items: [] },
    });
    open("/learning/7?topic=1&tab=practice");
    expect(await screen.findByText("Practise with AI")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Make practice for this topic" })).toBeNull();
  });

  it("runs a quiz with both kinds of questions and saves the result", async () => {
    let fail = true;
    const { calls } = mockBackend({
      ...routes,
      "POST /api/learning/topics/1/quiz": {
        topic_id: 1, round: ROUND,
        questions: [
          { id: 1, kind: "choice", question: "What runs in a pod?", options: ["Laws", "Containers"], section_id: 11 },
          { id: 2, kind: "explain", question: "Explain pods.", options: [], section_id: 11 },
        ],
      },
      "POST /api/learning/questions/1/answer": { question_id: 1, score: 0, answer: 1, model_answer: null, why: "It says so.", feedback: null, points: [] },
      "POST /api/learning/questions/2/answer": () => {
        if (fail) {
          fail = false;
          return { status: 502, body: { error: { code: "provider_error", message: "The provider didn't answer." } } };
        }
        return { body: { question_id: 2, score: 50, answer: null, model_answer: "A unit.", why: "", feedback: "Close.", points: [{ text: "Shares an address", met: true }, { text: "Started by the kubelet", met: false }] } };
      },
      "POST /api/learning/topics/1/review": { ...practice, review_due_at: "2099-01-05T00:00:00Z" },
      "PUT /api/learning/topics/1": { ...topic, felt: "hard" },
    });
    open("/learning/7?topic=1&tab=practice");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Start a quiz" }));
    expect(screen.getByRole("button", { name: "Check" })).toBeDisabled();
    await user.click(screen.getByRole("radio", { name: "Laws" }));
    await user.click(screen.getByRole("button", { name: "Check" }));
    expect(await screen.findByText("Not correct")).toBeInTheDocument();
    expect(screen.getByLabelText("Correct answer")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Next question" }));
    await user.type(screen.getByLabelText("Your answer"), "They share an address");
    await user.click(screen.getByRole("button", { name: "Check" }));
    expect(await screen.findByText("Not checked")).toBeInTheDocument();
    expect(screen.getByLabelText("Your answer")).toHaveValue("They share an address");
    await user.click(screen.getByRole("button", { name: "Check" }));
    expect(await screen.findByText("50% of the important points")).toBeInTheDocument();
    expect(screen.getByLabelText("Missing")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "See the result" }));
    expect(await screen.findByText("25%")).toBeInTheDocument();
    expect(calls.find((c) => c.key === "POST /api/learning/topics/1/review")?.body).toEqual({ round: ROUND });
    await user.click(screen.getByRole("button", { name: "Difficult" }));
    await waitFor(() => expect(calls.find((c) => c.key === "PUT /api/learning/topics/1")?.body).toEqual({ felt: "hard" }));
  });

  it("moves on when a bad question is removed", async () => {
    const { calls } = mockBackend({
      ...routes,
      "POST /api/learning/topics/1/quiz": { topic_id: 1, round: ROUND, questions: [{ id: 1, kind: "truefalse", question: "Hm?", options: ["True", "False"], section_id: null }] },
      "POST /api/learning/questions/1/answer": { question_id: 1, score: 0, answer: 1, model_answer: null, why: "", feedback: null, points: [] },
      "DELETE /api/learning/questions/1": () => ({ status: 204 }),
    });
    open("/learning/7?topic=1&tab=practice");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Start a quiz" }));
    await user.click(screen.getByRole("button", { name: "I don't know" }));
    await user.click(await screen.findByRole("button", { name: /Bad question/ }));
    expect(await screen.findByRole("button", { name: "Start a quiz" })).toBeInTheDocument();
    expect(calls.some((c) => c.key.endsWith("/review"))).toBe(false);
  });

  it("reviews flashcards and saves only the first rating of a round", async () => {
    const { calls } = mockBackend({ ...routes, "POST /api/learning/cards/1/review": card(1, "Pod"), "POST /api/learning/cards/2/review": card(2, "Node") });
    open("/learning/7?topic=1&tab=practice");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Review 2 due" }));
    expect(screen.queryByText("About Pod")).toBeNull();
    for (const rating of ["Didn't know", "Easy", "Easy"]) {
      await user.click(await screen.findByRole("button", { name: "Show the answer" }));
      await user.click(screen.getByRole("button", { name: rating }));
    }
    expect(await screen.findByText(/You went through 2 cards/)).toBeInTheDocument();
    expect(calls.filter((c) => c.key.includes("/cards/") && c.key.startsWith("POST")).map((c) => c.body)).toEqual([{ rating: "again" }, { rating: "easy" }]);
  });

  it("shows the recap without source marks", async () => {
    mockBackend(routes);
    open("/learning/7?topic=1&tab=practice");
    expect(within(await screen.findByRole("region", { name: "Quick recap" })).getByText("Pods run containers.")).toBeInTheDocument();
  });
});

describe("Hands-on", () => {
  it("gives hints one by one, reviews the work and asks before showing the solution", async () => {
    const reviewed = { ...task, submission: "image: nginx", reviews: [{ criteria: [{ text: "It names an image", result: "partly" as const, note: "No tag" }], good: [], improve: [{ issue: "No port", why: "", hint: "See ports" }], next: "", model: "m", created_at: NOW }] };
    const { calls } = mockBackend({
      ...routes,
      "POST /api/learning/tasks/4/hint": { ...task, hints: ["Look at spec"] },
      "PUT /api/learning/tasks/4": { ...task, submission: "image: nginx" },
      "POST /api/learning/tasks/4/review": reviewed,
      "POST /api/learning/tasks/4/solution": { ...reviewed, solution: "Use nginx:1" },
    });
    open("/learning/7?topic=1&tab=tasks");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Give me a hint (2 left)" }));
    expect(await screen.findByText("Look at spec")).toBeInTheDocument();
    await user.type(screen.getByLabelText("Your work"), "image: nginx");
    await user.click(screen.getByRole("button", { name: "Review my work" }));
    const review = await screen.findByRole("region", { name: "Review of your work" });
    expect(within(review).getByLabelText("Partly")).toBeInTheDocument();
    expect(calls.find((c) => c.key === "POST /api/learning/tasks/4/review")?.body).toEqual({ submission: "image: nginx", deep: false });
    await user.click(screen.getByRole("button", { name: "Show the solution" }));
    expect(calls.some((c) => c.key.endsWith("/solution"))).toBe(false);
    await user.click(screen.getByRole("button", { name: "Show the solution" }));
    expect(await screen.findByText("Use nginx:1")).toBeInTheDocument();
  });
});

describe("Notes", () => {
  it("lists, searches, adds and ticks off notes", async () => {
    const { calls } = mockBackend({
      ...routes,
      "GET /api/learning/collections/7/notes": { items: [note(1, "Ask Ana", { kind: "question" }), note(2, "Snippet", { kind: "code", body: "<b>x</b>" }), note(3, "Third"), note(4, "Fourth")] },
      "POST /api/learning/collections/7/notes": note(5, "Mine"),
      "PUT /api/learning/notes/1": note(1, "Ask Ana", { done: true }),
    });
    open("/learning/7?view=notes");
    const user = userEvent.setup();
    expect(await screen.findByText("<b>x</b>")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Ask Ana is answered" }));
    await waitFor(() => expect(calls.find((c) => c.key === "PUT /api/learning/notes/1")?.body).toEqual({ done: true }));
    await user.type(screen.getByLabelText("Search notes"), "snip");
    expect(screen.queryByText("Third")).toBeNull();
    await user.click(screen.getByRole("button", { name: "New note" }));
    await user.type(screen.getByLabelText("Title"), "Mine");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(calls.find((c) => c.key === "POST /api/learning/collections/7/notes")?.body).toEqual({ kind: "note", title: "Mine", body: "" }));
  });

  it("saves an answer with its sources", async () => {
    const answer = {
      id: 2, role: "assistant", content: "A **pod** is a unit [S1].", general_knowledge: null, coverage: "full", citations: [{ number: 1, label: "book.pdf, page 12", section_id: 11, excerpt: "" }],
      passages_sent: 3, usage: null, created_at: NOW,
    };
    const { calls } = mockBackend({
      ...routes,
      "POST /api/learning/collections/7/session": { id: 5, collection_id: 7, current_section_id: null, last_active_at: NOW, messages: [answer] },
      "POST /api/learning/collections/7/notes": note(5, "x"),
    });
    open("/learning/7?topic=1");
    await userEvent.click(await screen.findByRole("button", { name: "Save to notes" }));
    expect(await screen.findByRole("button", { name: "Saved to notes" })).toBeDisabled();
    expect(calls.find((c) => c.key === "POST /api/learning/collections/7/notes")?.body).toEqual({
      kind: "explanation", title: "A pod is a unit.", body: "A **pod** is a unit [1].\n\nSources: [1] book.pdf, page 12", topic_id: 1,
    });
  });
});

describe("Revision", () => {
  it("shows what is due and why, on the page and the dashboard", async () => {
    mockBackend(routes);
    const first = open("/learning/revision");
    expect(await screen.findByText("1 flashcard is due")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Pods" })).toHaveAttribute("href", "/learning/7?topic=1&tab=practice");
    expect(screen.getByText("Kubernetes · Quiz results are 40%")).toBeInTheDocument();
    expect(screen.getByText("What is a pod?")).toBeInTheDocument();
    first.unmount();
    open("/learning");
    expect(await screen.findByText("1 flashcard and 1 topic due now")).toBeInTheDocument();
  });
});

describe("Goal", () => {
  const roadmap: LearningPlan = { ...plan, origin: "goal", topics: [{ ...topic, section_ids: [], points: ["images", "containers"] }] };
  const goalRoutes = {
    ...routes, "GET /api/learning/collections/7": { ...collection, section_count: 0 }, "GET /api/learning/collections/7/plan": roadmap,
  };

  it("makes a collection and roadmap, and doesn't make the collection twice after an error", async () => {
    let fail = true;
    const { calls } = mockBackend({
      ...goalRoutes,
      "POST /api/learning/collections": collection,
      "POST /api/learning/collections/7/plan": () => {
        if (!fail) return { body: roadmap };
        fail = false;
        return { status: 502, body: { error: { code: "provider_error", message: "Try again." } } };
      },
    });
    open("/learning/new");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("tab", { name: "A goal" }));
    await user.type(screen.getByLabelText("What do you want to learn?"), "learn Kubernetes");
    expect(screen.getByRole("button", { name: "Make my roadmap" })).toBeDisabled();
    await user.click(screen.getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: "Make my roadmap" }));
    expect(await screen.findByText("Try again.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Make my roadmap" }));
    expect(await screen.findByText(/general knowledge, not from your own material/)).toBeInTheDocument();
    expect(screen.getByText("Covers: images, containers")).toBeInTheDocument();
    expect(calls.filter((c) => c.key === "POST /api/learning/collections")).toHaveLength(1);
    expect(calls.find((c) => c.key === "POST /api/learning/collections/7/plan")?.body).toEqual({ method: "goal", level: "beginner", goal: "learn Kubernetes" });
  });

  it("lets you learn and ask without material", async () => {
    mockBackend(goalRoutes);
    open("/learning/7?topic=1");
    expect(await screen.findByRole("button", { name: "Start the lesson" })).toBeInTheDocument();
    expect(screen.getByText(/writes a lesson from general knowledge/)).toBeInTheDocument();
    expect(screen.getByLabelText("Your question")).toBeEnabled();
    expect(screen.queryByRole("tab", { name: "Outline" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Read the original/ })).toBeNull();
  });
});
