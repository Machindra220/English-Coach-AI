import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Route, Routes } from "react-router-dom";
import { SessionDetailPage } from "./SessionDetailPage";
import { completedReport } from "@/test/coachingFixtures";
import { endedDetail } from "@/test/fakes";
import { mockBackend, renderWithProviders } from "@/test/render";

const renderPage = () =>
  renderWithProviders(
    <Routes>
      <Route path="/history/:id" element={<SessionDetailPage />} />
    </Routes>,
    { route: "/history/7" },
  );

afterEach(() => vi.unstubAllGlobals());

describe("SessionDetailPage report", () => {
  it("shows scores, the original next to the correction, vocabulary and the next topic", async () => {
    mockBackend({ "GET /api/sessions/7": endedDetail, "GET /api/sessions/7/report": completedReport });
    renderPage();
    expect(await screen.findByText("Feedback report")).toBeInTheDocument();
    expect(screen.getByTestId("score-grammar")).toHaveTextContent("40");
    expect(screen.getByTestId("score-vocabulary")).toHaveTextContent("≈ B1");
    expect(screen.getByTestId("score-pronunciation")).toHaveTextContent("Not assessed");
    const card = screen.getByTestId("correction");
    expect(card).toHaveTextContent("I didn't went to the meeting");
    expect(card).toHaveTextContent("I didn't go to the meeting");
    expect(card).toHaveTextContent("I wasn't able to attend the meeting");
    expect(card).toHaveTextContent("After 'didn't' use the base verb.");
    expect(screen.getByText("a significant challenge")).toBeInTheDocument();
    expect(screen.getByText("180 wpm")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /start this topic/i })).toHaveAttribute("href", "/practice?topic=meetings");
    expect(screen.getByRole("link", { name: /practise these/i })).toHaveAttribute("href", "/mistakes?session=7");
    expect(screen.getByRole("button", { name: /re-analyse/i })).toBeInTheDocument();
  });

  it("hides re-analyse once practice has started", async () => {
    const practised = { ...completedReport, corrections: [{ ...completedReport.corrections[0], attempts: 2 }] };
    mockBackend({ "GET /api/sessions/7": endedDetail, "GET /api/sessions/7/report": practised });
    renderPage();
    expect(await screen.findByText("Feedback report")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /re-analyse/i })).not.toBeInTheDocument();
  });

  it("shows progress while the report is being prepared", async () => {
    mockBackend({ "GET /api/sessions/7": endedDetail, "GET /api/sessions/7/report": { ...completedReport, status: "running", scores: [], content: null } });
    renderPage();
    expect(await screen.findByText(/preparing your feedback report/i)).toBeInTheDocument();
  });

  it("lets you request a report when there is none", async () => {
    const { calls } = mockBackend({
      "GET /api/sessions/7": endedDetail,
      "GET /api/sessions/7/report": () => ({ body: null }),
      "POST /api/sessions/7/report": () => ({ status: 202, body: { ...completedReport, status: "pending", scores: [], content: null } }),
    });
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: /analyse this session/i }));
    await waitFor(() => expect(calls.some((c) => c.key === "POST /api/sessions/7/report")).toBe(true));
    expect(await screen.findByText(/preparing your feedback report/i)).toBeInTheDocument();
  });

  it("explains a failed report and offers a retry", async () => {
    mockBackend({
      "GET /api/sessions/7": endedDetail,
      "GET /api/sessions/7/report": { ...completedReport, status: "failed", error_message: "OpenAI is temporarily unavailable.", scores: [], content: null, corrections: [] },
    });
    renderPage();
    expect(await screen.findByText("OpenAI is temporarily unavailable.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /try again/i })).toBeInTheDocument();
  });

  it("says when a session was too short to analyse", async () => {
    mockBackend({
      "GET /api/sessions/7": endedDetail,
      "GET /api/sessions/7/report": { ...completedReport, status: "insufficient", error_message: "Not enough speech to analyse.", scores: [], content: null, corrections: [] },
    });
    renderPage();
    expect(await screen.findByText("Not enough to analyse")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /try again/i })).not.toBeInTheDocument();
  });
});
