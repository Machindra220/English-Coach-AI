import { VISION_CONFIG } from "./config";
import type { AggregateCounts } from "./sessionAggregator";
import type { ConditionKey } from "./types";
import type { PresentationImprovement, PresentationMetrics, PresentationDataQuality } from "@/types/api";

const S = VISION_CONFIG.summary;
const round = (n: number) => Math.round(n * 10) / 10;

export interface SummaryResult {
  metrics: PresentationMetrics;
  data_quality: PresentationDataQuality;
  highlights: string[];
  improvements: PresentationImprovement[];
  exercises: string[];
}

/** Percentage of measured time a condition was true, or null if it was measured too briefly. */
export function pctOf(c: AggregateCounts, k: ConditionKey): number | null {
  const avail = c.available[k];
  if (avail < Math.max(S.minAvailableSec, S.minAvailableShare * c.analysedSec)) return null;
  return round((c.active[k] / avail) * 100);
}

export function buildMetrics(c: AggregateCounts): PresentationMetrics {
  const H = VISION_CONFIG.hands;
  const p = (k: ConditionKey) => pctOf(c, k);
  const offCenter = p("off_center");

  const lookingDown = p("looking_down");
  const uneven = p("uneven_shoulders");
  const restless = p("restless");
  const handsVisible = c.handsRunningSec >= S.minAvailableSec ? p("hands_visible") : null;
  const gesturing = handsVisible != null ? p("gesturing") : null;

  const knownStance = c.stanceSec.sitting + c.stanceSec.standing;
  const stance =
    c.analysedSec > 0 && knownStance / c.analysedSec >= 0.3
      ? c.stanceSec.standing > c.stanceSec.sitting
        ? "standing"
        : "sitting"
      : "unknown";

  const still = p("still");
  return {
    framing: {
      face_visible_pct: c.analysedSec > 0 ? round((c.faceSec / c.analysedSec) * 100) : null,
      centered_pct: offCenter == null ? null : round(100 - offCenter),
      too_close_pct: p("too_close"),
      too_far_pct: p("too_far"),
      out_of_frame_events: c.onsets.out_of_frame,
      low_light_pct: p("low_light"),
    },
    head: {
      available: lookingDown != null,
      facing_camera_pct: p("facing_camera"),
      looking_down_pct: lookingDown,
      head_tilt_pct: p("head_tilt"),
      looking_away_pct: p("looking_away"),
    },
    posture: {
      available: uneven != null,
      shoulders_level_pct: p("shoulders_level"),
      uneven_shoulders_pct: uneven,
      leaning_in_pct: p("leaning_in"),
      slumped_pct: p("slumped"),
      leaning_side_pct: p("leaning_side"),
      stance,
    },
    movement: {
      available: restless != null,
      level: restless == null ? null : restless > 20 ? "restless" : still != null && still > 70 ? "still" : "natural",
      restless_pct: restless,
      still_pct: still,
    },
    hands: {
      available: handsVisible != null,
      visible_pct: handsVisible,
      gesture_level:
        gesturing == null ? null : gesturing < H.limitedBelowPct ? "limited" : gesturing > H.aLotAbovePct ? "a_lot" : "natural",
      active_gesture_pct: gesturing,
      hand_on_face_events: c.onsets.hand_on_face,
    },
  };
}

export function dataQuality(c: AggregateCounts, m: PresentationMetrics): PresentationDataQuality {
  if (c.analysedSec < S.insufficientBelowSec || (m.framing.face_visible_pct ?? 0) < 30) return "insufficient";
  if (c.analysedSec < S.limitedBelowSec || !m.head.available || !m.posture.available) return "limited";
  return "good";
}

const pct = (n: number) => `${Math.round(n)}%`;

