import { Badge } from "@/components/ui/badge";
import type { VoiceStatus } from "@/hooks/useVoiceSession";

export function ConnectionBadge({ status, unstable, reconnecting = false, paused }: { status: VoiceStatus; unstable: boolean; reconnecting?: boolean; paused: boolean }) {
  if (status === "live" && reconnecting) return <Badge variant="warning">Reconnecting…</Badge>;
  if (status === "live" && unstable) return <Badge variant="warning">Connection unstable</Badge>;
  if (status === "live" && paused) return <Badge variant="neutral">Paused</Badge>;
  if (status === "live")
    return (
      <Badge variant="success">
        <span className="size-1.5 rounded-full bg-success" /> Connected
      </Badge>
    );
  if (status === "connecting" || status === "requesting_mic") return <Badge variant="primary">Connecting</Badge>;
  if (status === "ending") return <Badge variant="neutral">Ending</Badge>;
  if (status === "error") return <Badge variant="danger">Not connected</Badge>;
  return <Badge variant="neutral">Not connected</Badge>;
}
