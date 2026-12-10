import { VISION_CONFIG as C } from "./config";
import type { Baseline, BodySignals, Box, Conditions, FrameObservation, HeadPose, Point, ShoulderInfo, Stance } from "./types";

const DEG = 180 / Math.PI;

// Face Landmarker mesh indices
const NOSE_TIP = 1;
const FOREHEAD = 10;
const CHIN = 152;
const EYE_OUTER_A = 33;
const EYE_OUTER_B = 263;
const CHEEK_A = 234;
const CHEEK_B = 454;

// Pose Landmarker indices
const P_NOSE = 0;
const P_SHOULDER_L = 11;
const P_SHOULDER_R = 12;
const P_HIP_L = 23;
const P_HIP_R = 24;
const P_KNEE_L = 25;
const P_KNEE_R = 26;

// Hand Landmarker indices
const H_WRIST = 0;
const H_TIPS = [4, 8, 12, 16, 20];

export function faceBox(face: Point[]): Box {
  let minX = 1, minY = 1, maxX = 0, maxY = 0;
  for (const p of face) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { x: minX, y: minY, w: Math.max(0, maxX - minX), h: Math.max(0, maxY - minY) };
}

/**
 * Head direction from face mesh geometry.
 * - roll: angle of the line between the outer eye corners.
 * - yaw: where the nose tip sits between the two face edges (0.5 = straight on).
 * - pitch: forehead-to-chin line tipped in depth. Looking down moves the chin away
 *   from the camera (larger z) and the forehead towards it, so the angle is positive.
 * Pixel sizes are used so a 16:9 frame doesn't distort angles. MediaPipe's z uses
 * roughly the same scale as x (image width).
 */
export function headPose(face: Point[], width: number, height: number): HeadPose | null {
  const nose = face[NOSE_TIP], top = face[FOREHEAD], chin = face[CHIN];
  const ea = face[EYE_OUTER_A], eb = face[EYE_OUTER_B], ca = face[CHEEK_A], cb = face[CHEEK_B];
  if (!nose || !top || !chin || !ea || !eb || !ca || !cb) return null;

  const left = ea.x < eb.x ? ea : eb;
  const right = ea.x < eb.x ? eb : ea;
  const roll = Math.atan2((right.y - left.y) * height, (right.x - left.x) * width) * DEG;

  const span = cb.x - ca.x;
  const ratio = span === 0 ? 0.5 : (nose.x - ca.x) / span;
  const yaw = Math.asin(Math.max(-1, Math.min(1, (ratio - 0.5) * 2))) * DEG;

  const dy = (chin.y - top.y) * height;
  const dz = ((chin.z ?? 0) - (top.z ?? 0)) * width;
  const pitch = Math.atan2(dz, dy) * DEG;

  return { pitch, yaw, roll };
}

const visible = (p: Point | undefined): p is Point =>
  !!p && (p.visibility ?? 1) >= C.minVisibility && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1;

export function shoulderInfo(pose: Point[], width: number, height: number): ShoulderInfo | null {
  const l = pose[P_SHOULDER_L], r = pose[P_SHOULDER_R];
  if (!visible(l) || !visible(r)) return null;
  const dx = (l.x - r.x) * width;
  const dy = (l.y - r.y) * height;
  const w = Math.hypot(dx, dy);
  if (w < 1) return null;
  let tilt = Math.abs(Math.atan2(dy, dx) * DEG);
  if (tilt > 90) tilt = 180 - tilt;
  const centre = { x: (l.x + r.x) / 2, y: (l.y + r.y) / 2 };
  const nose = pose[P_NOSE];
  const hasNose = visible(nose);
  return {
    tilt,
    width: w,
    centre,
    neckRatio: hasNose ? ((centre.y - nose.y) * height) / w : null,
    sideOffset: hasNose ? ((nose.x - centre.x) * width) / w : null,
  };
}

/** Standing vs sitting is only claimed when hips and knees are in view. */
export function stance(pose: Point[] | null | undefined, height: number): Stance {
  if (!pose) return "unknown";
  const sh = [pose[P_SHOULDER_L], pose[P_SHOULDER_R]];
  const hips = [pose[P_HIP_L], pose[P_HIP_R]];
  const knees = [pose[P_KNEE_L], pose[P_KNEE_R]];
  if (![...sh, ...hips, ...knees].every(visible)) return "unknown";
  const avgY = (ps: (Point | undefined)[]) => ps.reduce((s, p) => s + (p as Point).y, 0) / ps.length;
  const torso = (avgY(hips) - avgY(sh)) * height;
  const thigh = (avgY(knees) - avgY(hips)) * height;
  if (torso <= 0) return "unknown";
  // A standing thigh points down (long vertical extent); a seated one points at the camera.
  return thigh / torso > 0.55 ? "standing" : "sitting";
}

export function computeSignals(obs: FrameObservation): BodySignals {
  const { width, height } = obs;
  let face: BodySignals["face"] = null;
  if (obs.face && obs.face.length > 0) {
    const head = headPose(obs.face, width, height);
    if (head) face = { box: faceBox(obs.face), head };
  }
  const shoulders = obs.pose ? shoulderInfo(obs.pose, width, height) : null;
  let hands: BodySignals["hands"] = null;
  if (obs.hands !== undefined && obs.hands !== null) {
    const wrists = obs.hands.map((h) => h[H_WRIST]).filter((p): p is Point => !!p);
    let nearFace = false;
    if (face) {
      const m = C.hands.nearFaceMargin;
      const b = face.box;
      nearFace = obs.hands.some((h) =>
        H_TIPS.some((i) => {
          const p = h[i];
          return !!p && p.x >= b.x - b.w * m && p.x <= b.x + b.w * (1 + m) && p.y >= b.y - b.h * m && p.y <= b.y + b.h * (1 + m);
        }),
      );
    }
    hands = { count: obs.hands.length, wrists, nearFace };
  }
  return {
    t: obs.t,
    face,
    shoulders,
    stance: stance(obs.pose, height),
    hands,
    brightness: obs.brightness ?? null,
  };
}

