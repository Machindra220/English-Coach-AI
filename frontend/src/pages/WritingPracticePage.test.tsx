import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { Route, Routes } from "react-router-dom";
import { WritingPracticePage } from "./WritingPracticePage";
import { catalogFixture, mockBackend, providerStatus, renderWithProviders, settingsFixture } from "@/test/render";
import type { Writing, WritingList } from "@/types/api";

const ORIGINAL = "Hi team, I want to informed you that the report will send tomorrow.";

const writing: Writing = {
  id: 7,
  kind: "email",
  preview: ORIGINAL,
  mistake_count: 2,
  created_at: new Date().toISOString(),
  provider: "openai",
  model: "gpt-6.1-terra",
  context: "My team",
  original_text: ORIGINAL,
  corrected_text: "Hi team, I want to inform you that the report will be sent tomorrow.",
  natural_text: "Hi team, just a heads-up: the report goes out tomorrow.",
  professional_text: "Hi team,\n\nPlease note that the report will be sent tomorrow.",
  summary: "Clear message. Watch verb forms.",
  changes: [
    { original: "to informed", improved: "to inform", explanation: "Use the base verb after 'to'.", category: "verb_form", category_label: "Verb form", is_mistake: true },
    { original: "will send", improved: "will be sent", explanation: "Use the passive.", category: "verb_form", category_label: "Verb form", is_mistake: true },
    { original: "I want to inform you", improved: "Please note", explanation: "Shorter.", category: "tone", category_label: "Tone / politeness", is_mistake: false },
  ],
  vocabulary: [{ original: "I want to inform you", suggestion: "Please note", why: "More professional." }],
  exercises: [
    { index: 0, instruction: "Fix the verb after 'to'.", sentence: "I need to finished the slides.", model_answer: "I need to finish the slides.", attempts: 0, solved: false },
    { index: 1, instruction: "Use the passive.", sentence: "The invoice will pay on Friday.", model_answer: "The invoice will be paid on Friday.", attempts: 0, solved: false },
  ],
  estimated_cost_usd: 0.004,
};

const emptyList: WritingList = { items: [], total: 0, repeated_mistakes: [] };
const fullList: WritingList = {
  items: [{ id: 7, kind: "email", preview: ORIGINAL, mistake_count: 2, created_at: writing.created_at }],
  total: 1,
  repeated_mistakes: [{ key: "verb_form", label: "Verb form", count: 3, submissions: 2 }],
};

function base(extra: Record<string, unknown> = {}) {
  return {
    "GET /api/catalog": catalogFixture,
    "GET /api/settings": settingsFixture,
    "GET /api/providers": providerStatus("valid"),
    ...extra,
  };
}

function renderPage(route = "/writing") {
  return renderWithProviders(
    <Routes>
      <Route path="/writing" element={<WritingPracticePage />} />
    </Routes>,
    { route },
  );
}

