import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { AnalyticsPage } from "./AnalyticsPage";
import { analyticsFixture } from "@/test/analyticsFixture";
import { mockBackend, renderWithProviders } from "@/test/render";

beforeAll(() => {
  // Recharts' ResponsiveContainer needs ResizeObserver.
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => vi.unstubAllGlobals());

describe("AnalyticsPage", () => {
  it("shows streak, totals, improvement, recurring mistakes with trend, and recommendations", async () => {
    vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
    const { calls } = mockBackend({ "GET /api/analytics": analyticsFixture });
    renderWithProviders(<AnalyticsPage />, { route: "/analytics" });
    expect(await screen.findByText("3 days")).toBeInTheDocument();
    expect(calls[0].url).toMatch(/tz_offset_minutes=-?\d+/);
    expect(screen.getByText("2 of 10")).toBeInTheDocument();
    expect(screen.getByText("3 of 7")).toBeInTheDocument();
    expect(screen.getByTestId("improvement-grammar")).toHaveTextContent("70+20was 50");
    expect(screen.getByText("Improving")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /practise these/i })).toHaveAttribute("href", "/mistakes?category=preposition");
    // The score chart can be read as a table.
    await userEvent.click(await screen.findByRole("button", { name: /show as table/i }, { timeout: 10_000 }));
    expect(screen.getAllByRole("row").length).toBeGreaterThan(4);
  });

  it("shows an empty state before any session", async () => {
    vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
    mockBackend({ "GET /api/analytics": { ...analyticsFixture, total_sessions: 0 } });
    renderWithProviders(<AnalyticsPage />, { route: "/analytics" });
    expect(await screen.findByText("No progress to show yet")).toBeInTheDocument();
  });
});
