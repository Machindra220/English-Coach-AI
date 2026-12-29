import { useState, type FormEvent } from "react";
import { Check, Lightbulb, Loader2, Minus, X } from "lucide-react";
import { Alert } from "@/components/Alert";
import { LoadError, Loading } from "@/components/QueryState";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useCreateTask, useTaskMutations, useTasks } from "@/hooks/practiceQueries";
import type { HandsOnTask, LearningCollection, LearningTopic, WorkReview } from "@/types/learning";
import { ConsentStep } from "./AskPanel";
import { ConfirmButton } from "./ConfirmButton";
import { Markdown } from "./Markdown";

/** Hands-on tasks with a mentor: hints first, review of the work, and the solution only on request. */
export function TasksView({ collection: c, topic: t }: { collection: LearningCollection; topic: LearningTopic }) {
  const { data, error } = useTasks(t.id);
  const create = useCreateTask(t.id);
  const [wish, setWish] = useState("");
  if (error) return <LoadError error={error} />;
  if (!data) return <Loading />;
  if (!c.consent.given && data.items.length === 0) return <ConsentStep collection={c} title="Hands-on tasks with AI" />;
  const make = (size: "exercise" | "project") => create.mutate({ size, wish: wish.trim() || undefined }, { onSuccess: () => setWish("") });
  return (
    <div className="flex flex-col gap-5 text-sm">
      {c.consent.given && (
        <section aria-label="New task" className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-5">
          <p className="text-muted-foreground">The mentor writes a practical task for this topic, gives hints when you ask and reviews your work. You work on your own computer.</p>
          <Input aria-label="Wish for the task (optional)" value={wish} maxLength={300} onChange={(e) => setWish(e.target.value)} placeholder="Optional: use Python, no cloud account…" />
          {create.isError && <Alert tone="error">{create.error.message}</Alert>}
          <div className="flex flex-wrap gap-2">
            <Button disabled={create.isPending || t.parts === 0} onClick={() => make("exercise")}>
              {create.isPending && create.variables.size === "exercise" && <Loader2 className="animate-spin" />} Short exercise
            </Button>
            <Button variant="secondary" disabled={create.isPending || t.parts === 0} onClick={() => make("project")}>
              {create.isPending && create.variables.size === "project" && <Loader2 className="animate-spin" />} Small project
            </Button>
          </div>
        </section>
      )}
      {data.items.map((task, i) => (
        <Task key={task.id} task={task} topicId={t.id} open={i === 0} canAsk={c.consent.given} />
      ))}
    </div>
  );
}

