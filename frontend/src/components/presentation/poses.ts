/**
 * Pose library for the illustrated coach. Every pose is a set of joint positions
 * in a 200 x 260 front view (as the camera sees you). The male and female coach
 * draw the same joints, so both always demonstrate exactly the same posture.
 */
export type XY = readonly [number, number];

export interface FigurePose {
  head: XY;
  /** Head tilt towards a shoulder, degrees. */
  roll?: number;
  /** Where the face points. */
  gaze?: "camera" | "down" | "turned";
  shoulders: readonly [XY, XY];
  elbows: readonly [XY, XY];
  wrists: readonly [XY, XY];
  hips: readonly [XY, XY];
  knees?: readonly [XY, XY];
  ankles?: readonly [XY, XY];
  /** Draw a desk in front (seated at a laptop). */
  desk?: boolean;
  /** Small motion marks around the figure. */
  motion?: boolean;
  /** Draw the upper body larger (closer to the camera). */
  scale?: number;
  /** Hand shapes [left, right] as drawn (default relaxed). */
  hands?: readonly [HandShape, HandShape];
  /** Something to show next to the coach. */
  prop?: "slide";
  /** Seated poses: draw the chair back (default true). */
  chair?: boolean;
}

/** relaxed: closed hand · open: palm facing out · point: index finger · count: two fingers up · pen: holding a pen · hidden: in a pocket */
export type HandShape = "relaxed" | "open" | "point" | "count" | "pen" | "hidden";

const seatedBase = {
  hips: [[84, 190], [116, 190]],
  desk: true,
} as const;

const standingLegs = {
  hips: [[84, 150], [116, 150]],
  knees: [[86, 200], [114, 200]],
  ankles: [[87, 246], [113, 246]],
} as const;

