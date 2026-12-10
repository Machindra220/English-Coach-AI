import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { mockBackend, renderWithProviders } from "@/test/render";
import type { PresentationProgress as Progress } from "@/types/api";
import { PresentationProgress } from "./PresentationProgress";

const point = (id: number, facing: number | null, down: number | null) => ({
  id,
  started_at: `2026-12-0${id}T10:00:00Z`,
  mode: "interview" as const,
  data_quality: "good" as const,
  duration_sec: 300,
  facing_camera_pct: facing,
  looking_down_pct: down,
  shoulders_level_pct: 80,
  out_of_frame_per_min: 0.4,
});

const base: Progress = {
  sessions: 4,
  usable_sessions: 3,
  practice_minutes: 20,
  this_month_minutes: 15,
  last_month_minutes: 5,
  points: [point(1, 70, 20), point(2, null, null), point(3, 90, 10)],
  frequent_areas: [{ area: "head", sessions: 2 }],
};

describe("PresentationProgress", () => {
  it("shows totals, frequent areas and a table with gaps marked as not measured", async () => {
    mockBackend({ "GET /api/presentation/progress": base });
    renderWithProviders(<PresentationProgress />);
    expect(await screen.findByText("20 min")).toBeInTheDocument();
    expect(screen.getByText("3 with enough camera data")).toBeInTheDocument();
    expect(screen.getByText("Head position")).toBeInTheDocument();
    expect(screen.getByText("2 of 3")).toBeInTheDocument();
    // Average of the measured facing values only (70, 90), not a zero for the gap.
    expect(screen.getByText("80%")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Show as table" }));
    expect(screen.getAllByText("not measured")).toHaveLength(2);
    expect(screen.getAllByRole("row")).toHaveLength(4);
  });

  it("asks for more sessions instead of drawing a trend with fewer than 3", async () => {
    mockBackend({ "GET /api/presentation/progress": { ...base, usable_sessions: 2, points: base.points.slice(0, 2) } });
    renderWithProviders(<PresentationProgress />);
    expect(await screen.findByText(/Trends appear after 3 sessions/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Show as table" })).not.toBeInTheDocument();
  });

  it("sends the mode and range filters", async () => {
    const { calls } = mockBackend({ "GET /api/presentation/progress": base });
    renderWithProviders(<PresentationProgress />);
    await screen.findByText("20 min");
    expect(calls.at(-1)!.url).toContain("days=90");
    await userEvent.click(screen.getByRole("tab", { name: "Interview" }));
    await userEvent.click(screen.getByRole("tab", { name: "All time" }));
    await waitFor(() => expect(calls.at(-1)!.url).toMatch(/mode=interview/));
    expect(calls.at(-1)!.url).not.toContain("days=");
  });
});
