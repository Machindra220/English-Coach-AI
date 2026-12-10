import { Check, X } from "lucide-react";
import { Card } from "@/components/ui/card";
import type { CoachGender } from "@/types/api";
import { CoachFigure } from "./CoachFigure";
import type { PoseKey } from "./poses";

interface GuideItem {
  id: string;
  title: string;
  text: string;
  /** One line on why it matters to listeners. */
  why: string;
  good: PoseKey;
  goodLabel: string;
  avoid?: PoseKey;
  avoidLabel?: string;
  animateTo?: PoseKey;
}

export const GUIDE_ITEMS: GuideItem[] = [
  {
    id: "seated",
    title: "Seated posture",
    text: "Sit back in the chair, back tall, shoulders relaxed and level, hands resting on the desk.",
    why: "An upright, relaxed posture makes your voice steadier and reads as prepared and engaged.",
    good: "seated_upright",
    goodLabel: "Upright and relaxed",
    avoid: "seated_slumped",
    avoidLabel: "Slumped, head down",
  },
  {
    id: "head",
    title: "Head position",
    text: "Keep your head level and face the camera, especially at the start and end of each point. Put notes near the top of the screen.",
    why: "On a call, the camera is the listener's eyes. Facing it when you make a point feels like speaking to them.",
    good: "head_neutral",
    goodLabel: "Neutral, facing camera",
    avoid: "head_down",
    avoidLabel: "Looking down",
  },
  {
    id: "gestures",
    title: "Natural hand gestures",
    text: "Keep hands visible and use open, calm gestures at chest height to support key points, then let them rest.",
    why: "Visible gestures help listeners follow structure (first, second, big, small) and make you look at ease.",
    good: "seated_gesture",
    goodLabel: "Open gesture",
    animateTo: "hands_visible",
    avoid: "hands_hidden",
    avoidLabel: "Hands out of view",
  },
  {
    id: "open_palms",
    title: "Open palms",
    text: "When you explain or invite a question, show your palms briefly, then return your hands to rest.",
    why: "Open hands read as open and honest; hands kept low and hidden can look guarded.",
    good: "seated_open_palms",
    goodLabel: "Open palms",
    avoid: "seated_steepled",
    avoidLabel: "Hands locked together",
  },
  {
    id: "interview",
    title: "Interview body language",
    text: "Sit upright with hands loosely together on the desk. Lean in only slightly when listening, then return to a balanced position.",
    why: "A calm, balanced position lets the interviewer focus on your answers instead of your movement.",
    good: "seated_interview",
    goodLabel: "Professional seated",
    avoid: "seated_leaning_in",
    avoidLabel: "Leaning into the screen",
  },
  {
    id: "leaning_back",
    title: "Not too far back",
    text: "Sit back in the chair, but keep your shoulders above your hips. Leaning far back moves your face away and down.",
    why: "Leaning far back can look disengaged, and the camera sees more ceiling than you.",
    good: "seated_upright",
    goodLabel: "Balanced",
    avoid: "seated_leaning_back",
    avoidLabel: "Leaning far back",
  },
  {
    id: "listening",
    title: "Listening and questions",
    text: "While the other person talks, face the camera and nod now and then. Pause for a second before you answer.",
    why: "Small nods show you're following. A short pause before answering looks thoughtful, not unsure.",
    good: "head_neutral",
    goodLabel: "Listening, nodding",
    animateTo: "head_nod",
    avoid: "head_turned",
    avoidLabel: "Looking away",
  },
  {
    id: "standing",
    title: "Standing presentation",
    text: "Stand with feet hip-width apart, weight even, and use natural explaining gestures. Avoid shifting or slouching between points.",
    why: "A stable base keeps attention on your message; constant shifting looks nervous.",
    good: "standing_gesture",
    goodLabel: "Upright, explaining",
    animateTo: "standing_gesture_b",
    avoid: "standing_slouched",
    avoidLabel: "Slouched",
  },
  {
    id: "weight",
    title: "Weight on both feet",
    text: "Plant both feet hip-width apart. If you need to move, take a step with purpose, then settle again.",
    why: "Hanging on one hip makes you look tired or casual, and leads to swaying.",
    good: "standing_upright",
    goodLabel: "Balanced stance",
    avoid: "standing_weight_shift",
    avoidLabel: "Weight on one leg",
  },
  {
    id: "counting",
    title: "Signal your structure",
    text: "Use your fingers to show \"first, second, third\" or point to the slide you're talking about.",
    why: "Gestures that match your structure help listeners remember your points.",
    good: "standing_counting",
    goodLabel: "Counting points",
    animateTo: "standing_open_palms",
    avoid: "standing_arms_crossed",
    avoidLabel: "Arms crossed",
  },
  {
    id: "slide",
    title: "Pointing to a slide",
    text: "Point to the slide briefly, then turn back to your audience (or the camera) before you speak.",
    why: "Talking to the slide breaks contact with your listeners and makes you harder to hear.",
    good: "standing_pointing",
    goodLabel: "Point, then face audience",
    avoid: "standing_hands_pockets",
    avoidLabel: "Hands in pockets",
  },
  {
    id: "shoulders",
    title: "Shoulders and balance",
    text: "Keep both shoulders level and your head centred above them. Plant both feet to avoid leaning to one side.",
    why: "A level, centred posture looks composed and keeps you well framed on camera.",
    good: "shoulders_level",
    goodLabel: "Level and centred",
    avoid: "shoulders_uneven",
    avoidLabel: "One shoulder raised",
  },
  {
    id: "framing",
    title: "Camera framing",
    text: "Head in the upper third, shoulders visible, a little space above your head, roughly an arm's length from the screen.",
    why: "Good framing shows your expressions and gestures, like sitting across a table from someone.",
    good: "frame_good",
    goodLabel: "Well framed",
    avoid: "frame_too_close",
    avoidLabel: "Too close",
  },
  {
    id: "calm_hands",
    title: "Calm hands",
    text: "Touching your face or hair, or playing with a pen, distracts listeners. Rest your hands in front of you between gestures.",
    why: "Repeated small movements pull attention away from what you're saying.",
    good: "hands_visible",
    goodLabel: "Hands resting, visible",
    avoid: "seated_fidgeting",
    avoidLabel: "Playing with a pen",
  },
];

