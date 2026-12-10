import { Lightbulb, Loader2, Mic, MicOff, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import type { LiveTip } from "@/services/vision/feedbackEngine";
import type { CoachGender } from "@/types/api";
import { useState } from "react";
import { GUIDE_BY_ID, TIP_GUIDE } from "./BodyLanguageGuide";
import { CoachFigure } from "./CoachFigure";
import type { PoseKey } from "./poses";

const STANDING_EQUIVALENT: Partial<Record<PoseKey, PoseKey>> = {
  seated_upright: "standing_upright",
  seated_slumped: "standing_slouched",
  seated_gesture: "standing_gesture",
};

export function poseFor(key: PoseKey, mode: "sitting" | "standing"): PoseKey {
  return mode === "standing" ? (STANDING_EQUIVALENT[key] ?? key) : key;
}

export interface CoachVoiceInfo {
  /** connecting | live | ended … from the voice session. */
  status: "idle" | "requesting_mic" | "connecting" | "live" | "ending" | "ended" | "error";
  activity: "listening" | "user_speaking" | "thinking" | "assistant_speaking";
  muted: boolean;
  paused: boolean;
  lastCoachLine: string | null;
  onToggleMute: () => void;
}

const ACTIVITY_LABEL: Record<CoachVoiceInfo["activity"], string> = {
  listening: "Listening",
  user_speaking: "You're speaking",
  thinking: "Thinking…",
  assistant_speaking: "Coach speaking",
};

/** Right-hand panel: the coach demonstrates the posture that fixes the current tip. */
export function CoachPanel({
  coach,
  postureMode,
  tip,
  calibrating,
  voice,
}: {
  coach: CoachGender;
  postureMode: "sitting" | "standing";
  tip: LiveTip | null;
  calibrating: boolean;
  /** Voice modes: the AI coach's conversation state. */
  voice?: CoachVoiceInfo;
}) {
  const rule = tip?.tone === "tip" ? tip.rule : undefined;
  const pose = rule ? poseFor(rule.pose, postureMode) : postureMode === "standing" ? "standing_gesture" : "seated_gesture";
  const animateTo = rule ? undefined : postureMode === "standing" ? "standing_gesture_b" : "seated_upright";
  const caption = rule ? "Try this" : postureMode === "standing" ? "Recommended: upright, open gestures" : "Recommended: upright, hands visible";

  return (
    <Card className="flex h-full flex-col p-4">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold">Your coach</h2>
        <span className="text-xs text-muted-foreground">{caption}</span>
      </div>
      <div className="flex flex-1 items-center justify-center py-2">
        <CoachFigure
          pose={pose}
          animateTo={animateTo}
          coach={coach}
          title={`${coach === "male" ? "Male" : "Female"} coach: ${caption}`}
          className={cn("w-auto", voice ? "h-48 sm:h-56 lg:h-60" : "h-64 sm:h-80 lg:h-[22rem]")}
        />
      </div>
      {voice && <VoiceBlock voice={voice} />}
      <div aria-live="polite" className="min-h-[4.5rem]">
        {calibrating ? (
          <TipBox tone="tip" icon="bulb" text="Sit or stand comfortably upright and look at the camera while the coach learns your neutral position." />
        ) : tip ? (
          <TipBox
            key={tip.key}
            tone={tip.tone}
            icon={tip.tone === "positive" ? "spark" : "bulb"}
            text={tip.message}
            why={tip.tone === "tip" && rule ? GUIDE_BY_ID[TIP_GUIDE[rule.id] ?? ""]?.why : undefined}
          />
        ) : (
          <p className="rounded-lg border border-dashed border-border p-3 text-sm text-muted-foreground">
            Tips appear here only when the camera actually sees something worth adjusting.
          </p>
        )}
      </div>
    </Card>
  );
}

function TipBox({ tone, icon, text, why }: { tone: "tip" | "positive"; icon: "bulb" | "spark"; text: string; why?: string }) {
  const Icon = icon === "spark" ? Sparkles : Lightbulb;
  const [showWhy, setShowWhy] = useState(false);
  return (
    <div
      className={cn(
        "flex gap-2.5 rounded-lg border p-3 text-sm transition-opacity duration-300",
        tone === "positive" ? "border-success/25 bg-success-soft" : "border-primary/20 bg-primary-soft",
      )}
    >
      <Icon className={cn("mt-0.5 size-4 shrink-0", tone === "positive" ? "text-success" : "text-primary")} />
      <span>
        {text}
        {why && (
          <>
            {" "}
            <button type="button" className="text-xs font-medium text-primary underline-offset-2 hover:underline" onClick={() => setShowWhy((v) => !v)} aria-expanded={showWhy}>
              {showWhy ? "Hide" : "Why?"}
            </button>
            {showWhy && <span className="mt-1 block text-xs text-muted-foreground">{why}</span>}
          </>
        )}
      </span>
    </div>
  );
}

function VoiceBlock({ voice }: { voice: CoachVoiceInfo }) {
  const connecting = voice.status === "requesting_mic" || voice.status === "connecting";
  const live = voice.status === "live";
  return (
    <div className="mb-3 space-y-2 border-t border-border pt-3">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-medium" role="status" aria-label="Voice status">
          {connecting ? (
            <><Loader2 className="size-3.5 animate-spin" /> Connecting to your coach…</>
          ) : live ? (
            <>
              <span className={cn("size-2 rounded-full", voice.activity === "assistant_speaking" ? "animate-pulse bg-primary" : voice.activity === "user_speaking" ? "bg-success" : "bg-muted-foreground/50")} />
              {voice.paused ? "Paused" : voice.muted ? "Microphone muted" : ACTIVITY_LABEL[voice.activity]}
            </>
          ) : voice.status === "ended" || voice.status === "ending" ? (
            "Conversation ended"
          ) : (
            "Coach starts after calibration"
          )}
        </span>
        {live && (
          <Button size="sm" variant="ghost" onClick={voice.onToggleMute} aria-pressed={voice.muted}>
            {voice.muted ? <MicOff /> : <Mic />} {voice.muted ? "Unmute" : "Mute"}
          </Button>
        )}
      </div>
      {voice.lastCoachLine && (
        <p className="line-clamp-6 rounded-lg bg-muted p-3 text-base leading-snug" aria-label="Coach's last question">
          {voice.lastCoachLine}
        </p>
      )}
    </div>
  );
}