export const POSES = {
  seated_upright: {
    ...seatedBase,
    head: [100, 46],
    shoulders: [[72, 92], [128, 92]],
    elbows: [[64, 136], [136, 136]],
    wrists: [[90, 166], [110, 166]],
  },
  seated_interview: {
    ...seatedBase,
    head: [100, 46],
    shoulders: [[72, 92], [128, 92]],
    elbows: [[66, 138], [134, 138]],
    wrists: [[94, 164], [106, 164]],
  },
  seated_gesture: {
    ...seatedBase,
    head: [100, 46],
    shoulders: [[72, 92], [128, 92]],
    elbows: [[62, 136], [138, 136]],
    wrists: [[80, 132], [124, 124]],
  },
  seated_slumped: {
    ...seatedBase,
    head: [100, 66],
    gaze: "down",
    shoulders: [[76, 100], [124, 100]],
    elbows: [[68, 142], [132, 142]],
    wrists: [[90, 168], [110, 168]],
  },
  seated_leaning_in: {
    ...seatedBase,
    head: [100, 52],
    shoulders: [[68, 98], [132, 98]],
    elbows: [[62, 142], [138, 142]],
    wrists: [[88, 166], [112, 166]],
    scale: 1.22,
  },
  head_neutral: {
    ...seatedBase,
    head: [100, 46],
    shoulders: [[72, 92], [128, 92]],
    elbows: [[64, 136], [136, 136]],
    wrists: [[90, 166], [110, 166]],
  },
  head_down: {
    ...seatedBase,
    head: [100, 56],
    gaze: "down",
    shoulders: [[72, 92], [128, 92]],
    elbows: [[64, 136], [136, 136]],
    wrists: [[90, 166], [110, 166]],
  },
  head_tilted: {
    ...seatedBase,
    head: [94, 48],
    roll: -16,
    shoulders: [[72, 92], [128, 92]],
    elbows: [[64, 136], [136, 136]],
    wrists: [[90, 166], [110, 166]],
  },
  head_turned: {
    ...seatedBase,
    head: [100, 46],
    gaze: "turned",
    shoulders: [[72, 92], [128, 92]],
    elbows: [[64, 136], [136, 136]],
    wrists: [[90, 166], [110, 166]],
  },
  shoulders_level: {
    ...seatedBase,
    head: [100, 46],
    shoulders: [[72, 92], [128, 92]],
    elbows: [[64, 136], [136, 136]],
    wrists: [[90, 166], [110, 166]],
  },
  shoulders_uneven: {
    ...seatedBase,
    head: [98, 46],
    roll: -5,
    shoulders: [[72, 86], [128, 102]],
    elbows: [[62, 130], [138, 144]],
    wrists: [[88, 164], [112, 168]],
  },
  leaning_side: {
    ...seatedBase,
    head: [80, 52],
    roll: -10,
    shoulders: [[56, 94], [112, 104]],
    elbows: [[52, 140], [124, 146]],
    wrists: [[84, 166], [108, 168]],
  },
  restless: {
    ...seatedBase,
    head: [100, 46],
    shoulders: [[72, 92], [128, 92]],
    elbows: [[64, 136], [136, 136]],
    wrists: [[90, 166], [110, 166]],
    motion: true,
  },
  hands_visible: {
    ...seatedBase,
    head: [100, 46],
    shoulders: [[72, 92], [128, 92]],
    elbows: [[62, 136], [138, 136]],
    wrists: [[82, 140], [118, 140]],
  },
  hands_hidden: {
    ...seatedBase,
    head: [100, 46],
    shoulders: [[72, 92], [128, 92]],
    elbows: [[68, 150], [132, 150]],
    wrists: [[84, 196], [116, 196]],
  },
  hand_on_face: {
    ...seatedBase,
    head: [100, 46],
    shoulders: [[72, 92], [128, 92]],
    elbows: [[64, 136], [134, 132]],
    wrists: [[90, 166], [112, 74]],
  },
  standing_upright: {
    ...standingLegs,
    head: [100, 36],
    shoulders: [[72, 78], [128, 78]],
    elbows: [[66, 116], [134, 116]],
    wrists: [[70, 150], [130, 150]],
  },
  standing_gesture: {
    ...standingLegs,
    head: [100, 36],
    shoulders: [[72, 78], [128, 78]],
    elbows: [[64, 116], [136, 116]],
    wrists: [[80, 108], [126, 100]],
  },
  standing_gesture_b: {
    ...standingLegs,
    head: [100, 36],
    shoulders: [[72, 78], [128, 78]],
    elbows: [[64, 116], [136, 116]],
    wrists: [[76, 112], [132, 108]],
  },
  standing_slouched: {
    ...standingLegs,
    head: [102, 50],
    gaze: "down",
    roll: 4,
    shoulders: [[76, 86], [126, 90]],
    elbows: [[70, 124], [132, 126]],
    wrists: [[76, 156], [128, 158]],
    hips: [[86, 152], [118, 152]],
  },
  standing_arms_crossed: {
    ...standingLegs,
    head: [100, 36],
    shoulders: [[72, 78], [128, 78]],
    elbows: [[66, 116], [134, 116]],
    wrists: [[118, 112], [82, 108]],
  },
  // ---- Phase 3 poses -------------------------------------------------
  seated_open_palms: {
    ...seatedBase,
    head: [100, 46],
    shoulders: [[72, 92], [128, 92]],
    elbows: [[60, 134], [140, 134]],
    wrists: [[74, 118], [126, 118]],
    hands: ["open", "open"],
  },
  seated_steepled: {
    ...seatedBase,
    head: [100, 46],
    shoulders: [[72, 92], [128, 92]],
    elbows: [[66, 146], [134, 146]],
    wrists: [[95, 140], [105, 140]],
    hands: ["point", "point"],
  },
  seated_leaning_back: {
    ...seatedBase,
    head: [100, 58],
    roll: 0,
    shoulders: [[76, 102], [124, 102]],
    elbows: [[66, 146], [134, 146]],
    wrists: [[78, 170], [122, 170]],
    scale: 0.86,
  },
  seated_fidgeting: {
    ...seatedBase,
    head: [100, 50],
    gaze: "down",
    shoulders: [[72, 92], [128, 92]],
    elbows: [[66, 138], [134, 138]],
    wrists: [[94, 156], [110, 160]],
    hands: ["pen", "relaxed"],
    motion: true,
  },
  head_nod: {
    ...seatedBase,
    head: [100, 50],
    gaze: "down",
    shoulders: [[72, 92], [128, 92]],
    elbows: [[64, 136], [136, 136]],
    wrists: [[90, 166], [110, 166]],
  },
  standing_open_palms: {
    ...standingLegs,
    head: [100, 36],
    shoulders: [[72, 78], [128, 78]],
    elbows: [[60, 114], [140, 114]],
    wrists: [[66, 98], [134, 98]],
    hands: ["open", "open"],
  },
  standing_counting: {
    ...standingLegs,
    head: [100, 36],
    shoulders: [[72, 78], [128, 78]],
    elbows: [[66, 116], [138, 112]],
    wrists: [[84, 112], [132, 90]],
    hands: ["relaxed", "count"],
  },
  standing_pointing: {
    ...standingLegs,
    head: [96, 36],
    gaze: "camera",
    shoulders: [[72, 78], [128, 78]],
    elbows: [[66, 116], [148, 92]],
    wrists: [[72, 148], [170, 84]],
    hands: ["relaxed", "point"],
    prop: "slide",
  },
  standing_hands_pockets: {
    ...standingLegs,
    head: [100, 36],
    shoulders: [[72, 78], [128, 78]],
    elbows: [[70, 116], [130, 116]],
    wrists: [[84, 148], [116, 148]],
    hands: ["hidden", "hidden"],
  },
  standing_weight_shift: {
    head: [94, 38],
    roll: -6,
    shoulders: [[68, 82], [124, 78]],
    elbows: [[62, 120], [132, 116]],
    wrists: [[68, 154], [128, 150]],
    hips: [[82, 154], [114, 148]],
    knees: [[78, 202], [118, 198]],
    ankles: [[80, 246], [124, 244]],
  },
} as const satisfies Record<string, FigurePose>;

