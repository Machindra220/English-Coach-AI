import { useEffect, useId, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowRight, Check, CheckCircle2, Copy, Loader2, PenLine, Plus, Trash2, XCircle } from "lucide-react";
import { Alert } from "@/components/Alert";
import { PageContainer, PageHeader } from "@/components/PageHeader";
import { LoadError, Loading } from "@/components/QueryState";
import { SegmentedTabs } from "@/components/SegmentedTabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useCatalog, useCheckExercise, useDeleteWriting, useProviders, useSettings, useSubmitWriting, useWriting, useWritingList } from "@/hooks/queries";
import { cn } from "@/lib/utils";
import type { ExerciseResult, Writing, WritingExercise, WritingKind } from "@/types/api";
import { formatRelativeDay } from "@/utils/format";

const KINDS: { key: WritingKind; label: string }[] = [
  { key: "sentence", label: "Sentence" },
  { key: "paragraph", label: "Paragraph" },
  { key: "email", label: "Email" },
  { key: "message", label: "Chat message" },
];
const KIND_LABEL = Object.fromEntries(KINDS.map((k) => [k.key, k.label])) as Record<WritingKind, string>;
const PLACEHOLDER: Record<WritingKind, string> = {
  sentence: "e.g. I am working here since three years.",
  paragraph: "Write a few sentences about your work, a project or your weekend.",
  email: "Hi Sarah,\n\nI want to informed you that the report will send tomorrow...",
  message: "e.g. hey can u check the PR, i did the changes what you told",
};
const MAX = 4000;

type Version = "corrected" | "natural" | "professional";
const VERSIONS: { key: Version; label: string }[] = [
  { key: "corrected", label: "Corrected" },
  { key: "natural", label: "Natural" },
  { key: "professional", label: "Professional" },
];

/** Writing practice: correct a sentence, paragraph, email or chat message, then practise the fixes. */
export function WritingPracticePage() {
  const [params, setParams] = useSearchParams();
  const selected = params.get("id") ? Number(params.get("id")) : null;
  const open = (id: number | null) => setParams(id === null ? {} : { id: String(id) });

  return (
    <PageContainer>
      <PageHeader
        title="Writing Practice"
        description="Paste or type something you wrote. Your coach corrects it, shows natural and professional versions side by side, explains each change and gives you short rewriting exercises."
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="flex min-w-0 flex-col gap-6">
          {selected === null ? <WritingForm onDone={(w) => open(w.id)} /> : <WritingResult id={selected} onNew={() => open(null)} />}
        </div>
        <WritingSidebar selected={selected} onOpen={open} />
      </div>
    </PageContainer>
  );
}