export function buildHighlights(m: PresentationMetrics): string[] {
  const out: string[] = [];
  const add = (cond: boolean, text: string) => cond && out.push(text);
  const { framing: f, head: h, posture: p, movement: mv, hands } = m;
  add(h.facing_camera_pct != null && h.facing_camera_pct >= 70, `You faced the camera for ${pct(h.facing_camera_pct ?? 0)} of the time.`);
  add(h.looking_down_pct != null && h.looking_down_pct <= 10, `You kept your head up: it was tilted down only ${pct(h.looking_down_pct ?? 0)} of the time.`);
  add(p.shoulders_level_pct != null && p.shoulders_level_pct >= 85, `Your shoulders stayed level for ${pct(p.shoulders_level_pct ?? 0)} of the time.`);
  add(p.slumped_pct != null && p.slumped_pct <= 10, "You kept an upright posture with very little slumping.");
  add(mv.level === "natural", "Your body movement looked steady and natural.");
  add(hands.gesture_level === "natural", "Your hands were visible and you used a natural amount of gestures.");
  add(f.out_of_frame_events === 0 && (f.face_visible_pct ?? 0) >= 90, "You stayed in the camera view the whole time.");
  add(f.centered_pct != null && f.centered_pct >= 80, "You stayed well centred in the frame.");
  return out.slice(0, 3);
}

interface Candidate extends PresentationImprovement {
  severity: number;
}

export function buildImprovements(m: PresentationMetrics): PresentationImprovement[] {
  const c: Candidate[] = [];
  const over = (v: number | null, limit: number) => (v != null && v > limit ? (v - limit) / (100 - limit) : 0);
  const push = (severity: number, area: PresentationImprovement["area"], observation: string, suggestion: string) => {
    if (severity > 0) c.push({ severity, area, observation, suggestion });
  };
  const { framing: f, head: h, posture: p, movement: mv, hands } = m;

  push(over(h.looking_down_pct, 15), "head", `Your head was tilted downward for ${pct(h.looking_down_pct ?? 0)} of the time.`, "Keep your head in a neutral position and look towards the camera when making your main points. Notes placed near the top of the screen help.");
  push(over(h.looking_away_pct, 20), "head", `Your head was turned away from the camera for ${pct(h.looking_away_pct ?? 0)} of the time.`, "Turn back towards the camera at the start and end of each point, as you would face an interviewer.");
  push(over(h.head_tilt_pct, 20), "head", `Your head was tilted to one side for ${pct(h.head_tilt_pct ?? 0)} of the time.`, "Keep your head upright and centred over your shoulders.");
  push(over(p.slumped_pct, 15), "posture", `Your posture sank (head lower towards your shoulders) for ${pct(p.slumped_pct ?? 0)} of the time.`, "Sit tall with your back supported, and let your shoulders drop and relax.");
  push(over(p.leaning_in_pct, 20), "posture", `You leaned towards the screen for ${pct(p.leaning_in_pct ?? 0)} of the time.`, "Maintain a comfortable, balanced sitting position about an arm's length from the screen.");
  push(over(p.uneven_shoulders_pct, 20), "posture", `One shoulder was noticeably higher than the other for ${pct(p.uneven_shoulders_pct ?? 0)} of the time.`, "Keep both feet flat and your weight even so your shoulders stay level.");
  push(over(p.leaning_side_pct, 20), "posture", `You leaned to one side for ${pct(p.leaning_side_pct ?? 0)} of the time.`, "Centre your weight and keep your head above the middle of your shoulders.");
  push(over(f.too_close_pct, 25), "framing", `You were very close to the camera for ${pct(f.too_close_pct ?? 0)} of the time.`, "Sit back so your head and shoulders fit in the frame with a little space above your head.");
  push(over(f.too_far_pct, 25), "framing", `You were far from the camera for ${pct(f.too_far_pct ?? 0)} of the time.`, "Move closer so your face and shoulders fill most of the frame.");
  push(f.centered_pct != null && f.centered_pct < 60 ? (60 - f.centered_pct) / 60 : 0, "framing", `You were off-centre in the frame for ${pct(100 - (f.centered_pct ?? 100))} of the time.`, "Adjust the screen or your seat so you sit in the middle of the frame.");
  push(f.out_of_frame_events >= 3 ? Math.min(1, f.out_of_frame_events / 10) : 0, "framing", `You moved out of the camera view ${f.out_of_frame_events} times.`, "Choose a position where you can stay in view for the whole answer.");
  push(over(f.low_light_pct, 30), "lighting", `The picture was dark for ${pct(f.low_light_pct ?? 0)} of the time.`, "Face a window or lamp so your face is evenly lit. It also helps on real video calls.");
  push(mv.level === "restless" ? over(mv.restless_pct, 20) : 0, "movement", `There was a lot of body movement for ${pct(mv.restless_pct ?? 0)} of the time.`, "Settle into a steady position and pause briefly between points instead of shifting.");
  push(hands.visible_pct != null && hands.visible_pct < 15 ? (15 - hands.visible_pct) / 15 : 0, "hands", `Your hands were visible only ${pct(hands.visible_pct ?? 0)} of the time.`, "Try keeping your hands naturally visible, resting in front of you, and use them when making important points.");
  push(hands.gesture_level === "a_lot" ? 0.3 : 0, "hands", "Your hands were moving most of the time they were visible (experimental measure).", "Use gestures to support key points, then let your hands rest.");
  push(hands.hand_on_face_events >= 3 ? Math.min(1, hands.hand_on_face_events / 10) : 0, "hands", `Your hand came up to your face ${hands.hand_on_face_events} times.`, "Rest your hands on the desk or your lap between gestures.");

  return c.sort((a, b) => b.severity - a.severity).slice(0, 3).map(({ severity: _s, ...rest }) => rest);
}

