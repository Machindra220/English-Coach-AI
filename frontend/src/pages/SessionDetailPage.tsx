import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Loader2, RefreshCw, Sparkles } from "lucide-react";
import { Alert } from "@/components/Alert";
import { PageContainer } from "@/components/PageHeader";
import { LoadError, Loading } from "@/components/QueryState";
import { SessionStatusBadge } from "@/components/SessionStatusBadge";
import { ReportView } from "@/components/coaching/ReportView";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { TranscriptView } from "@/components/voice/TranscriptView";
import { useReport, useRequestReport, useSessionDetail } from "@/hooks/queries";
import type { SessionDetail } from "@/types/api";
import { formatDateTime, formatDuration, formatUsd, levelLabel } from "@/utils/format";

const END_REASON: Record<string, string> = {
  user_ended: "You ended the session",
  time_limit: "Planned time reached",
  page_closed: "Page was closed",
  page_refresh: "Page was reloaded",
  connection_lost: "Connection was lost",
  error: "Stopped by an error",
  stale: "No activity (app closed)",
  superseded: "A new session was started",
};

export function SessionDetailPage() {
  const id = Number(useParams().id);
  const { data, isLoading, error } = useSessionDetail(id);

  return (
    <PageContainer>
      <Link to="/history" className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Practice History
      </Link>
      {isLoading ? (
        <Loading />
      ) : error ? (
        <LoadError error={error} />
      ) : (
        data && (
          <div className="flex flex-col gap-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h1 className="text-xl font-semibold tracking-tight">{data.topic_title}</h1>
                <p className="mt-1 text-sm text-muted-foreground">
                  {formatDateTime(data.started_at)} · {levelLabel(data.level)}
                </p>
              </div>
              <SessionStatusBadge status={data.status} />
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Fact label="Duration" value={formatDuration(data.duration_seconds)} />
              <Fact label="Your turns" value={String(data.user_message_count)} />
              <Fact label="Model" value={data.model} mono />
              <Fact
                label="Estimated cost"
                value={data.usage.estimated_cost_usd == null ? "–" : `${formatUsd(data.usage.estimated_cost_usd)}${data.usage.cost_complete ? "" : "+"}`}
                hint={data.usage.estimated_cost_usd == null ? "No price data for this model" : data.usage.cost_complete ? "Estimate" : "Partial estimate"}
              />
            </div>

            {data.end_reason && data.status !== "completed" && (
              <Alert tone="warning">
                {END_REASON[data.end_reason] ?? data.end_reason}.{data.error_message ? ` ${data.error_message}` : ""}
              </Alert>
            )}

            <ReportPanel session={data} />

            <Card>
              <CardHeader>
                <CardTitle>Transcript</CardTitle>
              </CardHeader>
              <CardContent>
                <TranscriptView
                  autoScroll={false}
                  emptyText="Nothing was transcribed in this session."
                  lines={data.messages.map((m) => ({ key: String(m.id), role: m.role, text: m.text, incomplete: !m.is_complete }))}
                />
              </CardContent>
            </Card>
          </div>
        )
      )}
    </PageContainer>
  );
}

function Fact({ label, value, hint, mono }: { label: string; value: string; hint?: string; mono?: boolean }) {
  return (
    <Card className="p-4">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={mono ? "mt-1 truncate font-mono text-xs font-medium" : "mt-1 text-lg font-semibold"}>{value}</div>
      {hint && <div className="mt-0.5 text-xs text-muted-foreground">{hint}</div>}
    </Card>
  );
}

export function ReportPanel({ session }: { session: SessionDetail }) {
  const active = session.status === "active";
  const { data: report, isLoading, error } = useReport(session.id, !active);
  const request = useRequestReport(session.id);
  const requestError = request.error instanceof Error ? request.error.message : null;

  if (active) return null;
  if (isLoading) return <Loading label="Loading your report…" />;
  if (error) return <LoadError error={error} />;

  if (!report) {
    if (session.user_message_count === 0) return null;
    return (
      <Card className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="font-medium">No feedback report yet</div>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Your coach can check this conversation for grammar, vocabulary and fluency. It sends the transcript to your AI provider.
          </p>
          {requestError && <p className="mt-1 text-sm text-danger">{requestError}</p>}
        </div>
        <Button onClick={() => request.mutate(false)} disabled={request.isPending}>
          {request.isPending ? <Loader2 className="animate-spin" /> : <Sparkles />} Analyse this session
        </Button>
      </Card>
    );
  }

  if (report.status === "pending" || report.status === "running") {
    return (
      <Card className="flex items-center gap-3 p-5" role="status">
        <Loader2 className="size-5 animate-spin text-primary" />
        <div>
          <div className="font-medium">Preparing your feedback report…</div>
          <p className="text-sm text-muted-foreground">This usually takes under a minute. You can leave this page and come back.</p>
        </div>
      </Card>
    );
  }

  if (report.status === "insufficient" || report.status === "failed") {
    return (
      <Alert tone={report.status === "failed" ? "error" : "info"} title={report.status === "failed" ? "The report couldn't be created" : "Not enough to analyse"}>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <span>{report.error_message}</span>
          {report.status === "failed" && (
            <Button size="sm" variant="secondary" onClick={() => request.mutate(false)} disabled={request.isPending}>
              <RefreshCw /> Try again
            </Button>
          )}
        </div>
        {requestError && <p className="mt-1 text-danger">{requestError}</p>}
      </Alert>
    );
  }

  const practiceStarted = report.corrections.some((c) => c.attempts > 0 || c.status === "learned");
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold tracking-tight">Feedback report</h2>
        {!practiceStarted && (
        <Button size="sm" variant="ghost" onClick={() => request.mutate(true)} disabled={request.isPending} title="Run the analysis again (uses your API key)">
          <RefreshCw /> Re-analyse
        </Button>
        )}
      </div>
      {requestError && <Alert tone="error">{requestError}</Alert>}
      <ReportView report={report} />
    </div>
  );
}