export const GUIDE_BY_ID = Object.fromEntries(GUIDE_ITEMS.map((g) => [g.id, g])) as Record<string, GuideItem>;

/** Which guide card explains each live tip. */
export const TIP_GUIDE: Record<string, string> = {
  out_of_frame: "framing",
  low_light: "framing",
  too_close: "framing",
  too_far: "framing",
  off_center: "framing",
  looking_down: "head",
  slumped: "seated",
  leaning_in: "interview",
  uneven_shoulders: "shoulders",
  head_tilt: "head",
  leaning_side: "shoulders",
  looking_away: "head",
  restless: "calm_hands",
  hand_on_face: "calm_hands",
};

export interface GuideSection {
  title: string;
  points: string[];
}

export const GUIDE_SECTIONS: GuideSection[] = [
  {
    title: "Set up your camera",
    points: [
      "Camera at eye level: raise the laptop on books or a stand.",
      "Light in front of you (a window or lamp behind the screen), not behind you.",
      "Sit about an arm's length away, with your head and shoulders in view.",
      "A plain, tidy background. Close other apps that might use the camera.",
    ],
  },
  {
    title: "Opening and closing",
    points: [
      "Before your first word: sit or stand tall, breathe out, look at the camera.",
      "Smile briefly and say your first sentence slowly.",
      "Finish your last point looking at the camera, then pause before \"Thank you\".",
      "Keep still for a second at the end instead of reaching for the mouse.",
    ],
  },
  {
    title: "Listening and answering questions",
    points: [
      "Face the camera while you listen and nod now and then.",
      "Pause for a second before answering; it looks thoughtful.",
      "Keep your hands still while listening, then use them when you answer.",
      "If you need to think, look up or to the side briefly, not down at the desk.",
    ],
  },
  {
    title: "Video-call habits",
    points: [
      "Put notes or the speaker's video near the top of the screen, close to the camera.",
      "Don't check other windows while someone is talking: eyes moving sideways are visible.",
      "Mute when not speaking in big meetings, but keep your camera on and stay still.",
      "Check your framing in the preview before you join.",
    ],
  },
];

/** Short checklist shown before starting a practice. */
export const BEFORE_YOU_START = [
  "Camera at eye level, about an arm's length away",
  "Light in front of you, not behind",
  "Head and shoulders in view, hands visible if you can",
  "Notes near the top of the screen",
];

/** Illustrated library of good vs. needs-work body language. Works without the camera. */
export function BodyLanguageGuide({ coach }: { coach: CoachGender }) {
  return (
    <div className="space-y-6">
      <div className="grid gap-4 md:grid-cols-2">
        {GUIDE_ITEMS.map((item) => (
          <Card key={item.id} id={`guide-${item.id}`} className="p-4">
            <h3 className="text-sm font-semibold">{item.title}</h3>
            <p className="mt-1 text-sm text-muted-foreground">{item.text}</p>
            <p className="mt-1.5 text-xs text-muted-foreground">
              <span className="font-medium text-foreground">Why it matters: </span>
              {item.why}
            </p>
            <div className={item.avoid ? "mt-3 grid grid-cols-2 gap-3" : "mt-3"}>
              <Figure pose={item.good} animateTo={item.animateTo} coach={coach} label={item.goodLabel} good />
              {item.avoid && <Figure pose={item.avoid} coach={coach} label={item.avoidLabel ?? "Avoid"} good={false} />}
            </div>
          </Card>
        ))}
      </div>
      <section>
        <h2 className="mb-3 text-base font-semibold">More tips</h2>
        <div className="grid gap-4 md:grid-cols-2">
          {GUIDE_SECTIONS.map((sec) => (
            <Card key={sec.title} className="p-4">
              <h3 className="text-sm font-semibold">{sec.title}</h3>
              <ul className="mt-2 space-y-1.5 text-sm text-muted-foreground">
                {sec.points.map((pt) => (
                  <li key={pt} className="flex gap-2">
                    <span className="text-primary">•</span>
                    {pt}
                  </li>
                ))}
              </ul>
            </Card>
          ))}
        </div>
      </section>
    </div>
  );
}

function Figure({ pose, coach, label, good, animateTo }: { pose: PoseKey; coach: CoachGender; label: string; good: boolean; animateTo?: PoseKey }) {
  return (
    <figure className="flex flex-col items-center rounded-lg bg-muted/60 p-2">
      <CoachFigure pose={pose} animateTo={animateTo} coach={coach} title={`${good ? "Recommended" : "Avoid"}: ${label}`} className="h-36 w-auto" />
      <figcaption className={good ? "mt-1 flex items-center gap-1 text-xs font-medium text-success" : "mt-1 flex items-center gap-1 text-xs font-medium text-danger"}>
        {good ? <Check className="size-3.5" /> : <X className="size-3.5" />}
        {label}
      </figcaption>
    </figure>
  );
}
