import { useState } from "react";
import { ArrowDown, ArrowRight, ArrowUp, Check, Pencil, Wand2 } from "lucide-react";
import { Alert } from "@/components/Alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { usePlanMutations, useSavedResources } from "@/hooks/learningQueries";
import type { LearningCollection, LearningPlan, LearningTopic, OutlineSection } from "@/types/learning";
import { ConfirmButton } from "./ConfirmButton";
import { modulesOf } from "./format";
import { LevelChoice } from "./LevelChoice";
import { PlanSetup } from "./PlanSetup";
import { ProgressLine } from "./ProgressLine";
import { ResourceList } from "./Resources";
import { StatusIcon } from "./TopicList";

const hours = (minutes: number) => (minutes < 60 ? `${minutes} min` : `${(minutes / 60).toFixed(minutes < 600 ? 1 : 0)} hours`);

/** The roadmap: every topic with its goal, difficulty and time, and tools to change the plan. */
export function PlanOverview({
  collection: c,
  plan,
  sections,
  onTopic,
  onSection,
}: {
  collection: LearningCollection;
  plan: LearningPlan;
  sections: OutlineSection[];
  onTopic: (id: number) => void;
  onSection: (id: number) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const { level, order, update, remove } = usePlanMutations(c.id);
  const saved = useSavedResources(c.id);
  const error = level.error ?? order.error ?? update.error ?? remove.error;

  if (replacing) {
    return (
      <div className="flex flex-col gap-4">
        <PlanSetup collection={c} plan={plan} onDone={() => setReplacing(false)} />
        <Button variant="ghost" className="mx-auto" onClick={() => setReplacing(false)}>
          Keep the current plan
        </Button>
      </div>
    );
  }
  const current = plan.topics.find((t) => t.id === plan.current_topic_id);
  const left = plan.topics.filter((t) => t.status !== "completed").reduce((n, t) => n + t.minutes, 0);
  const ids = plan.topics.map((t) => t.id);
  const move = (id: number, by: number) => {
    const i = ids.indexOf(id);
    const next = [...ids];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    order.mutate(next);
  };
  const uncovered = sections.filter((s) => plan.uncovered.includes(s.id));
  const title = new Map(plan.topics.map((t) => [t.id, t.title]));

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5">
      <header className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">Your learning plan</h2>
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" aria-pressed={editing} onClick={() => setEditing(!editing)}>
              {editing ? <Check /> : <Pencil />} {editing ? "Done" : "Edit"}
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setReplacing(true)}>
              <Wand2 /> New plan
            </Button>
          </div>
        </div>
        {plan.goal && <p className="break-words text-sm">Goal: {plan.goal}</p>}
        {plan.origin === "goal" && <p className="text-sm text-muted-foreground">This roadmap comes from the AI's general knowledge, not from your own material.</p>}
        <ProgressLine done={plan.completed} total={plan.topics.length} />
        {left > 0 && <p className="text-sm text-muted-foreground">About {hours(left)} of study left. Times are rough estimates.</p>}
      </header>
      {error && <Alert tone="error">{error.message}</Alert>}
      {current ? (
        <section aria-label="Continue" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/30 bg-primary-soft p-4">
          <div className="min-w-0">
            <div className="text-xs font-medium text-primary">{current.status === "in_progress" ? "Continue with" : "Next topic"}</div>
            <div className="break-words font-semibold">{current.title}</div>
          </div>
          <Button onClick={() => onTopic(current.id)}>
            {current.status === "in_progress" ? "Continue" : "Start"} <ArrowRight />
          </Button>
        </section>
      ) : (
        <Alert tone="success">You completed every topic. Open one to revise it.</Alert>
      )}
      {editing && <LevelChoice value={level.isPending ? level.variables : plan.level} onChange={(l) => level.mutate(l)} disabled={level.isPending} />}
      {modulesOf(plan.topics).map((g) => (
        <section key={g.topics[0].id} aria-label={g.module ?? "Topics"}>
          {g.module && <h3 className="mb-2 break-words text-sm font-semibold">{g.module}</h3>}
          <ol className="divide-y divide-border rounded-xl border border-border bg-surface">
            {g.topics.map((t) => (
              <li key={t.id} className="flex gap-3 p-3.5 text-sm">
                <span className="mt-0.5">
                  <StatusIcon status={t.status} />
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                  {editing ? (
                    <EditTopic
                      topic={t}
                      first={t.id === ids[0]}
                      last={t.id === ids[ids.length - 1]}
                      busy={order.isPending || remove.isPending}
                      onRename={(name) => update.mutate({ id: t.id, title: name })}
                      onMove={(by) => move(t.id, by)}
                      onRemove={() => remove.mutate(t.id)}
                    />
                  ) : (
                    <button type="button" className="self-start break-words text-left font-medium hover:text-primary" onClick={() => onTopic(t.id)}>
                      {t.title}
                    </button>
                  )}
                  {t.objective && <p className="break-words text-muted-foreground">{t.objective}</p>}
                  {t.points.length > 0 && <p className="break-words text-muted-foreground">Covers: {t.points.join(", ")}</p>}
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    <span>About {t.minutes} min</span>
                    {t.difficulty && <span className="capitalize">{t.difficulty}</span>}
                    {t.status !== "not_started" && t.review_due_at && new Date(t.review_due_at) <= new Date() && <Badge variant="primary">Time to revise</Badge>}
                    {t.parts > 1 && <span>{t.parts} parts</span>}
                    {t.source_updated && <Badge variant="warning">Material updated</Badge>}
                    {t.parts === 0 && <Badge variant="warning">Text no longer available</Badge>}
                  </div>
                  {t.prerequisites.length > 0 && (
                    <p className="break-words text-xs text-muted-foreground">First: {t.prerequisites.map((p) => title.get(p)).filter(Boolean).join(", ")}</p>
                  )}
                  {t.completion && <p className="break-words text-xs text-muted-foreground">Done when: {t.completion}</p>}
                </div>
              </li>
            ))}
          </ol>
        </section>
      ))}
      {uncovered.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-muted-foreground">
            {uncovered.length} {uncovered.length === 1 ? "section is" : "sections are"} not in the plan
          </summary>
          <p className="mt-2 text-muted-foreground">Open one and choose “Teach me this” to add it.</p>
          <ul className="mt-2 flex flex-col gap-1">
            {uncovered.slice(0, 100).map((s) => (
              <li key={s.id}>
                <button type="button" className="break-words text-left text-primary hover:underline" onClick={() => onSection(s.id)}>
                  {s.title}
                </button>
              </li>
            ))}
            {uncovered.length > 100 && <li className="text-muted-foreground">and {uncovered.length - 100} more in the outline</li>}
          </ul>
        </details>
      )}
      {saved.data && saved.data.items.length > 0 && (
        <section aria-labelledby="saved-resources" className="flex flex-col gap-2">
          <h3 id="saved-resources" className="text-sm font-semibold">
            Saved web resources
          </h3>
          <ResourceList items={saved.data.items} showTopic />
        </section>
      )}
    </div>
  );
}

function EditTopic({
  topic: t,
  first,
  last,
  busy,
  onRename,
  onMove,
  onRemove,
}: {
  topic: LearningTopic;
  first: boolean;
  last: boolean;
  busy: boolean;
  onRename: (title: string) => void;
  onMove: (by: number) => void;
  onRemove: () => void;
}) {
  const [name, setName] = useState(t.title);
  const save = () => {
    if (name.trim() && name.trim() !== t.title) onRename(name.trim());
    else setName(t.title);
  };
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Input
        aria-label={`Name of ${t.title}`}
        value={name}
        maxLength={300}
        onChange={(e) => setName(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        className="min-w-32 flex-1"
      />
      <Button size="icon" variant="ghost" aria-label={`Move ${t.title} up`} disabled={first || busy} onClick={() => onMove(-1)}>
        <ArrowUp />
      </Button>
      <Button size="icon" variant="ghost" aria-label={`Move ${t.title} down`} disabled={last || busy} onClick={() => onMove(1)}>
        <ArrowDown />
      </Button>
      <ConfirmButton label={`Remove ${t.title}`} question="Remove from the plan?" pending={busy} onConfirm={onRemove} />
    </div>
  );
}
