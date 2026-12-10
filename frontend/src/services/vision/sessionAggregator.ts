import type { ConditionKey, Conditions, Stance } from "./types";

const KEYS: ConditionKey[] = [
  "out_of_frame", "off_center", "too_close", "too_far", "low_light", "looking_down", "head_tilt", "looking_away",
  "facing_camera", "uneven_shoulders", "shoulders_level", "leaning_in", "slumped", "leaning_side", "restless",
  "still", "hands_visible", "gesturing", "hand_on_face",
];

/** Gaps longer than this (tab hidden, slow frame) are not counted as observed time. */
const MAX_FRAME_GAP_MS = 250;

export interface AggregateCounts {
  /** Seconds of analysed video. */
  analysedSec: number;
  /** Seconds where the face was visible. */
  faceSec: number;
  /** Seconds each condition could be measured (not null). */
  available: Record<ConditionKey, number>;
  /** Seconds each condition was true. */
  active: Record<ConditionKey, number>;
  /** Times the condition started (false/unknown -> true). */
  onsets: Record<ConditionKey, number>;
  stanceSec: Record<Stance, number>;
  /** Seconds the hand model was running. */
  handsRunningSec: number;
}

const zero = () => Object.fromEntries(KEYS.map((k) => [k, 0])) as Record<ConditionKey, number>;

/** Time-weighted totals of every observed condition for the whole session. */
export class SessionAggregator {
  private lastT: number | null = null;
  private prev: Partial<Conditions> = {};
  readonly counts: AggregateCounts = {
    analysedSec: 0,
    faceSec: 0,
    available: zero(),
    active: zero(),
    onsets: zero(),
    stanceSec: { sitting: 0, standing: 0, unknown: 0 },
    handsRunningSec: 0,
  };

  add(t: number, c: Conditions, opts: { faceVisible: boolean; stance: Stance; handsRunning: boolean }) {
    const gap = this.lastT == null ? 0 : t - this.lastT;
    this.lastT = t;
    for (const k of KEYS) {
      if (c[k] === true && this.prev[k] !== true) this.counts.onsets[k] += 1;
      this.prev[k] = c[k];
    }
    if (gap <= 0 || gap > MAX_FRAME_GAP_MS) return;
    const dt = gap / 1000;
    this.counts.analysedSec += dt;
    if (opts.faceVisible) this.counts.faceSec += dt;
    if (opts.handsRunning) this.counts.handsRunningSec += dt;
    this.counts.stanceSec[opts.stance] += dt;
    for (const k of KEYS) {
      if (c[k] === null) continue;
      this.counts.available[k] += dt;
      if (c[k]) this.counts.active[k] += dt;
    }
  }

  /** Call after a pause so the paused time isn't counted. */
  breakTimeline() {
    this.lastT = null;
    this.prev = {};
  }
}