function WritingForm({ onDone }: { onDone: (w: Writing) => void }) {
  const [kind, setKind] = useState<WritingKind>("paragraph");
  const [context, setContext] = useState("");
  const [text, setText] = useState("");
  const submit = useSubmitWriting();
  const settings = useSettings();
  const providers = useProviders();
  const catalog = useCatalog();
  const textId = useId();
  const providerId = settings.data?.preferred_provider;
  const providerName = catalog.data?.providers.find((p) => p.id === providerId)?.name ?? "your AI provider";
  const keyReady = providers.data?.find((p) => p.provider === providerId)?.status === "valid";
  const tooShort = text.trim().length < 3;
  const blocked = tooShort || (providers.data !== undefined && !keyReady);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (blocked || submit.isPending) return;
    submit.mutate({ kind, text, context: context.trim() || undefined }, { onSuccess: onDone });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2">Check your writing</CardTitle>
        <CardDescription>
          Your text is sent to {providerName} for checking and saved on this computer so you can come back to it.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium">What are you writing?</span>
            <SegmentedTabs label="Type of writing" tabs={KINDS} value={kind} onChange={setKind} />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="writing-context">Who is it for? (optional)</Label>
            <Input
              id="writing-context"
              value={context}
              maxLength={300}
              onChange={(e) => setContext(e.target.value)}
              placeholder="e.g. My manager, asking for a day off"
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor={textId}>Your text</Label>
            <textarea
              id={textId}
              value={text}
              maxLength={MAX}
              onChange={(e) => setText(e.target.value)}
              placeholder={PLACEHOLDER[kind]}
              rows={kind === "sentence" || kind === "message" ? 4 : 9}
              className="w-full resize-y rounded-md border border-border bg-surface px-3 py-2 text-[15px] leading-relaxed shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            <div className="text-right text-xs tabular-nums text-muted-foreground">
              {text.length.toLocaleString()} / {MAX.toLocaleString()}
            </div>
          </div>
          {providers.data && !keyReady && (
            <Alert tone="warning">
              Add a working {providerName} key in <Link to="/settings" className="font-medium text-primary hover:underline">Settings</Link> first.
            </Alert>
          )}
          {submit.error && <Alert tone="error">{(submit.error as Error).message}</Alert>}
          <div>
            <Button type="submit" disabled={blocked || submit.isPending}>
              {submit.isPending ? <Loader2 className="animate-spin" /> : <PenLine />}
              {submit.isPending ? "Checking…" : "Check my writing"}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

function WritingResult({ id, onNew }: { id: number; onNew: () => void }) {
  const q = useWriting(id);
  const del = useDeleteWriting();
  if (q.isLoading) return <Loading />;
  if (q.error) return <LoadError error={q.error} />;
  const w = q.data!;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Badge variant="neutral">{KIND_LABEL[w.kind]}</Badge>
          <span>{formatRelativeDay(w.created_at)}</span>
          {w.context && <span className="truncate">· For: {w.context}</span>}
        </div>
        <div className="flex gap-2">
          <Button variant="ghost" size="sm" className="text-danger hover:bg-danger-soft" disabled={del.isPending} onClick={() => del.mutate(id, { onSuccess: onNew })}>
            <Trash2 /> Delete
          </Button>
          <Button size="sm" onClick={onNew}>
            <Plus /> Check new text
          </Button>
        </div>
      </div>
      {w.summary && <Alert tone="info">{w.summary}</Alert>}
      <SideBySide writing={w} />
      <ChangesCard writing={w} />
      {w.vocabulary.length > 0 && <VocabularyCard writing={w} />}
      {w.exercises.length > 0 && <ExercisesCard writing={w} />}
    </>
  );
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(t);
  }, [copied]);
  return (
    <Button
      variant="ghost"
      size="sm"
      aria-label={label}
      onClick={() => void navigator.clipboard?.writeText(text).then(() => setCopied(true), () => {})}
    >
      {copied ? <Check /> : <Copy />} {copied ? "Copied" : "Copy"}
    </Button>
  );
}

function SideBySide({ writing }: { writing: Writing }) {
  const [version, setVersion] = useState<Version>(writing.kind === "email" ? "professional" : "corrected");
  const improved = { corrected: writing.corrected_text, natural: writing.natural_text, professional: writing.professional_text }[version];
  const label = VERSIONS.find((v) => v.key === version)!.label;
  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <CardTitle as="h2">Original and improved</CardTitle>
          <SegmentedTabs label="Improved version" tabs={VERSIONS} value={version} onChange={setVersion} />
        </div>
      </CardHeader>
      <CardContent className="grid gap-4 md:grid-cols-2">
        <section aria-label="Your original text" className="flex flex-col gap-2">
          <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Your text</div>
          <div className="min-h-24 whitespace-pre-wrap rounded-lg border border-border bg-muted/40 p-3 text-[15px] leading-relaxed">
            {writing.original_text}
          </div>
        </section>
        <section aria-label={`${label} version`} className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <div className="text-xs font-medium uppercase tracking-wide text-success">{label}</div>
            <CopyButton text={improved} label={`Copy ${label.toLowerCase()} version`} />
          </div>
          <div className="min-h-24 whitespace-pre-wrap rounded-lg border border-success/30 bg-success-soft p-3 text-[15px] leading-relaxed">
            {improved}
          </div>
        </section>
      </CardContent>
    </Card>
  );
}

