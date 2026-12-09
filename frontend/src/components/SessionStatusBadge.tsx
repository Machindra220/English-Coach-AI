import { Badge } from "@/components/ui/badge";
import type { SessionStatus } from "@/types/api";

const MAP: Record<SessionStatus, { label: string; variant: "success" | "primary" | "warning" | "danger" }> = {
  completed: { label: "Completed", variant: "success" },
  active: { label: "In progress", variant: "primary" },
  interrupted: { label: "Interrupted", variant: "warning" },
  failed: { label: "Failed", variant: "danger" },
};

export function SessionStatusBadge({ status }: { status: SessionStatus }) {
  const s = MAP[status];
  return <Badge variant={s.variant}>{s.label}</Badge>;
}
