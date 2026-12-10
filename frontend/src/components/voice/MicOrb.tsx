import { Loader2, Mic, MicOff, Pause, Volume2 } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Activity, VoiceStatus } from "@/hooks/useVoiceSession";

export interface MicOrbProps {
  status: VoiceStatus;
  activity: Activity;
  muted: boolean;
  paused: boolean;
}

export function orbLabel({ status, activity, muted, paused }: MicOrbProps): string {
  if (status === "requesting_mic") return "Waiting for microphone permission…";
  if (status === "connecting") return "Connecting to your coach…";
  if (status === "ending") return "Saving your session…";
  if (status !== "live") return "Ready";
  if (paused) return "Paused";
  if (activity === "assistant_speaking") return "Coach is speaking";
  if (activity === "user_speaking") return muted ? "You're muted" : "Listening to you…";
  if (activity === "thinking") return "Coach is thinking…";
  return muted ? "You're muted" : "Your turn — speak any time";
}

export function MicOrb(props: MicOrbProps) {
  const { status, activity, muted, paused } = props;
  const live = status === "live" && !paused;
  const busy = status === "requesting_mic" || status === "connecting" || status === "ending";
  const assistant = live && activity === "assistant_speaking";
  const user = live && activity === "user_speaking" && !muted;

  const Icon = busy ? Loader2 : paused ? Pause : assistant ? Volume2 : muted ? MicOff : Mic;

  return (
    <div className="flex flex-col items-center gap-5">
      <div className="relative flex size-44 items-center justify-center sm:size-52">
        {(user || assistant) && (
          <>
            <span className={cn("absolute inset-0 rounded-full animate-pulse-ring", assistant ? "bg-primary/25" : "bg-success/25")} />
            <span
              className={cn("absolute inset-0 rounded-full animate-pulse-ring [animation-delay:0.8s]", assistant ? "bg-primary/20" : "bg-success/20")}
            />
          </>
        )}
        <div
          className={cn(
            "absolute inset-3 rounded-full transition-colors duration-300",
            assistant ? "bg-primary/10" : user ? "bg-success/10" : "bg-muted",
          )}
        />
        <div
          data-testid="mic-orb"
          data-activity={live ? activity : status}
          className={cn(
            "relative flex size-28 items-center justify-center rounded-full shadow-lg transition-all duration-300 sm:size-32",
            assistant && "scale-105 bg-primary text-primary-foreground",
            user && "scale-105 bg-success text-surface",
            !assistant && !user && (live ? "bg-surface text-primary ring-1 ring-border" : "bg-surface text-muted-foreground ring-1 ring-border"),
          )}
        >
          <Icon className={cn("size-10", busy && "animate-spin")} />
        </div>
      </div>
      <p className="h-5 text-sm font-medium text-muted-foreground" aria-live="polite">
        {orbLabel(props)}
      </p>
    </div>
  );
}