function ChangesCard({ writing }: { writing: Writing }) {
  const mistakes = writing.changes.filter((c) => c.is_mistake);
  const style = writing.changes.filter((c) => !c.is_mistake);
  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2">What changed and why</CardTitle>
        <CardDescription>
          {writing.changes.length === 0
            ? "No mistakes found. Nicely written!"
            : `${mistakes.length} ${mistakes.length === 1 ? "mistake" : "mistakes"}${style.length ? ` and ${style.length} style ${style.length === 1 ? "improvement" : "improvements"}` : ""}.`}
        </CardDescription>
      </CardHeader>
      {writing.changes.length > 0 && (
        <CardContent>
          <ol className="flex flex-col divide-y divide-border">
            {[...mistakes, ...style].map((c, i) => (
              <li key={i} className="flex flex-col gap-1.5 py-3 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-center gap-2 text-[15px]">
                  <span className="rounded bg-danger-soft px-1.5 text-danger line-through decoration-danger/60">{c.original}</span>
                  <ArrowRight className="size-3.5 text-muted-foreground" aria-label="becomes" />
                  <span className="rounded bg-success-soft px-1.5 font-medium text-success">{c.improved}</span>
                  <Badge variant={c.is_mistake ? "warning" : "neutral"} className="ml-auto">
                    {c.is_mistake ? c.category_label : "Style"}
                  </Badge>
                </div>
                <p className="text-sm text-muted-foreground">{c.explanation}</p>
              </li>
            ))}
          </ol>
        </CardContent>
      )}
    </Card>
  );
}

