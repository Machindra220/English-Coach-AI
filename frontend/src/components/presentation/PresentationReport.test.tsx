import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { mockBackend, renderWithProviders } from "@/test/render";
import type { PresentationPlan } from "@/types/api";
import { PlanView, PresentationReport } from "./PresentationReport";

const plan: PresentationPlan = {
  summary: "A clear introduction.",
  clarity: "Well ordered.",
  professionalism: "Professional tone.",
  did_well: [{ point: "You faced the camera.", evidence_type: "camera", evidence: "head.facing_camera_pct" }],
  improve: [{ point: "Say the result first.", evidence_type: "transcript", evidence: "we restored it within two hours", suggestion: "Lead with the outcome." }],
  body_language_exercises: ["Keep your chin level for one minute."],
  speaking_exercises: ["Answer in 60 seconds."],
  next_session: { mode: "interview", topic: "Technical interview", duration_min: 10, reason: "Build on your story." },
  camera_limited: ["hands.gesture_level"],
  communication_available: true,
};

describe("PlanView", () => {
  it("shows points with their evidence and the suggested next session", async () => {
    const onStartNext = vi.fn();
    renderWithProviders(<PlanView plan={plan} cost={0.0123} onStartNext={onStartNext} />);
    expect(screen.getByText("You faced the camera.")).toBeInTheDocument();
    expect(screen.getByText(/You said: “we restored it within two hours”/)).toBeInTheDocument();
    expect(screen.getByText(/Some camera measurements weren't available/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /set it up/i }));
    expect(onStartNext).toHaveBeenCalledWith({ mode: "interview", topic: "Technical interview", durationMin: 10 });
  });
});

describe("PresentationReport", () => {
  it("offers a retry when the plan failed", async () => {
    const { calls } = mockBackend({
      "POST /api/presentation/sessions/3/plan": { id: 3, plan_status: "pending" },
    });
    const saved = { id: 3, practice_session_id: 9, plan_status: "failed", plan_error: "Provider error", plan: null } as never;
    renderWithProviders(<PresentationReport summary={{} as never} saved={saved} />);
    expect(screen.getByText("Provider error")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(calls.some((c) => c.key === "POST /api/presentation/sessions/3/plan")).toBe(true);
  });
});
