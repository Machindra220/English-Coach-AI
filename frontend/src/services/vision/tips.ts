import type { ConditionKey } from "./types";
import type { PoseKey } from "@/components/presentation/poses";

export type TipId =
  | "out_of_frame"
  | "low_light"
  | "too_close"
  | "too_far"
  | "off_center"
  | "looking_down"
  | "slumped"
  | "leaning_in"
  | "uneven_shoulders"
  | "head_tilt"
  | "leaning_side"
  | "looking_away"
  | "restless"
  | "hand_on_face";

export interface TipRule {
  id: TipId;
  condition: ConditionKey;
  /** How long the condition must last before the tip is shown (ms). */
  sustainMs: number;
  message: string;
  /** Illustration of what to do instead. */
  pose: PoseKey;
  /** Illustration of the habit to avoid, for the comparison view. */
  avoidPose?: PoseKey;
}

/** Ordered by priority: the first matching rule wins when several apply. */
export const TIP_RULES: TipRule[] = [
  { id: "out_of_frame", condition: "out_of_frame", sustainMs: 0, message: "You've moved out of the camera view. Come back to the centre when you're ready.", pose: "frame_good", avoidPose: "frame_off_center" },
  { id: "low_light", condition: "low_light", sustainMs: 4000, message: "The picture is quite dark. Face a window or lamp so the camera can see you clearly.", pose: "frame_good" },
  { id: "too_close", condition: "too_close", sustainMs: 3000, message: "You're very close to the camera. Sit back a little so your shoulders are in view.", pose: "frame_good", avoidPose: "frame_too_close" },
  { id: "too_far", condition: "too_far", sustainMs: 3000, message: "You look far from the camera. Move a little closer so your face and shoulders fill the frame.", pose: "frame_good", avoidPose: "frame_too_far" },
  { id: "off_center", condition: "off_center", sustainMs: 4000, message: "Try to stay near the middle of the frame, with your head in the upper third.", pose: "frame_good", avoidPose: "frame_off_center" },
  { id: "looking_down", condition: "looking_down", sustainMs: 2500, message: "Your head is tilted downward. Lift your chin a little, as if talking to someone across the table.", pose: "head_neutral", avoidPose: "head_down" },
  { id: "slumped", condition: "slumped", sustainMs: 3500, message: "Try sitting a bit taller: lengthen your back and let your shoulders drop and relax.", pose: "seated_upright", avoidPose: "seated_slumped" },
  { id: "leaning_in", condition: "leaning_in", sustainMs: 3500, message: "You're leaning towards the screen. Settle back into a comfortable, balanced position.", pose: "seated_upright", avoidPose: "seated_leaning_in" },
  { id: "uneven_shoulders", condition: "uneven_shoulders", sustainMs: 3000, message: "One shoulder is higher than the other. Try to keep your shoulders level and relaxed.", pose: "shoulders_level", avoidPose: "shoulders_uneven" },
  { id: "head_tilt", condition: "head_tilt", sustainMs: 3000, message: "Your head is tilted to one side. Try to keep it upright and centred.", pose: "head_neutral", avoidPose: "head_tilted" },
  { id: "leaning_side", condition: "leaning_side", sustainMs: 3500, message: "You're leaning to one side. Find a balanced position with your weight centred.", pose: "seated_upright", avoidPose: "leaning_side" },
  { id: "looking_away", condition: "looking_away", sustainMs: 3500, message: "Your head is turned away from the camera. Turn back towards it when making your main points.", pose: "head_neutral", avoidPose: "head_turned" },
  { id: "restless", condition: "restless", sustainMs: 5000, message: "There's quite a lot of body movement. Try to settle into a steady position between points.", pose: "seated_upright", avoidPose: "restless" },
  { id: "hand_on_face", condition: "hand_on_face", sustainMs: 1000, message: "Your hand is near your face. Rest your hands in front of you so they're free for gestures.", pose: "hands_visible", avoidPose: "hand_on_face" },
];

export const POSITIVE_MESSAGES: { requires: ConditionKey; message: string }[] = [
  { requires: "facing_camera", message: "Nice, you're facing the camera steadily. Keep it up." },
  { requires: "shoulders_level", message: "Your posture looks balanced. Well done." },
  { requires: "hands_visible", message: "Good, your hands are visible and free for gestures." },
];

export const TIP_BY_ID: Record<TipId, TipRule> = Object.fromEntries(TIP_RULES.map((r) => [r.id, r])) as Record<TipId, TipRule>;