function Task({ task: t, topicId, open, canAsk }: { task: HandsOnTask; topicId: number; open: boolean; canAsk: boolean }) {
  const { hint, solution, review, update, remove } = useTaskMutations(topicId, t.id);
  const [work, setWork] = useState(t.submission ?? "");
  const [deep, setDeep] = useState(false);
  const [asking, setAsking] = useState(false);
  const error = hint.error ?? solution.error ?? review.error ?? update.error ?? remove.error;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (work.trim()) review.mutate({ submission: work, deep });
  };
  return (
    <details open={open} className="rounded-xl border border-border bg-surface">
      <summary className="cursor-pointer p-5 font-semibold">
        <span className="break-words">{t.title}</span>
        <Badge className="ml-2">{t.size === "project" ? "Project" : "Exercise"}</Badge>
        {t.done && (
          <Badge variant="success" className="ml-2">
            Done
          </Badge>
        )}
      </summary>
      <div className="flex flex-col gap-5 px-5 pb-5">
        <Markdown text={t.description} />
        {t.outcome && (
          <div>
            <h4 className="mb-1 font-medium">Expected outcome</h4>
            <Markdown text={t.outcome} />
          </div>
        )}
        <Items title="Steps" items={t.steps} ordered />
        <Items title="Your work is good when" items={t.criteria} />
        <div className="flex flex-col gap-2">
          {t.hints.map((h, i) => (
            <div key={i} className="flex gap-2 rounded-lg bg-primary-soft p-3">
              <Lightbulb className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
              <Markdown text={h} />
            </div>
          ))}
          {t.hints.length < t.hint_count && (
            <Button size="sm" variant="secondary" className="self-start" disabled={hint.isPending} onClick={() => hint.mutate()}>
              <Lightbulb /> Give me a hint ({t.hint_count - t.hints.length} left)
            </Button>
          )}
        </div>
        <form onSubmit={submit} className="flex flex-col gap-2">
          <label htmlFor={`work-${t.id}`} className="font-medium">
            Your work
          </label>
          <textarea
            id={`work-${t.id}`}
            rows={8}
            maxLength={20_000}
            value={work}
            onChange={(e) => setWork(e.target.value)}
            onBlur={() => work !== (t.submission ?? "") && !review.isPending && update.mutate({ submission: work })}
            placeholder="Paste your code, configuration or answer here"
            spellCheck={false}
            className="w-full resize-y rounded-md border border-border bg-surface px-3 py-2 font-mono text-[13px] shadow-sm placeholder:font-sans placeholder:text-muted-foreground"
          />
          <p className="text-xs text-muted-foreground">The mentor reads your work and doesn't run it. Remove passwords and private data first.</p>
          {canAsk && (
            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit" disabled={review.isPending || !work.trim()}>
                {review.isPending && <Loader2 className="animate-spin" />} {review.isPending ? "Reading your work…" : "Review my work"}
              </Button>
              <label className="flex items-center gap-1.5 text-xs" title="Uses the analysis model from Settings">
                <input type="checkbox" className="size-3.5 accent-primary" checked={deep} onChange={(e) => setDeep(e.target.checked)} />
                Thorough review (costs more)
              </label>
            </div>
          )}
        </form>
        {error && <Alert tone="error">{error.message}</Alert>}
        {t.reviews[0] && <Review review={t.reviews[0]} />}
        {t.solution ? (
          <details>
            <summary className="cursor-pointer font-medium">Solution</summary>
            <Markdown text={t.solution} className="mt-2" />
          </details>
        ) : (
          canAsk &&
          (asking ? (
            <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Show the solution?">
              You learn more by trying first. Show it anyway?
              <Button size="sm" variant="secondary" disabled={solution.isPending} onClick={() => solution.mutate(undefined, { onSettled: () => setAsking(false) })}>
                {solution.isPending && <Loader2 className="animate-spin" />} Show the solution
              </Button>
              <Button size="sm" variant="ghost" disabled={solution.isPending} onClick={() => setAsking(false)}>
                Keep trying
              </Button>
            </div>
          ) : (
            <Button size="sm" variant="ghost" className="self-start" onClick={() => setAsking(true)}>
              Show the solution
            </Button>
          ))
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
          <Button size="sm" variant={t.done ? "secondary" : "default"} disabled={update.isPending} onClick={() => update.mutate({ done: !t.done })}>
            {t.done ? "Open again" : "Mark as done"}
          </Button>
          <ConfirmButton label={`Delete ${t.title}`} question="Delete this task and your work?" pending={remove.isPending} onConfirm={() => remove.mutate()} />
        </div>
      </div>
    </details>
  );
}

function Items({ title, items, ordered }: { title: string; items: string[]; ordered?: boolean }) {
  if (items.length === 0) return null;
  const List = ordered ? "ol" : "ul";
  return (
    <div>
      <h4 className="mb-1 font-medium">{title}</h4>
      <List className={`flex flex-col gap-1 pl-5 ${ordered ? "list-decimal" : "list-disc"}`}>
        {items.map((x, i) => (
          <li key={i}>
            <Markdown text={x} />
          </li>
        ))}
      </List>
    </div>
  );
}

const VERDICT = {
  yes: { Icon: Check, cls: "text-success", label: "Done" },
  partly: { Icon: Minus, cls: "text-warning", label: "Partly" },
  no: { Icon: X, cls: "text-danger", label: "Missing" },
};

function Review({ review: r }: { review: WorkReview }) {
  return (
    <section aria-label="Review of your work" className="flex flex-col gap-4 rounded-lg border border-border p-4">
      <h4 className="font-semibold">Review of your work</h4>
      <ul className="flex flex-col gap-2">
        {r.criteria.map((x, i) => {
          const { Icon, cls, label } = VERDICT[x.result];
          return (
            <li key={i} className="flex gap-2">
              <Icon className={`mt-0.5 size-4 shrink-0 ${cls}`} aria-label={label} />
              <div className="min-w-0 break-words">
                {x.text}
                {x.note && <div className="text-muted-foreground">{x.note}</div>}
              </div>
            </li>
          );
        })}
      </ul>
      <Items title="Done well" items={r.good} />
      {r.improve.length > 0 && (
        <div>
          <h4 className="mb-1 font-medium">To improve</h4>
          <ol className="flex list-decimal flex-col gap-3 pl-5">
            {r.improve.map((x, i) => (
              <li key={i} className="break-words">
                <Markdown text={x.issue} />
                {x.why && <Markdown text={x.why} className="text-muted-foreground" />}
                {x.hint && <Markdown text={`**Hint:** ${x.hint}`} />}
              </li>
            ))}
          </ol>
        </div>
      )}
      {r.next && <p className="break-words">Next: {r.next}</p>}
      <p className="text-xs text-muted-foreground">An AI review can be wrong. It read your work and didn't run it. {r.model}</p>
    </section>
  );
}
