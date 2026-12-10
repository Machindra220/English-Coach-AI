/** Normalised image coordinates (0..1) in the camera's own (not mirrored) frame. */
export interface Point {
  x: number;
  y: number;
  z?: number;
  visibility?: number;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** What the models saw in one analysed frame. `undefined` = model not run on this frame. */
export interface FrameObservation {
  /** performance.now() in ms. */
  t: number;
  /** Frame size in pixels, used to turn normalised coordinates into true angles. */
  width: number;
  height: number;
  face?: Point[] | null;
  pose?: Point[] | null;
  hands?: Point[][] | null;
  /** Mean luma 0..255 of a tiny downscaled frame, measured about once a second. */
  brightness?: number;
}

export interface HeadPose {
  /** Degrees. Positive = looking down. Raw (calibration not applied). */
  pitch: number;
  /** Degrees. Sign is not used; only the size matters. */
  yaw: number;
  /** Degrees. Head tilted towards a shoulder. */
  roll: number;
}

export interface ShoulderInfo {
  /** Degrees away from horizontal. */
  tilt: number;
  /** Shoulder width in pixels. */
  width: number;
  centre: Point;
  /** Vertical nose-to-shoulder-line distance divided by shoulder width. Drops when slumping. */
  neckRatio: number | null;
  /** Horizontal nose offset from shoulder centre, in shoulder widths. */
  sideOffset: number | null;
}

export type Stance = "sitting" | "standing" | "unknown";

export interface BodySignals {
  t: number;
  face: { box: Box; head: HeadPose } | null;
  shoulders: ShoulderInfo | null;
  stance: Stance;
  hands: { count: number; wrists: Point[]; nearFace: boolean } | null;
  brightness: number | null;
}

export interface Baseline {
  pitch: number;
  faceWidth: number;
  neckRatio: number | null;
  sideOffset: number | null;
}

/** Observable conditions. `null` means "can't tell right now" (landmarks not visible). */
export type ConditionKey =
  | "out_of_frame"
  | "off_center"
  | "too_close"
  | "too_far"
  | "low_light"
  | "looking_down"
  | "head_tilt"
  | "looking_away"
  | "facing_camera"
  | "uneven_shoulders"
  | "shoulders_level"
  | "leaning_in"
  | "slumped"
  | "leaning_side"
  | "restless"
  | "still"
  | "hands_visible"
  | "gesturing"
  | "hand_on_face";

export type Conditions = Record<ConditionKey, boolean | null>;
