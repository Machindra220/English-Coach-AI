import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Loader2, Mic, NotebookPen, RotateCcw, Square, X } from "lucide-react";
import { Alert } from "@/components/Alert";
import { CorrectionCard, VARIANT_LABEL, variantsOf } from "@/components/coaching/CorrectionCard";
import { ListenButton } from "@/components/coaching/ListenButton";
import { PageContainer, PageHeader } from "@/components/PageHeader";
import { LoadError, Loading } from "@/components/QueryState";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { usePracticeItems, useSetPracticeStatus } from "@/hooks/queries";
import { useRecorder } from "@/hooks/useRecorder";
import { cn } from "@/lib/utils";
import { api } from "@/services/api/endpoints";
import type { Attempt, PracticeItem, PracticeStatus, Variant } from "@/types/api";
import { formatRelativeDay } from "@/utils/format";

type Tab = PracticeStatus | "all";
const TABS: { key: Tab; label: string }[] = [
  { key: "to_practice", label: "To practise" },
  { key: "learned", label: "Learned" },
  { key: "all", label: "All" },
];

export function SentencePracticePage() {
  const [params, setParams] = useSearchParams();
  const sessionParam = Number(params.get("session"));
  const sessionId = Number.isFinite(sessionParam) && sessionParam > 0 ? sessionParam : undefined;
  const [tab, setTab] = useState<Tab>("to_practice");
  const { data, isLoading, error } = usePracticeItems(tab, { sessionId });

  return (
    <PageContainer>
      <PageHeader
        title="Sentence Practice"
        description="Sentences from your conversations that need work. Listen to the better version, say it yourself, and compare."
      />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-border bg-surface p-1" role="tablist">
          {TABS.map((t) => (
            <button
              key={t.key}
              role="tab"
              aria-selected={tab === t.key}
              onClick={() => setTab(t.key)}
              className={cn(
                "rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
                tab === t.key ? "bg-primary-soft text-primary" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t.label}
              {data && t.key !== "all" && <span className="ml-1.5 tabular-nums">{data.counts[t.key]}</span>}
            </button>
          ))}
        </div>
        {sessionId && (
          <Button size="sm" variant="ghost" onClick={() => setParams({})}>
            <X /> Showing one session only
          </Button>
        )}
      </div>

      {isLoading ? (
        <Loading />
      ) : error ? (
        <LoadError error={error} />
      ) : data!.items.length === 0 ? (
        <EmptyState tab={tab} />
      ) : (
        <div className="flex flex-col gap-4">
          {data!.items.map((item) => (
            <PracticeCard key={item.id} item={item} />
          ))}
        </div>
      )}
    </PageContainer>
  );
}

function EmptyState({ tab }: { tab: Tab }) {
  return (
    <Card className="flex flex-col items-center gap-3 px-6 py-14 text-center">
      <NotebookPen className="size-8 text-muted-foreground" />
      <div className="text-sm font-medium">{tab === "learned" ? "Nothing marked as learned yet" : "No sentences to practise"}</div>
      <p className="max-w-sm text-sm text-muted-foreground">
        {tab === "learned"
          ? "When you've mastered a sentence, mark it as learned and it will move here."
          : "After a voice session, your coach finds sentences to improve and they appear here."}
      </p>
      {tab !== "learned" && (
        <Button asChild className="mt-2">
          <Link to="/practice">
            <Mic /> Start a voice session
          </Link>
        </Button>
      )}
    </Card>
  );
}

function PracticeCard({ item }: { item: PracticeItem }) {
  const variants = variantsOf(item);
  const [variant, setVariant] = useState<Variant>("corrected");
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const qc = useQueryClient();
  const setStatus = useSetPracticeStatus();
  const submit = useMutation({
    mutationFn: (audio: Blob) => api.submitAttempt(item.id, variant, audio),
    onSuccess: (a) => {
      setAttempt(a);
      void qc.invalidateQueries({ queryKey: ["practice"] });
    },
  });
  const recorder = useRecorder({ provider: item.provider, onComplete: (blob) => submit.mutate(blob) });
  const target = variants.find((v) => v.key === variant) ?? variants[0];
  const recording = recorder.state === "recording";
  const busy = recorder.state === "requesting" || submit.isPending;

  return (
    <div className="flex flex-col gap-0">
      <div className="mb-1.5 flex items-center justify-between px-1 text-xs text-muted-foreground">
        <span>
          {item.session_topic} · {formatRelativeDay(item.session_started_at)}
        </span>
        <span className="tabular-nums">
          {item.attempts > 0 ? `${item.correct_attempts} of ${item.attempts} attempts correct` : "Not practised yet"}
        </span>
      </div>
      <CorrectionCard
        correction={item}
        listen={false}
        actions={
          <div className="flex w-full flex-col gap-3 border-t border-border pt-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm text-muted-foreground">Practise saying:</span>
              {variants.map((v) => (
                <button
                  key={v.key}
                  onClick={() => {
                    setVariant(v.key);
                    setAttempt(null);
                  }}
                  aria-pressed={variant === v.key}
                  className={cn(
                    "rounded-full border px-2.5 py-0.5 text-xs font-medium",
                    variant === v.key ? "border-primary bg-primary-soft text-primary" : "border-border text-muted-foreground hover:text-foreground",
                  )}
                >
                  {VARIANT_LABEL[v.key]}
                </button>
              ))}
            </div>
            <div className="rounded-md bg-muted/60 px-3 py-2 text-sm font-medium">{target.text}</div>
            <div className="flex flex-wrap items-center gap-2">
              <ListenButton text={target.text} src={api.speechUrl(item.id, target.key)} />
              {recording ? (
                <Button size="sm" variant="danger" onClick={recorder.stop} className="min-w-28 tabular-nums">
                  <Square /> Stop ({Math.ceil((recorder.maxMs - recorder.elapsedMs) / 1000)}s)
                </Button>
              ) : (
                <Button size="sm" onClick={() => void recorder.start()} disabled={busy}>
                  {busy ? <Loader2 className="animate-spin" /> : <Mic />}
                  {submit.isPending ? "Checking…" : attempt ? "Try again" : "Record yourself"}
                </Button>
              )}
              <div className="ml-auto flex gap-2">
                {item.status === "to_practice" ? (
                  <Button size="sm" variant="secondary" onClick={() => setStatus.mutate({ id: item.id, status: "learned" })} disabled={setStatus.isPending}>
                    <CheckCircle2 /> Mark as learned
                  </Button>
                ) : (
                  <Button size="sm" variant="secondary" onClick={() => setStatus.mutate({ id: item.id, status: "to_practice" })} disabled={setStatus.isPending}>
                    <RotateCcw /> Practise again
                  </Button>
                )}
              </div>
            </div>
            {recorder.error && <Alert tone="error">{recorder.error}</Alert>}
            {submit.error && <Alert tone="error">{submit.error instanceof Error ? submit.error.message : "Couldn't check your recording."}</Alert>}
            {attempt && <AttemptResult attempt={attempt} canMarkLearned={item.status === "to_practice"} onMarkLearned={() => setStatus.mutate({ id: item.id, status: "learned" })} />}
          </div>
        }
      />
    </div>
  );
}

function AttemptResult({ attempt, canMarkLearned, onMarkLearned }: { attempt: Attempt; canMarkLearned: boolean; onMarkLearned: () => void }) {
  return (
    <div className={cn("rounded-lg border p-3 text-sm", attempt.is_correct ? "border-success/30 bg-success-soft" : "border-warning/30 bg-warning-soft")} data-testid="attempt-result">
      <div className="flex items-center gap-2 font-medium">
        {attempt.is_correct ? <CheckCircle2 className="size-4 text-success" /> : <RotateCcw className="size-4 text-warning" />}
        {attempt.is_correct ? "Well done, that matches." : attempt.repeated_original_mistake ? "Same mistake as before" : "Close, but not quite"}
        {!attempt.is_correct && (
          <Badge className="ml-auto tabular-nums">
            {wordDiffs(attempt)} word{wordDiffs(attempt) === 1 ? "" : "s"} to fix
          </Badge>
        )}
      </div>
      <div className="mt-2 text-xs text-muted-foreground">We heard:</div>
      <div className="mt-0.5">“{attempt.transcript}”</div>
      {!attempt.is_correct && (
        <div className="mt-2 flex flex-wrap gap-1" aria-label="Word comparison">
          {attempt.tokens.map((t, i) => (
            <span
              key={i}
              className={cn(
                "rounded px-1",
                t.status === "missing" && "bg-success/15 text-success",
                t.status === "extra" && "bg-danger/10 text-danger line-through",
              )}
              title={t.status === "missing" ? "Missing: say this word" : t.status === "extra" ? "Not in the target sentence" : undefined}
            >
              {t.text}
            </span>
          ))}
        </div>
      )}
      <p className="mt-2">{attempt.feedback}</p>
      {attempt.is_correct && canMarkLearned && (
        <Button size="sm" variant="secondary" className="mt-2" onClick={onMarkLearned}>
          <CheckCircle2 /> Mark as learned
        </Button>
      )}
      <p className="mt-2 text-xs text-muted-foreground">Your recording was only used for this check and was not saved.</p>
    </div>
  );
}

/** Number of places where what was said differs from the target (a swapped word counts once). */
function wordDiffs(attempt: Attempt) {
  let count = 0;
  let prev: string | null = null;
  for (const t of attempt.tokens) {
    if (t.status !== "match" && !(prev === "missing" && t.status === "extra")) count++;
    prev = t.status;
  }
  return count;
}
