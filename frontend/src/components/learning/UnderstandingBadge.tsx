import { Badge } from "@/components/ui/badge";
import type { Understanding } from "@/types/learning";
import { LEVELS } from "./levels";

/** The level of a topic. The server calculates it from all checked results with fixed rules. */
export function UnderstandingBadge({ level, average = null }: { level: Understanding; average?: number | null }) {
  const l = LEVELS[level];
  return (
    <Badge variant={l.variant} title={l.rule}>
      {l.label}
      {average !== null && ` · ${average}%`}
    </Badge>
  );
}
