import { describe, expect, it } from "vitest";
import { face, hand, pose } from "@/test/visionFixtures";
import { buildBaseline, computeSignals, evaluateConditions, headPose, MotionTracker, shoulderInfo, stance } from "./signals";
import type { BodySignals } from "./types";

const W = 1280, H = 720;
const obs = (o: Partial<Parameters<typeof computeSignals>[0]> = {}) => computeSignals({ t: 0, width: W, height: H, ...o });

describe("head pose", () => {
  it("is neutral for a face looking straight at the camera", () => {
    const p = headPose(face(), W, H)!;
    expect(Math.abs(p.roll)).toBeLessThan(1);
    expect(Math.abs(p.yaw)).toBeLessThan(1);
    expect(Math.abs(p.pitch)).toBeLessThan(1);
  });

  it("measures roll from the eye line", () => {
    expect(headPose(face({ roll: 20 }), W, H)!.roll).toBeCloseTo(20, 0);
    expect(headPose(face({ roll: -15 }), W, H)!.roll).toBeCloseTo(-15, 0);
  });

  it("measures yaw from the nose position between the face edges", () => {
    expect(Math.abs(headPose(face({ yawShift: 0.3 }), W, H)!.yaw)).toBeGreaterThan(30);
  });

  it("reports looking down as positive pitch (chin further from the camera)", () => {
    expect(headPose(face({ pitchDz: 0.12 }), W, H)!.pitch).toBeGreaterThan(14);
    expect(headPose(face({ pitchDz: -0.12 }), W, H)!.pitch).toBeLessThan(-14);
  });
});

describe("shoulders and stance", () => {
  it("measures shoulder tilt in true pixels", () => {
    expect(shoulderInfo(pose(), W, H)!.tilt).toBeCloseTo(0, 1);
    const tilted = shoulderInfo(pose({ leftY: 0.7, rightY: 0.8 }), W, H)!;
    expect(tilted.tilt).toBeGreaterThan(7);
  });

  it("ignores shoulders that are not clearly visible", () => {
    expect(shoulderInfo(pose({ vis: 0.3 }), W, H)).toBeNull();
    expect(shoulderInfo(pose({ leftY: 1.08 }), W, H)).toBeNull();
  });

  it("only claims standing or sitting when hips and knees are visible", () => {
    expect(stance(pose(), H)).toBe("unknown");
    expect(stance(pose({ hips: true, standing: true }), H)).toBe("standing");
    expect(stance(pose({ hips: true, standing: false }), H)).toBe("sitting");
  });
});

describe("conditions", () => {
  const base = { bodySpeed: null, wristSpeed: null, faceMissingMs: 0, handsEnabled: true };

  it("leaves everything unknown when nothing is visible, except leaving the frame after a while", () => {
    const s = obs();
    const c = evaluateConditions({ ...base, signals: s, baseline: null, faceMissingMs: 500 });
    expect(c.looking_down).toBeNull();
    expect(c.uneven_shoulders).toBeNull();
    expect(c.hands_visible).toBeNull();
    expect(c.out_of_frame).toBe(false);
    expect(evaluateConditions({ ...base, signals: s, baseline: null, faceMissingMs: 2000 }).out_of_frame).toBe(true);
  });

  it("uses the calibrated neutral head position", () => {
    const neutral = buildBaseline(Array.from({ length: 10 }, () => obs({ face: face({ pitchDz: 0.05 }), pose: pose() })))!;
    const slightlyDown = obs({ face: face({ pitchDz: 0.05 }), pose: pose() });
    expect(evaluateConditions({ ...base, signals: slightlyDown, baseline: neutral }).looking_down).toBe(false);
    const down = obs({ face: face({ pitchDz: 0.2 }), pose: pose() });
    expect(evaluateConditions({ ...base, signals: down, baseline: neutral }).looking_down).toBe(true);
  });

  it("clamps the neutral pitch so starting with your head down doesn't hide it", () => {
    const b = buildBaseline(Array.from({ length: 10 }, () => obs({ face: face({ pitchDz: 0.3 }) })))!;
    expect(b.pitch).toBe(12);
  });

  it("detects slumping and leaning in relative to calibration", () => {
    const b = buildBaseline(Array.from({ length: 10 }, () => obs({ face: face(), pose: pose() })))!;
    const slump = obs({ face: face(), pose: pose({ noseY: 0.6 }) });
    expect(evaluateConditions({ ...base, signals: slump, baseline: b }).slumped).toBe(true);
    const closer = obs({ face: face({ w: 0.28 }), pose: pose() });
    expect(evaluateConditions({ ...base, signals: closer, baseline: b }).leaning_in).toBe(true);
  });

  it("flags framing problems", () => {
    const c = evaluateConditions({ ...base, signals: obs({ face: face({ cx: 0.85 }) }), baseline: null });
    expect(c.off_center).toBe(true);
    expect(evaluateConditions({ ...base, signals: obs({ face: face({ w: 0.5 }) }), baseline: null }).too_close).toBe(true);
    expect(evaluateConditions({ ...base, signals: obs({ face: face({ w: 0.06 }) }), baseline: null }).too_far).toBe(true);
  });

  it("only judges low light from the whole frame", () => {
    expect(evaluateConditions({ ...base, signals: obs({ brightness: 20 }), baseline: null }).low_light).toBe(true);
    expect(evaluateConditions({ ...base, signals: obs({ brightness: 90 }), baseline: null }).low_light).toBe(false);
  });

  it("reports hands only when the hand model ran", () => {
    const withHands = obs({ face: face(), hands: [hand(0.3, 0.8)] });
    expect(evaluateConditions({ ...base, signals: withHands, baseline: null }).hands_visible).toBe(true);
    expect(evaluateConditions({ ...base, signals: withHands, baseline: null, handsEnabled: false }).hands_visible).toBeNull();
    expect(evaluateConditions({ ...base, signals: obs({ face: face(), hands: [] }), baseline: null }).hands_visible).toBe(false);
    expect(evaluateConditions({ ...base, signals: obs({ face: face(), hands: undefined }), baseline: null }).hands_visible).toBeNull();
  });

  it("detects a hand at the face", () => {
    const s = obs({ face: face(), hands: [hand(0.5, 0.4)] });
    expect(evaluateConditions({ ...base, signals: s, baseline: null }).hand_on_face).toBe(true);
  });
});

describe("motion", () => {
  it("returns speed in widths per second", () => {
    const m = new MotionTracker(1500);
    expect(m.push(0, { x: 0, y: 0 }, 100)).toBeNull();
    m.push(100, { x: 10, y: 0 }, 100);
    const v = m.push(200, { x: 20, y: 0 }, 100)!;
    expect(v).toBeCloseTo(1, 5); // 20 px in 0.2 s at 100 px/width
    expect(m.push(300, null, null)).toBeNull();
  });

  it("baseline needs enough face samples", () => {
    const few: BodySignals[] = [obs({ face: face() })];
    expect(buildBaseline(few)).toBeNull();
  });
});