function VocabularyCard({ writing }: { writing: Writing }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2">Better word choices</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3 sm:grid-cols-2">
        {writing.vocabulary.map((v, i) => (
          <div key={i} className="rounded-lg border border-border p-3 text-sm">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-muted-foreground">{v.original}</span>
              <ArrowRight className="size-3.5 text-muted-foreground" aria-label="try" />
              <span className="font-medium">{v.suggestion}</span>
            </div>
            <p className="mt-1 text-muted-foreground">{v.why}</p>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

function ExercisesCard({ writing }: { writing: Writing }) {
  const solved = writing.exercises.filter((e) => e.solved).length;
  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-3">
          <CardTitle as="h2">Rewriting exercises</CardTitle>
          <span className="text-sm tabular-nums text-muted-foreground">
            {solved} of {writing.exercises.length} done
          </span>
        </div>
        <CardDescription>Each one practises a mistake from your text. Rewrite the sentence correctly.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {writing.exercises.map((ex) => (
          <Exercise key={ex.index} writingId={writing.id} exercise={ex} />
        ))}
      </CardContent>
    </Card>
  );
}

function Exercise({ writingId, exercise }: { writingId: number; exercise: WritingExercise }) {
  const [answer, setAnswer] = useState("");
  const [result, setResult] = useState<ExerciseResult | null>(null);
  const [showAnswer, setShowAnswer] = useState(false);
  const check = useCheckExercise(writingId);
  const inputId = useId();

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    check.mutate({ index: exercise.index, answer }, { onSuccess: setResult });
  };

  return (
    <div className={cn("rounded-lg border p-4", exercise.solved ? "border-success/30" : "border-border")}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-sm font-medium">
            {exercise.index + 1}. {exercise.instruction}
          </div>
          <div className="mt-1 text-[15px] italic text-muted-foreground">“{exercise.sentence}”</div>
        </div>
        {exercise.solved && (
          <Badge variant="success">
            <CheckCircle2 className="mr-1 size-3" /> Done
          </Badge>
        )}
      </div>
      <form onSubmit={onSubmit} className="mt-3 flex flex-col gap-2 sm:flex-row">
        <Label htmlFor={inputId} className="sr-only">
          Your answer to exercise {exercise.index + 1}
        </Label>
        <Input id={inputId} value={answer} maxLength={600} onChange={(e) => setAnswer(e.target.value)} placeholder="Type the corrected sentence" />
        <Button type="submit" variant="secondary" disabled={!answer.trim() || check.isPending}>
          {check.isPending && <Loader2 className="animate-spin" />} Check
        </Button>
      </form>
      {check.error && (
        <Alert tone="error" className="mt-2">
          {(check.error as Error).message}
        </Alert>
      )}
      {result && (
        <div className={cn("mt-3 flex gap-2 rounded-md p-3 text-sm", result.is_correct ? "bg-success-soft" : "bg-warning-soft")} role="status">
          {result.is_correct ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" /> : <XCircle className="mt-0.5 size-4 shrink-0 text-warning" />}
          <div className="flex flex-col gap-1">
            <span>{result.feedback}</span>
            {result.suggestion && <span className="text-muted-foreground">Try: {result.suggestion}</span>}
          </div>
        </div>
      )}
      {(result || exercise.attempts > 0) && !result?.is_correct && (
        <div className="mt-2">
          {showAnswer ? (
            <p className="text-sm">
              <span className="text-muted-foreground">Model answer: </span>
              {exercise.model_answer}
            </p>
          ) : (
            <button type="button" className="text-sm text-primary hover:underline" onClick={() => setShowAnswer(true)}>
              Show the model answer
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function WritingSidebar({ selected, onOpen }: { selected: number | null; onOpen: (id: number) => void }) {
  const [limit, setLimit] = useState(10);
  const q = useWritingList(limit);
  return (
    <aside className="flex flex-col gap-6" aria-label="Your writing">
      {q.data && q.data.repeated_mistakes.length > 0 && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle as="h2" className="text-base">Repeated writing mistakes</CardTitle>
            <CardDescription>Mistake types that showed up in more than one piece of writing.</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="flex flex-col gap-2 text-sm">
              {q.data.repeated_mistakes.map((r) => (
                <li key={r.key} className="flex items-center justify-between gap-2">
                  <span>{r.label}</span>
                  <span className="tabular-nums text-muted-foreground">
                    {r.count}× in {r.submissions} texts
                  </span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle as="h2" className="text-base">Recent writing</CardTitle>
        </CardHeader>
        <CardContent>
          {q.isLoading ? (
            <Loading />
          ) : q.error ? (
            <LoadError error={q.error} />
          ) : q.data!.items.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing checked yet. Your checked texts will appear here.</p>
          ) : (
            <ul className="-mx-2 flex flex-col">
              {q.data!.items.map((w) => (
                <li key={w.id}>
                  <button
                    type="button"
                    onClick={() => onOpen(w.id)}
                    aria-current={selected === w.id ? "true" : undefined}
                    className={cn(
                      "flex w-full flex-col gap-0.5 rounded-md px-2 py-2 text-left text-sm hover:bg-muted",
                      selected === w.id && "bg-primary-soft",
                    )}
                  >
                    <span className="line-clamp-2">{w.preview}</span>
                    <span className="text-xs text-muted-foreground">
                      {KIND_LABEL[w.kind]} · {formatRelativeDay(w.created_at)} ·{" "}
                      {w.mistake_count === 0 ? "no mistakes" : `${w.mistake_count} ${w.mistake_count === 1 ? "mistake" : "mistakes"}`}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {q.data && q.data.total > q.data.items.length && (
            <Button variant="ghost" size="sm" className="mt-2 w-full" onClick={() => setLimit((l) => l + 10)}>
              Show more
            </Button>
          )}
        </CardContent>
      </Card>
    </aside>
  );
}