const median = (xs: number[]) => {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * Neutral position from the "get ready" seconds. Medians ignore brief glitches.
 * The neutral head pitch is clamped so starting with your head down can't make
 * looking down count as normal.
 */
export function buildBaseline(samples: BodySignals[]): Baseline | null {
  const withFace = samples.filter((s) => s.face);
  if (withFace.length < 5) return null;
  const pitch = median(withFace.map((s) => s.face!.head.pitch))!;
  const faceWidth = median(withFace.map((s) => s.face!.box.w))!;
  const necks = samples.map((s) => s.shoulders?.neckRatio).filter((v): v is number => v != null);
  const sides = samples.map((s) => s.shoulders?.sideOffset).filter((v): v is number => v != null);
  return {
    pitch: Math.max(-12, Math.min(12, pitch)),
    faceWidth,
    neckRatio: necks.length >= 5 ? median(necks) : null,
    sideOffset: sides.length >= 5 ? Math.max(-0.15, Math.min(0.15, median(sides)!)) : null,
  };
}

/** Speed of a point over a short window, in "widths" per second. */
export class MotionTracker {
  private samples: { t: number; x: number; y: number; scale: number }[] = [];
  private windowMs: number;
  constructor(windowMs: number = C.movement.windowMs) {
    this.windowMs = windowMs;
  }

  push(t: number, p: Point | null, scale: number | null): number | null {
    if (!p || !scale) {
      this.samples = [];
      return null;
    }
    this.samples.push({ t, x: p.x, y: p.y, scale });
    while (this.samples.length > 1 && t - this.samples[0].t > this.windowMs) this.samples.shift();
    if (this.samples.length < 3) return null;
    let dist = 0;
    for (let i = 1; i < this.samples.length; i++) {
      const a = this.samples[i - 1], b = this.samples[i];
      dist += Math.hypot(b.x - a.x, b.y - a.y) / b.scale;
    }
    const dt = (t - this.samples[0].t) / 1000;
    return dt > 0 ? dist / dt : null;
  }

  reset() {
    this.samples = [];
  }
}

export interface ConditionInputs {
  signals: BodySignals;
  baseline: Baseline | null;
  /** Shoulder-centre speed (shoulder widths per second), or null. */
  bodySpeed: number | null;
  /** Fastest wrist speed (shoulder or face widths per second), or null. */
  wristSpeed: number | null;
  /** How long the face has been missing (ms). */
  faceMissingMs: number;
  /** True when the hand model is running (not paused for performance). */
  handsEnabled: boolean;
}

/** Turns one frame's signals into observable conditions. Unknowns stay null. */
export function evaluateConditions(i: ConditionInputs): Conditions {
  const { signals: s, baseline: b } = i;
  const f = s.face;
  const sh = s.shoulders;
  const frameW = (box: Box) => box.w;

  const out: Conditions = {
    out_of_frame: f ? false : i.faceMissingMs >= C.framing.outOfFrameAfterMs,
    off_center: null,
    too_close: null,
    too_far: null,
    low_light: s.brightness == null ? null : s.brightness < C.lowLightLuma,
    looking_down: null,
    head_tilt: null,
    looking_away: null,
    facing_camera: null,
    uneven_shoulders: null,
    shoulders_level: null,
    leaning_in: null,
    slumped: null,
    leaning_side: null,
    restless: null,
    still: null,
    hands_visible: null,
    gesturing: null,
    hand_on_face: null,
  };

  if (f) {
    const cx = f.box.x + f.box.w / 2;
    const cy = f.box.y + f.box.h / 2;
    out.off_center = Math.abs(cx - 0.5) > C.framing.centreTolerance || cy < 0.12 || cy > 0.7;
    out.too_close = frameW(f.box) > C.framing.tooCloseFaceWidth;
    out.too_far = frameW(f.box) < C.framing.tooFarFaceWidth;
    const pitch = f.head.pitch - (b?.pitch ?? 0);
    out.looking_down = pitch > C.head.lookingDownDeg;
    out.head_tilt = Math.abs(f.head.roll) > C.head.tiltDeg;
    out.looking_away = Math.abs(f.head.yaw) > C.head.awayDeg;
    out.facing_camera = Math.abs(f.head.yaw) <= C.head.facingDeg && Math.abs(pitch) <= C.head.facingDeg;
    if (b) out.leaning_in = f.box.w > b.faceWidth * C.posture.leaningInFaceGrowth;
  }

  if (sh) {
    out.uneven_shoulders = sh.tilt > C.posture.unevenShouldersDeg;
    out.shoulders_level = !out.uneven_shoulders;
    if (b?.neckRatio != null && sh.neckRatio != null) out.slumped = sh.neckRatio < b.neckRatio * C.posture.slumpedNeckRatio;
    if (sh.sideOffset != null) out.leaning_side = Math.abs(sh.sideOffset - (b?.sideOffset ?? 0)) > C.posture.leaningSideOffset;
  }

  if (i.bodySpeed != null) {
    out.restless = i.bodySpeed > C.movement.restlessSpeed;
    out.still = i.bodySpeed < C.movement.stillSpeed;
  }

  if (i.handsEnabled && s.hands) {
    out.hands_visible = s.hands.count > 0;
    out.gesturing = s.hands.count > 0 && i.wristSpeed != null ? i.wristSpeed > C.hands.activeSpeed : s.hands.count > 0 ? false : null;
    out.hand_on_face = f ? s.hands.nearFace : null;
  }

  return out;
}
