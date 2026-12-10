import { describe, expect, it } from "vitest";
import { VISION_CONFIG } from "./config";
import { FeedbackEngine } from "./feedbackEngine";
import type { ConditionKey, Conditions } from "./types";

const KEYS: ConditionKey[] = [
  "out_of_frame", "off_center", "too_close", "too_far", "low_light", "looking_down", "head_tilt", "looking_away", "facing_camera",
  "uneven_shoulders", "shoulders_level", "leaning_in", "slumped", "leaning_side", "restless", "still", "hands_visible", "gesturing", "hand_on_face",
];
const cond = (over: Partial<Conditions> = {}): Conditions => ({ ...(Object.fromEntries(KEYS.map((k) => [k, false])) as Conditions), ...over });
const unknown = (): Conditions => Object.fromEntries(KEYS.map((k) => [k, null])) as Conditions;

/** Feeds the same conditions every 100 ms from `from` to `to` and returns the tips that appeared. */
function run(e: FeedbackEngine, from: number, to: number, c: Conditions) {
  const seen: string[] = [];
  let last: number | null = null;
  for (let t = from; t <= to; t += 100) {
    const tip = e.update(t, c);
    if (tip && tip.key !== last) seen.push(`${t}:${tip.id}`);
    last = tip?.key ?? null;
  }
  return seen;
}

describe("FeedbackEngine", () => {
  it("waits for the sustain time before showing a tip", () => {
    const e = new FeedbackEngine();
    const tips = run(e, 0, 3000, cond({ looking_down: true }));
    expect(tips).toEqual(["2500:looking_down"]);
  });

  it("never fires on unknown conditions", () => {
    const e = new FeedbackEngine();
    expect(run(e, 0, 120_000, unknown())).toEqual([]);
  });

  it("does not repeat a tip within its cooldown and keeps a gap between tips", () => {
    const e = new FeedbackEngine();
    const tips = run(e, 0, 60_000, cond({ looking_down: true, head_tilt: true }));
    const times = tips.map((s) => Number(s.split(":")[0]));
    for (let i = 1; i < times.length; i++) expect(times[i] - times[i - 1]).toBeGreaterThanOrEqual(VISION_CONFIG.feedback.minGapMs);
    const down = tips.filter((s) => s.endsWith("looking_down")).map((s) => Number(s.split(":")[0]));
    for (let i = 1; i < down.length; i++) expect(down[i] - down[i - 1]).toBeGreaterThanOrEqual(VISION_CONFIG.feedback.perTipCooldownMs);
    expect(tips[0]).toBe("2500:looking_down"); // higher priority first
    expect(tips[1].endsWith("head_tilt")).toBe(true);
  });

  it("resets a condition's timer when it stops (beyond the grace period)", () => {
    const e = new FeedbackEngine();
    run(e, 0, 2000, cond({ looking_down: true }));
    run(e, 2100, 3000, cond());
    expect(run(e, 3100, 5000, cond({ looking_down: true }))).toEqual([]);
  });

  it("tolerates one missed frame", () => {
    const e = new FeedbackEngine();
    run(e, 0, 2000, cond({ looking_down: true }));
    e.update(2100, cond({ looking_down: null }));
    expect(run(e, 2200, 2600, cond({ looking_down: true }))).toEqual(["2500:looking_down"]);
  });

  it("hides a tip after it has been shown for a while", () => {
    const e = new FeedbackEngine();
    run(e, 0, 2500, cond({ looking_down: true }));
    expect(e.update(2600, cond())).not.toBeNull();
    expect(e.update(2500 + VISION_CONFIG.feedback.showForMs + 100, cond())).toBeNull();
  });

  it("gives occasional positive feedback only for measured good behaviour", () => {
    const e = new FeedbackEngine();
    const tips = run(e, 0, 61_000, cond({ facing_camera: true }));
    expect(tips).toEqual(["60000:positive"]);
    const none = new FeedbackEngine();
    expect(run(none, 0, 61_000, cond())).toEqual([]);
  });

  it("shows nothing when tips are muted, but still counts nothing as shown", () => {
    const e = new FeedbackEngine();
    e.setEnabled(false);
    expect(run(e, 0, 10_000, cond({ looking_down: true }))).toEqual([]);
    expect(e.shownCount).toBe(0);
  });
});