export type FigurePoseKey = keyof typeof POSES;

/** Framing diagrams draw the seated coach inside a camera frame. */
export const FRAMES = {
  frame_good: { pose: "seated_upright", scale: 1, dx: 0, dy: 0 },
  frame_too_close: { pose: "seated_upright", scale: 2.1, dx: 0, dy: 30 },
  frame_too_far: { pose: "seated_upright", scale: 0.5, dx: 0, dy: 20 },
  frame_off_center: { pose: "seated_upright", scale: 0.9, dx: 62, dy: 10 },
} as const satisfies Record<string, { pose: FigurePoseKey; scale: number; dx: number; dy: number }>;

export type FramePoseKey = keyof typeof FRAMES;
export type PoseKey = FigurePoseKey | FramePoseKey;

export const isFramePose = (k: PoseKey): k is FramePoseKey => k in FRAMES;

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const lerpXY = (a: XY, b: XY, t: number): XY => [lerp(a[0], b[0], t), lerp(a[1], b[1], t)];
const lerpPair = (a: readonly [XY, XY], b: readonly [XY, XY], t: number) => [lerpXY(a[0], b[0], t), lerpXY(a[1], b[1], t)] as const;

/** Blend two poses (used for the gentle gesture animation). */
export function blendPoses(a: FigurePose, b: FigurePose, t: number): FigurePose {
  return {
    ...a,
    head: lerpXY(a.head, b.head, t),
    roll: lerp(a.roll ?? 0, b.roll ?? 0, t),
    shoulders: lerpPair(a.shoulders, b.shoulders, t),
    elbows: lerpPair(a.elbows, b.elbows, t),
    wrists: lerpPair(a.wrists, b.wrists, t),
    hips: lerpPair(a.hips, b.hips, t),
    knees: a.knees && b.knees ? lerpPair(a.knees, b.knees, t) : a.knees,
    ankles: a.ankles && b.ankles ? lerpPair(a.ankles, b.ankles, t) : a.ankles,
    scale: lerp(a.scale ?? 1, b.scale ?? 1, t),
    gaze: t < 0.5 ? a.gaze : b.gaze,
  };
}
