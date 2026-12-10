import { useState, type ReactNode } from "react";
import { Camera, CheckCircle2, Loader2, MessageSquareQuote, Play, RefreshCw, Target } from "lucide-react";
import { Alert } from "@/components/Alert";
import { SegmentedTabs } from "@/components/SegmentedTabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useRetryPresentationPlan, useSessionDetail } from "@/hooks/queries";
import { ReportPanel } from "@/pages/SessionDetailPage";
import type { PresentationMode, PresentationPlan, PresentationPlanPoint, PresentationSession, PresentationSessionIn } from "@/types/api";
import { formatUsd } from "@/utils/format";
import { MODE_LABEL } from "./modes";
import { SessionSummary } from "./SessionSummary";

type Tab = "body" | "communication" | "plan";

export interface NextSessionChoice {
  mode: PresentationMode;
  topic: string;
  durationMin: number;
}

/**
 * Combined report for voice modes: body language (camera numbers), communication
 * (the existing feedback report) and the AI improvement plan.
 */
export function PresentationReport({
  summary,
  saved,
  footer,
  onStartNext,
}: {
  /** The camera summary as measured (available before the save finishes). */
  summary: PresentationSessionIn;
  /** The saved session with plan status, once saved. */
  saved: PresentationSession | null | undefined;
  footer?: ReactNode;
  onStartNext?: (next: NextSessionChoice) => void;
}) {
  const [tab, setTab] = useState<Tab>("plan");
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <SegmentedTabs
          label="Report sections"
          tabs={[
            { key: "plan", label: "Improvement plan" },
            { key: "body", label: "Body language" },
            { key: "communication", label: "Communication" },
          ]}
          value={tab}
          onChange={setTab}
        />
      </div>
      {tab === "body" && <SessionSummary data={summary} footer={footer} />}
      {tab === "communication" && (saved?.practice_session_id ? <CommunicationTab practiceSessionId={saved.practice_session_id} /> : <NoVoice saved={saved} />)}
      {tab === "plan" && <PlanTab saved={saved} onStartNext={onStartNext} />}
      {tab !== "body" && footer && <div className="mt-5">{footer}</div>}
    </div>
  );
}

function NoVoice({ saved }: { saved: PresentationSession | null | undefined }) {
  if (!saved) return <Waiting text="Saving your session…" />;
  return <Alert tone="info" title="No conversation was recorded">The voice coach didn't connect in this session, so there is no communication report.</Alert>;
}

function CommunicationTab({ practiceSessionId }: { practiceSessionId: number }) {
  const q = useSessionDetail(practiceSessionId);
  if (q.isLoading) return <Waiting text="Loading the conversation…" />;
  if (q.error || !q.data) return <Alert tone="error" title="Couldn't load the conversation" />;
  if (q.data.user_message_count === 0) return <Alert tone="info" title="Nothing to analyse">No speech from you was recorded in this conversation.</Alert>;
  return <ReportPanel session={q.data} />;
}

