import { Loader2, Mic, MicOff, Timer, Volume2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatDuration } from "@/utils/format";

export type VoicePhase = "idle" | "ai_speaking" | "paused" | "waiting" | "listening" | "user_speaking" | "processing" | "completed" | "error";

const LABELS: Record<VoicePhase, string> = {
  idle: "Ready", ai_speaking: "Reading to you", paused: "Paused", waiting: "Waiting for your answer", listening: "Recording, speak now", user_speaking: "Recording, I can hear you",
  processing: "Working…", completed: "Finished", error: "There is a problem",
};

/** What is going on right now, whether the microphone is on, and for how long. Announced to screen readers when it changes. */
export function VoiceBar({ phase, seconds, limit, label }: { phase: VoicePhase; seconds?: number; limit?: number; label?: string }) {
  const mic = phase === "listening" || phase === "user_speaking";
  const Icon = phase === "processing" ? Loader2 : phase === "ai_speaking" ? Volume2 : mic ? Mic : MicOff;
  // "Speak now" and "I can hear you" change all the time; only the start and the end are announced.
  const spoken = mic ? "Recording" : (label ?? LABELS[phase]);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface px-4 py-3 text-sm" data-phase={phase}>
      <span className="flex min-w-0 items-center gap-2.5 font-medium">
        <span
          className={cn(
            "flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground transition-colors",
            mic && "bg-danger-soft text-danger", phase === "user_speaking" && "ring-2 ring-danger/40", phase === "ai_speaking" && "bg-primary-soft text-primary",
          )}
        >
          <Icon className={cn("size-4", phase === "processing" && "animate-spin")} aria-hidden />
        </span>
        <span aria-hidden>{label ?? LABELS[phase]}</span>
        <span role="status" className="sr-only">
          {spoken}
        </span>
      </span>
      <span className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span>{mic ? "Microphone on" : "Microphone off"}</span>
        {seconds !== undefined && (
          <span className="flex items-center gap-1 tabular-nums" aria-label="Time">
            <Timer className="size-3.5" aria-hidden /> {formatDuration(seconds)}
            {limit !== undefined && ` / ${formatDuration(limit)}`}
          </span>
        )}
      </span>
    </div>
  );
}
