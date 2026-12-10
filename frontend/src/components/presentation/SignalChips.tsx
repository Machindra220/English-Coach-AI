import { cn } from "@/lib/utils";
import type { Availability, LiveStatus } from "@/hooks/useBodyAnalysis";

const LABEL: Record<Availability, string> = { yes: "visible", no: "not visible", paused: "paused (slow device)", off: "off" };

function Chip({ name, value }: { name: string; value: Availability }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs",
        value === "yes" ? "border-success/30 bg-success-soft text-success" : "border-border bg-muted text-muted-foreground",
      )}
      title={`${name}: ${LABEL[value]}`}
    >
      <span className={cn("size-1.5 rounded-full", value === "yes" ? "bg-success" : "bg-muted-foreground/50")} />
      {name}
      <span className="sr-only">{LABEL[value]}</span>
    </span>
  );
}

/** Which body parts the coach can currently see. Feedback only uses visible ones. */
export function SignalChips({ status }: { status: LiveStatus }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5" aria-label="What the coach can see">
      <Chip name="Face" value={status.face} />
      <Chip name="Shoulders" value={status.shoulders} />
      <Chip name="Hands" value={status.hands} />
      {status.lowLight && <span className="rounded-full bg-warning-soft px-2.5 py-1 text-xs text-warning">Low light</span>}
    </div>
  );
}
