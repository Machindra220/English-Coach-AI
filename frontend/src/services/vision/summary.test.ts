import { describe, expect, it } from "vitest";
import { SessionAggregator } from "./sessionAggregator";
import { buildSummary, limitations } from "./summary";
import type { ConditionKey, Conditions } from "./types";

const KEYS: ConditionKey[] = [
  "out_of_frame", "off_center", "too_close", "too_far", "low_light", "looking_down", "head_tilt", "looking_away", "facing_camera",
  "uneven_shoulders", "shoulders_level", "leaning_in", "slumped", "leaning_side", "restless", "still", "hands_visible", "gesturing", "hand_on_face",
];
const cond = (over: Partial<Conditions> = {}, unknownKeys: ConditionKey[] = []): Conditions => {
  const c = Object.fromEntries(KEYS.map((k) => [k, false])) as Conditions;
  for (const k of unknownKeys) c[k] = null;
  return { ...c, ...over };
};

/** Simulates `seconds` of frames at 10 fps; `at(t)` returns that frame's conditions. */
function simulate(seconds: number, at: (t: number) => Conditions, opts = { faceVisible: true, handsRunning: true }) {
  const a = new SessionAggregator();
  for (let t = 0; t <= seconds * 1000; t += 100) a.add(t, at(t), { ...opts, stance: "unknown" });
  return a.counts;
}

describe("session summary", () => {
  it("measures percentages from real time totals", () => {
    const counts = simulate(100, (t) => cond({ facing_camera: t < 80_000, looking_down: t >= 80_000, shoulders_level: true, hands_visible: false }, ["gesturing"]));
    const s = buildSummary(counts);
    expect(counts.analysedSec).toBeCloseTo(100, 0);
    expect(s.metrics.head.facing_camera_pct).toBeCloseTo(80, 0);
    expect(s.metrics.head.looking_down_pct).toBeCloseTo(20, 0);
    expect(s.data_quality).toBe("good");
    expect(s.highlights).toContain("You faced the camera for 80% of the time.");
    const head = s.improvements.find((i) => i.area === "head");
    expect(head?.observation).toBe("Your head was tilted downward for 20% of the time.");
  });

  it("says when there isn't enough data and makes no claims", () => {
    const s = buildSummary(simulate(12, () => cond()));
    expect(s.data_quality).toBe("insufficient");
    expect(s.highlights).toEqual([]);
    expect(s.improvements).toEqual([]);
  });

  it("marks body parts that were never visible as unavailable", () => {
    const unknown: ConditionKey[] = ["uneven_shoulders", "shoulders_level", "slumped", "leaning_side", "restless", "still", "hands_visible", "gesturing", "hand_on_face"];
    const s = buildSummary(simulate(90, () => cond({ facing_camera: true }, unknown), { faceVisible: true, handsRunning: false }));
    expect(s.metrics.posture.available).toBe(false);
    expect(s.metrics.hands.available).toBe(false);
    expect(s.metrics.movement.level).toBeNull();
    expect(s.data_quality).toBe("limited");
    const notes = limitations(s.metrics, 90, s.data_quality);
    expect(notes.some((n) => n.includes("shoulders"))).toBe(true);
    expect(notes.some((n) => n.includes("not eye contact"))).toBe(true);
  });

  it("does not count long gaps (paused or hidden tab) as observed time", () => {
    const a = new SessionAggregator();
    a.add(0, cond(), { faceVisible: true, handsRunning: true, stance: "unknown" });
    a.add(100, cond(), { faceVisible: true, handsRunning: true, stance: "unknown" });
    a.add(30_000, cond(), { faceVisible: true, handsRunning: true, stance: "unknown" });
    expect(a.counts.analysedSec).toBeCloseTo(0.1, 5);
  });

  it("counts how often the user left the frame", () => {
    const counts = simulate(60, (t) => cond({ out_of_frame: Math.floor(t / 5000) % 3 === 2 }));
    expect(buildSummary(counts).metrics.framing.out_of_frame_events).toBe(4);
  });

  it("rates gestures only from time the hands were visible", () => {
    const counts = simulate(100, (t) => cond({ hands_visible: true, gesturing: t % 1000 < 300 }));
    const s = buildSummary(counts);
    expect(s.metrics.hands.gesture_level).toBe("natural");
    expect(s.metrics.hands.active_gesture_pct).toBeCloseTo(30, 0);
  });
});
