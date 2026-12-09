import { useState } from "react";
import { Link } from "react-router-dom";
import { ChevronLeft, ChevronRight, History, Mic } from "lucide-react";
import { PageContainer, PageHeader } from "@/components/PageHeader";
import { LoadError, Loading } from "@/components/QueryState";
import { ReportBadge } from "@/components/coaching/ReportBadge";
import { SessionStatusBadge } from "@/components/SessionStatusBadge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useCatalog, useSessions } from "@/hooks/queries";
import { formatMinutes, formatRelativeDay, levelLabel } from "@/utils/format";

const PAGE = 15;

export function HistoryPage() {
  const [page, setPage] = useState(0);
  const [topic, setTopic] = useState("all");
  const catalog = useCatalog();
  const { data, isLoading, error } = useSessions(PAGE, page * PAGE, topic === "all" ? undefined : topic);

  return (
    <PageContainer>
      <PageHeader
        title="Practice History"
        description="Every conversation you've had with your coach, with full transcripts and feedback reports."
        actions={
          catalog.data && (
            <Select
              value={topic}
              onValueChange={(v) => {
                setTopic(v);
                setPage(0);
              }}
            >
              <SelectTrigger className="w-56" aria-label="Filter by topic">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All topics</SelectItem>
                {catalog.data.topics.map((t) => (
                  <SelectItem key={t.key} value={t.key}>
                    {t.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )
        }
      />
      {isLoading ? (
        <Loading />
      ) : error ? (
        <LoadError error={error} />
      ) : data!.total === 0 && topic !== "all" ? (
        <Card className="px-6 py-12 text-center text-sm text-muted-foreground">No sessions on this topic yet.</Card>
      ) : data!.total === 0 ? (
        <Card className="flex flex-col items-center gap-3 px-6 py-14 text-center">
          <History className="size-8 text-muted-foreground" />
          <div className="text-sm font-medium">No practice sessions yet</div>
          <p className="max-w-sm text-sm text-muted-foreground">Your conversations will appear here after your first voice practice.</p>
          <Button asChild className="mt-2">
            <Link to="/practice">
              <Mic /> Start practising
            </Link>
          </Button>
        </Card>
      ) : (
        <>
          <Card className="divide-y divide-border">
            {data!.items.map((s) => (
              <Link
                key={s.id}
                to={`/history/${s.id}`}
                className="flex flex-col gap-2 px-5 py-4 transition-colors hover:bg-muted/50 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium">{s.topic_title}</div>
                  <div className="mt-0.5 text-xs text-muted-foreground">
                    {formatRelativeDay(s.started_at)} · {levelLabel(s.level)} · {s.user_message_count} of your turns
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <ReportBadge session={s} />
                  <span className="text-sm tabular-nums text-muted-foreground">{formatMinutes(s.duration_seconds)}</span>
                  <SessionStatusBadge status={s.status} />
                </div>
              </Link>
            ))}
          </Card>
          {data!.total > PAGE && (
            <div className="mt-4 flex items-center justify-between text-sm text-muted-foreground">
              <span>
                {page * PAGE + 1}–{Math.min((page + 1) * PAGE, data!.total)} of {data!.total}
              </span>
              <div className="flex gap-2">
                <Button variant="secondary" size="sm" onClick={() => setPage((p) => p - 1)} disabled={page === 0}>
                  <ChevronLeft /> Newer
                </Button>
                <Button variant="secondary" size="sm" onClick={() => setPage((p) => p + 1)} disabled={(page + 1) * PAGE >= data!.total}>
                  Older <ChevronRight />
                </Button>
              </div>
            </div>
          )}
        </>
      )}
    </PageContainer>
  );
}
