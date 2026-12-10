import { describe, expect, it } from "vitest";
import { MEETING_SCENARIOS, PRESENTATION_TOPICS, pointsFor, scenarioFor, titleFor, type ModeConfig } from "./modes";
import { SCENARIO_BY_KEY } from "./scenarios";

const cfg = (over: Partial<ModeConfig>): ModeConfig => ({
  mode: "interview",
  interviewType: "general",
  role: "",
  presentationTopic: "self_introduction",
  meetingScenario: "project_update",
  ...over,
});

describe("practice modes", () => {
  it("uses STAR talking points and a clear title for behavioural interviews", () => {
    const c = cfg({ interviewType: "behavioural", role: "Team lead" });
    expect(titleFor(c)).toBe("Behavioural interview: Team lead");
    expect(pointsFor(c)[0]).toMatch(/STAR/);
    expect(pointsFor(cfg({}))[0]).not.toMatch(/STAR/);
  });

  it("maps every topic and meeting to a known camera scenario", () => {
    for (const t of PRESENTATION_TOPICS) expect(SCENARIO_BY_KEY[scenarioFor(cfg({ mode: "presentation", presentationTopic: t.key }))]).toBeDefined();
    for (const m of MEETING_SCENARIOS) expect(SCENARIO_BY_KEY[scenarioFor(cfg({ mode: "meeting", meetingScenario: m.key }))]).toBeDefined();
    expect(scenarioFor(cfg({ mode: "presentation", presentationTopic: "product_demo" }))).toBe("product_demo");
    expect(scenarioFor(cfg({ mode: "meeting", meetingScenario: "daily_standup" }))).toBe("standup_update");
    expect(titleFor(cfg({ mode: "meeting", meetingScenario: "negotiation" }))).toBe("Meeting: Negotiating a deadline");
  });
});
