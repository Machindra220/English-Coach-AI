import { Badge } from "@/components/ui/badge";
import type { SessionSummary } from "@/types/api";

/** Small indicator of a session's feedback report in lists. */
export function ReportBadge({ session }: { session: Pick<SessionSummary, "report_status" | "overall_score"> }) {
  switch (session.report_status) {
    case "completed":
      return session.overall_score == null ? null : (
        <Badge variant="primary" title="Overall score from the feedback report">
          Score {session.overall_score}
        </Badge>
      );
    case "pending":
    case "running":
      return <Badge>Analysing…</Badge>;
    case "failed":
      return <Badge variant="warning">Report failed</Badge>;
    default:
      return null;
  }
}