const EXERCISES: Record<PresentationImprovement["area"], string> = {
  head: "Stick a small note next to your camera and practise a 60-second answer, returning your gaze to it at the end of every sentence.",
  posture: "Before each practice, sit back in your chair, feet flat, and roll your shoulders up, back and down. Then record a 2-minute answer.",
  framing: "Do a 10-second camera check before calls: head in the upper third, shoulders visible, space above your head.",
  lighting: "Try one session facing a window or lamp and compare how clearly the coach can see you.",
  movement: "Practise pausing for one breath between points with your body still, then continue.",
  hands: "Rest your hands lightly together in front of you and use one open-palm gesture for each main point.",
};

export function buildExercises(improvements: PresentationImprovement[]): string[] {
  const areas = [...new Set(improvements.map((i) => i.area))];
  const out = areas.map((a) => EXERCISES[a]);
  if (out.length === 0) out.push("Try a longer session (5 minutes) or a standing presentation to build on today's good habits.");
  out.push("Speaking: record a 1-minute self-introduction and practise it in Voice Practice for grammar and fluency feedback.");
  return out.slice(0, 4);
}

export function buildSummary(c: AggregateCounts): SummaryResult {
  const metrics = buildMetrics(c);
  const quality = dataQuality(c, metrics);
  const improvements = quality === "insufficient" ? [] : buildImprovements(metrics);
  return {
    metrics,
    data_quality: quality,
    highlights: quality === "insufficient" ? [] : buildHighlights(metrics),
    improvements,
    exercises: buildExercises(improvements),
  };
}

/** Plain-language notes about what could not be measured. */
export function limitations(m: PresentationMetrics, analysedSec: number, quality: PresentationDataQuality): string[] {
  const out: string[] = [];
  if (quality === "insufficient")
    out.push(`Only ${Math.round(analysedSec)} seconds could be analysed or your face was rarely visible, so this assessment is very limited.`);
  if (!m.head.available) out.push("Head direction could not be measured (face not visible enough).");
  if (!m.posture.available) out.push("Posture could not be measured because both shoulders were not clearly visible.");
  if (!m.hands.available) out.push("Hand gestures could not be assessed (hands were not detected or hand tracking was paused).");
  else if (m.hands.gesture_level == null) out.push("Your hands were rarely visible, so the amount of gesturing is not assessed.");
  if (m.posture.stance === "unknown") out.push("Sitting or standing was not detected because your hips and knees were out of view. This is normal at a laptop.");
  out.push("Head direction is not eye contact: the coach can tell where your head points, not where your eyes look.");
  return out;
}
