import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ExternalLink, FileText, FolderGit2, Plus, RefreshCw, RotateCcw } from "lucide-react";
import { Alert } from "@/components/Alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useCollectionMutations } from "@/hooks/learningQueries";
import type { LearningCollection, LearningSource } from "@/types/learning";
import { AddMaterialForm, ProgressBar } from "./AddMaterialForm";
import { ConfirmButton } from "./ConfirmButton";
import { ConsentNotice, SearchModeChoice } from "./ConsentNotice";
import { SourceBadge } from "./SourceStatus";
import { sourceDetails } from "./format";

/** Everything about the material itself: sources, adding more, privacy settings, deleting. */
export function MaterialPanel({ collection: c }: { collection: LearningCollection }) {
  const m = useCollectionMutations(c.id);
  const navigate = useNavigate();
  const [adding, setAdding] = useState(c.sources.length === 0);
  const error = m.reprocess.error ?? m.refreshRepo.error ?? m.removeSource.error ?? m.update.error ?? m.remove.error;
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5">
      {error && <Alert tone="error">{error.message}</Alert>}
      <section aria-label="Material" className="flex flex-col gap-3">
        {c.sources.map((s) => (
          <SourceRow key={s.id} source={s} collection={c} m={m} />
        ))}
        {adding ? (
          <Card className="p-4">
            <AddMaterialForm collectionId={c.id} onAdded={m.refresh} onDone={() => setAdding(false)} />
          </Card>
        ) : (
          <Button variant="secondary" className="self-start" onClick={() => setAdding(true)}>
            <Plus /> Add material
          </Button>
        )}
      </section>
      <Card className="flex flex-col gap-3 p-4">
        <h2 className="text-sm font-semibold">Privacy: what is sent to {c.consent.provider_name}</h2>
        <ConsentNotice provider={c.consent.provider} providerName={c.consent.provider_name} mode={c.search_mode} />
        <SearchModeChoice value={c.search_mode} disabled={m.update.isPending} onChange={(search_mode) => m.update.mutate({ search_mode })} />
        <div className="flex flex-wrap items-center gap-3 text-sm">
          {c.consent.given ? (
            <>
              <span>You agreed to send passages to {c.consent.provider_name}.</span>
              <Button size="sm" variant="secondary" disabled={m.update.isPending} onClick={() => m.update.mutate({ consent: false })}>
                Withdraw
              </Button>
            </>
          ) : (
            <Button size="sm" disabled={m.update.isPending} onClick={() => m.update.mutate({ consent: true })}>
              Agree and turn on Ask AI
            </Button>
          )}
        </div>
      </Card>
      <div>
        <ConfirmButton
          label="Delete this collection"
          question="Delete this collection with its files, index and conversations?"
          pending={m.remove.isPending}
          onConfirm={() => m.remove.mutate(undefined, { onSuccess: () => navigate("/learning") })}
        >
          Delete collection
        </ConfirmButton>
      </div>
    </div>
  );
}

function SourceRow({ source: s, collection: c, m }: { source: LearningSource; collection: LearningCollection; m: ReturnType<typeof useCollectionMutations> }) {
  const busy = s.status === "pending" || s.status === "processing";
  const Icon = s.kind === "github" ? FolderGit2 : FileText;
  return (
    <Card className="flex flex-col gap-2 p-4 text-sm" data-testid="source">
      <div className="flex items-start gap-3">
        <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
        <div className="min-w-0 flex-1">
          <div className="break-words font-medium">{s.title}</div>
          <div className="text-xs text-muted-foreground">{sourceDetails(s)}</div>
        </div>
        <SourceBadge source={s} consent={c.consent.given} keywordOnly={c.search_mode === "keyword"} />
      </div>
      {s.status === "processing" && <ProgressBar value={s.progress} label={`Reading ${s.title}`} />}
      {s.error_message && <p className={s.status === "ready" ? "text-warning" : "text-danger"}>{s.error_message}</p>}
      {s.embedding_status === "failed" && s.embedding_error && (
        <p className="text-warning">Search by meaning isn't ready: {s.embedding_error} Keyword search works in the meantime.</p>
      )}
      {s.notes.map((n) => (
        <p key={n} className="text-muted-foreground">
          {n}
        </p>
      ))}
      <div className="flex flex-wrap items-center gap-2">
        {s.repo_url && (
          <>
            <Button size="sm" variant="secondary" disabled={busy || m.refreshRepo.isPending} onClick={() => m.refreshRepo.mutate(s.id)}>
              <RefreshCw className={m.refreshRepo.isPending ? "animate-spin" : undefined} /> Get latest version
            </Button>
            <Button asChild size="sm" variant="ghost">
              <a href={s.repo_url} target="_blank" rel="noopener noreferrer">
                <ExternalLink /> GitHub
              </a>
            </Button>
          </>
        )}
        {!busy && (
          <Button size="sm" variant={s.status === "failed" || s.embedding_status === "failed" ? "secondary" : "ghost"} disabled={m.reprocess.isPending} onClick={() => m.reprocess.mutate(s.id)}>
            <RotateCcw /> {s.status === "failed" || s.embedding_status === "failed" ? "Try again" : "Read again"}
          </Button>
        )}
        <ConfirmButton label={`Remove ${s.title}`} question="Remove this material?" pending={m.removeSource.isPending} onConfirm={() => m.removeSource.mutate(s.id)}>
          Remove
        </ConfirmButton>
      </div>
    </Card>
  );
}
