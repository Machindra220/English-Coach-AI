/**
 * Every threshold the Presentation Coach uses, in one place, so they can be
 * tuned after real webcam tests. Angles are degrees, ratios are unitless.
 */
export const VISION_CONFIG = {
  assetsBase: "/mediapipe",
  models: {
    pose: "models/pose_landmarker_lite.task",
    face: "models/face_landmarker.task",
    hands: "models/hand_landmarker.task",
  },
  /** Run face every Nth frame and hands every Mth frame (pose runs every frame). */
  faceEvery: 2,
  handsEvery: 3,
  /** If average frame processing time exceeds this (ms), hands run less often, then pause. */
  slowFrameMs: 45,
  verySlowFrameMs: 80,
  /**
   * A model's latest result is reused until it runs again (face every 2nd frame,
   * hands every 3rd). Results older than this are treated as "not seen", which
   * matters on slow computers where frames arrive far apart.
   */
  staleMs: 1200,
  minVisibility: 0.6,

  calibrationMs: 5000,

  framing: {
    centreTolerance: 0.2, // face centre may be 20% of the frame away from the middle
    tooCloseFaceWidth: 0.42, // fraction of frame width
    tooFarFaceWidth: 0.09,
    outOfFrameAfterMs: 1500,
  },
  /** Whole-frame average brightness (0-255). Deliberately not measured on the face, so skin tone never matters. */
  lowLightLuma: 40,

  head: {
    lookingDownDeg: 14, // relative to calibrated neutral
    tiltDeg: 12,
    awayDeg: 25,
    facingDeg: 15,
  },
  posture: {
    unevenShouldersDeg: 7,
    leaningInFaceGrowth: 1.25, // face 25% wider than at calibration
    slumpedNeckRatio: 0.8, // neck ratio below 80% of calibration
    leaningSideOffset: 0.22, // in shoulder widths, beyond calibration
  },
  movement: {
    windowMs: 1500,
    restlessSpeed: 0.35, // shoulder widths per second
    stillSpeed: 0.03,
  },
  hands: {
    activeSpeed: 0.6, // wrist speed in shoulder (or face) widths per second
    nearFaceMargin: 0.1,
    onFaceAfterMs: 1000,
    limitedBelowPct: 10,
    aLotAbovePct: 55,
  },
  feedback: {
    perTipCooldownMs: 45_000,
    minGapMs: 12_000,
    showForMs: 6_000,
    positiveAfterMs: 60_000,
    positiveCooldownMs: 90_000,
    /** Short gaps in a condition (e.g. one missed frame) don't reset its timer. */
    graceMs: 400,
  },
  summary: {
    minAvailableSec: 5,
    minAvailableShare: 0.1,
    insufficientBelowSec: 20,
    limitedBelowSec: 60,
  },
} as const;

export type VisionConfig = typeof VISION_CONFIG;