describe("WritingPracticePage", () => {
  it("submits a text and shows original and improved versions side by side", async () => {
    let list = emptyList;
    const { calls } = mockBackend(
      base({
        "GET /api/writing": () => ({ body: list }),
        "POST /api/writing": () => {
          list = fullList;
          return { status: 201, body: writing };
        },
        "GET /api/writing/7": writing,
      }),
    );
    renderPage();
    const user = userEvent.setup();
    expect(await screen.findByText(/Nothing checked yet/)).toBeInTheDocument();
    expect(screen.getByText(/sent to OpenAI for checking/)).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "Email" }));
    await user.type(screen.getByLabelText("Who is it for? (optional)"), "My team");
    await user.type(screen.getByLabelText("Your text"), ORIGINAL);
    await user.click(screen.getByRole("button", { name: /check my writing/i }));

    await waitFor(() =>
      expect(calls.find((c) => c.key === "POST /api/writing")?.body).toEqual({ kind: "email", context: "My team", text: ORIGINAL }),
    );
    const original = await screen.findByRole("region", { name: "Your original text" });
    expect(original).toHaveTextContent(ORIGINAL);
    // Emails open on the professional version.
    expect(screen.getByRole("region", { name: "Professional version" })).toHaveTextContent("Please note that the report will be sent tomorrow.");
    await user.click(screen.getByRole("tab", { name: "Corrected" }));
    expect(screen.getByRole("region", { name: "Corrected version" })).toHaveTextContent("I want to inform you that the report will be sent");

    expect(screen.getByText("2 mistakes and 1 style improvement.")).toBeInTheDocument();
    expect(screen.getByText("Use the base verb after 'to'.")).toBeInTheDocument();
    expect(screen.getByText("Clear message. Watch verb forms.")).toBeInTheDocument();
    // History and repeated mistakes update.
    const aside = screen.getByRole("complementary", { name: "Your writing" });
    expect(await within(aside).findByText("3× in 2 texts")).toBeInTheDocument();
    expect(within(aside).getByRole("button", { name: /Hi team/ })).toHaveAttribute("aria-current", "true");
  });

  it("checks rewriting exercises and shows feedback", async () => {
    const { calls } = mockBackend(
      base({
        "GET /api/writing": fullList,
        "GET /api/writing/7": writing,
        "POST /api/writing/7/exercises/1/attempts": () => ({
          body: {
            is_correct: false,
            feedback: "Use 'be paid', not 'paid'.",
            suggestion: "The invoice will be paid on Friday.",
            model_answer: "The invoice will be paid on Friday.",
            exercise: { ...writing.exercises[1], attempts: 1 },
          },
        }),
        "POST /api/writing/7/exercises/0/attempts": () => ({
          body: { is_correct: true, feedback: "Exactly right. Well done!", suggestion: null, model_answer: "I need to finish the slides.", exercise: { ...writing.exercises[0], attempts: 1, solved: true } },
        }),
      }),
    );
    renderPage("/writing?id=7");
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Your answer to exercise 2"), "The invoice will paid on Friday.");
    await user.click(screen.getAllByRole("button", { name: "Check" })[1]);
    expect(await screen.findByText("Use 'be paid', not 'paid'.")).toBeInTheDocument();
    expect(calls.find((c) => c.key === "POST /api/writing/7/exercises/1/attempts")?.body).toEqual({ answer: "The invoice will paid on Friday." });
    await user.click(screen.getByRole("button", { name: "Show the model answer" }));
    expect(screen.getByText(/Model answer:/).parentElement).toHaveTextContent("The invoice will be paid on Friday.");

    await user.type(screen.getByLabelText("Your answer to exercise 1"), "I need to finish the slides.");
    await user.click(screen.getAllByRole("button", { name: "Check" })[0]);
    expect(await screen.findByText("Exactly right. Well done!")).toBeInTheDocument();
    expect(await screen.findByText("1 of 2 done")).toBeInTheDocument();
  });

  it("asks for a key when the chosen provider has none", async () => {
    mockBackend(base({ "GET /api/providers": providerStatus("not_configured"), "GET /api/writing": emptyList }));
    renderPage();
    expect(await screen.findByText(/Add a working OpenAI key/)).toBeInTheDocument();
    await userEvent.setup().type(screen.getByLabelText("Your text"), "I has a question about the invoice.");
    expect(screen.getByRole("button", { name: /check my writing/i })).toBeDisabled();
  });

  it("shows the provider's error and deletes saved writing", async () => {
    let list = fullList;
    const { calls } = mockBackend(
      base({
        "GET /api/writing": () => ({ body: list }),
        "POST /api/writing": () => ({ status: 402, body: { error: { code: "quota_exceeded", message: "Your OpenAI quota is used up." } } }),
        "GET /api/writing/7": writing,
        "DELETE /api/writing/7": () => {
          list = emptyList;
          return { status: 204 };
        },
      }),
    );
    renderPage();
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Your text"), "I has a question.");
    await user.click(screen.getByRole("button", { name: /check my writing/i }));
    expect(await screen.findByText("Your OpenAI quota is used up.")).toBeInTheDocument();

    await user.click(within(screen.getByRole("complementary", { name: "Your writing" })).getByRole("button", { name: /Hi team/ }));
    await user.click(await screen.findByRole("button", { name: /delete/i }));
    await waitFor(() => expect(calls.some((c) => c.key === "DELETE /api/writing/7")).toBe(true));
    expect(await screen.findByLabelText("Your text")).toBeInTheDocument();
    expect(await screen.findByText(/Nothing checked yet/)).toBeInTheDocument();
  });
});