function Waiting({ text, hint }: { text: string; hint?: string }) {
  return (
    <Card className="flex items-center gap-3 p-5" role="status">
      <Loader2 className="size-5 animate-spin text-primary" />
      <div>
        <div className="font-medium">{text}</div>
        {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
      </div>
    </Card>
  );
}

function PlanTab({ saved, onStartNext }: { saved: PresentationSession | null | undefined; onStartNext?: (next: NextSessionChoice) => void }) {
  const retry = useRetryPresentationPlan();
  if (!saved) return <Waiting text="Saving your session…" />;
  const status = saved.plan_status;
  if (status === "none")
    return <Alert tone="info" title="No improvement plan">The improvement plan needs a voice conversation. Camera-only practice gets the body-language summary.</Alert>;
  if (status === "waiting" || status === "pending" || status === "running")
    return (
      <Waiting
        text={status === "waiting" ? "Waiting for the communication report…" : "Writing your improvement plan…"}
        hint="This usually takes under a minute. You can leave this page and find it later under Past sessions."
      />
    );
  if (status === "failed" || status === "skipped")
    return (
      <Alert tone={status === "failed" ? "error" : "info"} title={status === "failed" ? "The improvement plan couldn't be written" : "No improvement plan for this session"}>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <span>{saved.plan_error}</span>
          {status === "failed" && (
            <Button size="sm" variant="secondary" onClick={() => retry.mutate(saved.id)} disabled={retry.isPending}>
              <RefreshCw /> Try again
            </Button>
          )}
        </div>
        {retry.error instanceof Error && <p className="mt-1 text-danger">{retry.error.message}</p>}
      </Alert>
    );
  if (!saved.plan) return null;
  return <PlanView plan={saved.plan} cost={saved.plan_cost_usd} onStartNext={onStartNext} />;
}

const EVIDENCE_ICON = { camera: Camera, transcript: MessageSquareQuote, report: CheckCircle2 } as const;

function evidenceText(p: PresentationPlanPoint): string {
  if (p.evidence_type === "transcript") return `You said: “${p.evidence}”`;
  if (p.evidence_type === "camera") {
    const name = (p.evidence.split(".")[1] ?? p.evidence).replace(/_pct$/, "").replaceAll("_", " ");
    return `Camera measurement: ${name}`;
  }
  return `Report: ${p.evidence.replaceAll("_", " ")}`;
}

function Points({ title, items, tone }: { title: string; items: PresentationPlanPoint[]; tone: "good" | "improve" }) {
  return (
    <Card className="p-5">
      <h3 className="font-semibold">{title}</h3>
      {items.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">No points with clear evidence this time.</p>
      ) : (
        <ul className="mt-3 space-y-3">
          {items.map((p, i) => {
            const Icon = EVIDENCE_ICON[p.evidence_type];
            return (
              <li key={i} className="text-sm">
                <div className="flex gap-2">
                  {tone === "good" ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" /> : <Target className="mt-0.5 size-4 shrink-0 text-primary" />}
                  <div>
                    <div>{p.point}</div>
                    {p.suggestion && <div className="mt-0.5 text-muted-foreground">{p.suggestion}</div>}
                    <div className="mt-1 inline-flex items-center gap-1 text-xs text-muted-foreground">
                      <Icon className="size-3.5" /> {evidenceText(p)}
                    </div>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

export function PlanView({ plan, cost, onStartNext }: { plan: PresentationPlan; cost: number | null; onStartNext?: (next: NextSessionChoice) => void }) {
  const next = plan.next_session;
  return (
    <div className="flex flex-col gap-4">
      <Card className="p-5">
        <p>{plan.summary}</p>
        <div className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
          <div><span className="font-medium">Clarity: </span>{plan.clarity}</div>
          <div><span className="font-medium">Professional tone: </span>{plan.professionalism}</div>
        </div>
        {(plan.camera_limited.length > 0 || !plan.communication_available) && (
          <p className="mt-3 text-xs text-muted-foreground">
            {!plan.communication_available && "The communication report wasn't available, so this plan uses the camera numbers and your transcript only. "}
            {plan.camera_limited.length > 0 && "Some camera measurements weren't available in this session and aren't used."}
          </p>
        )}
      </Card>
      <div className="grid gap-4 md:grid-cols-2">
        <Points title="What you did well" items={plan.did_well} tone="good" />
        <Points title="What to improve" items={plan.improve} tone="improve" />
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <ExerciseList title="Body-language exercises" items={plan.body_language_exercises} />
        <ExerciseList title="Speaking exercises" items={plan.speaking_exercises} />
      </div>
      {next && (
        <Card className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2 font-medium">
              Suggested next practice <Badge variant="primary">{MODE_LABEL[next.mode]}</Badge> <Badge variant="neutral">{next.duration_min} min</Badge>
            </div>
            <div className="mt-1 text-sm">{next.topic}</div>
            <div className="mt-0.5 text-xs text-muted-foreground">{next.reason}</div>
          </div>
          {onStartNext && (
            <Button onClick={() => onStartNext({ mode: next.mode, topic: next.topic, durationMin: next.duration_min })}>
              <Play /> Set it up
            </Button>
          )}
        </Card>
      )}
      <p className="text-xs text-muted-foreground">
        Written by AI from your camera numbers, transcript and communication report. Points without checkable evidence are removed.
        {cost != null && ` Estimated cost ${formatUsd(cost)}.`}
      </p>
    </div>
  );
}

function ExerciseList({ title, items }: { title: string; items: string[] }) {
  return (
    <Card className="p-5">
      <h3 className="font-semibold">{title}</h3>
      <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-sm">
        {items.map((x, i) => <li key={i}>{x}</li>)}
      </ol>
    </Card>
  );
}
