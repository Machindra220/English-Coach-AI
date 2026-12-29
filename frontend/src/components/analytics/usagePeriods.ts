import { isoDay } from "@/components/journal/fields";
import type { UsageReport } from "@/types/analytics";

export type By = "days" | "weeks" | "months";
const MAX_BARS = 31;

export function startOf(day: string, by: By): string {
  const d = new Date(`${day}T00:00:00`);
  if (by === "weeks") d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  if (by === "months") d.setDate(1);
  return isoDay(d);
}

/** Every period of the report, also those without a call, so gaps look like gaps. The latest ones if there are too many. */
export function usagePeriods(u: Pick<UsageReport, "start" | "end" | "days">, by: By) {
  const out = new Map<string, { start: string; tokens: number; calls: number; failed: number; seconds: number }>();
  const last = startOf(u.end, by);
  for (let day = startOf(u.start, by); day <= last; ) {
    out.set(day, { start: day, tokens: 0, calls: 0, failed: 0, seconds: 0 });
    const d = new Date(`${day}T00:00:00`);
    if (by === "months") d.setMonth(d.getMonth() + 1);
    else d.setDate(d.getDate() + (by === "weeks" ? 7 : 1));
    day = isoDay(d);
  }
  for (const x of u.days) {
    const p = out.get(startOf(x.day, by));
    if (!p) continue;
    p.tokens += x.input_tokens + x.output_tokens;
    p.calls += x.calls;
    p.failed += x.failed_calls;
    p.seconds += x.audio_seconds ?? 0;
  }
  return [...out.values()].slice(-MAX_BARS);
}
