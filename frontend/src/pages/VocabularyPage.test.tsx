import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { VocabularyPage } from "./VocabularyPage";
import { mockBackend, renderWithProviders } from "@/test/render";

const word = {
  id: 5,
  message_id: 3,
  original_phrase: "a big problem",
  suggestion: "a significant challenge",
  meaning: "More precise.",
  example: "We face a significant challenge.",
  when_to_use: "Meetings",
  status: "new",
  learned_at: null,
  session_id: 7,
  session_topic: "Office Communication",
  session_started_at: new Date().toISOString(),
};

afterEach(() => vi.unstubAllGlobals());

describe("VocabularyPage", () => {
  it("lists words with meaning, example and a listen button, and marks one learned", async () => {
    const { calls } = mockBackend({
      "GET /api/vocabulary": { items: [word], total: 1, counts: { new: 1, learned: 2 } },
      "PUT /api/vocabulary/5/status": { ...word, status: "learned" },
    });
    renderWithProviders(<VocabularyPage />, { route: "/vocabulary" });
    expect(await screen.findByText("a significant challenge")).toBeInTheDocument();
    expect(screen.getByText("“We face a significant challenge.”")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /learned/i })).toHaveTextContent("2");
    expect(screen.getByRole("button", { name: /listen to example/i })).toBeInTheDocument();
    expect(calls[0].url).toContain("status=new");
    await userEvent.click(screen.getByRole("button", { name: /mark as learned/i }));
    await waitFor(() => expect(calls.find((c) => c.key === "PUT /api/vocabulary/5/status")?.body).toEqual({ status: "learned" }));
  });

  it("shows an empty state", async () => {
    mockBackend({ "GET /api/vocabulary": { items: [], total: 0, counts: { new: 0, learned: 0 } } });
    renderWithProviders(<VocabularyPage />, { route: "/vocabulary" });
    expect(await screen.findByText("No new words yet")).toBeInTheDocument();
  });
});
