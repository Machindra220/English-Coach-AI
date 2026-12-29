import { useState, type FormEvent } from "react";
import { Alert } from "@/components/Alert";
import { FIELD, isoDay } from "@/components/journal/fields";
import { Loading } from "@/components/QueryState";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useGoalMutations } from "@/hooks/analyticsQueries";
import { useCollections, usePlan } from "@/hooks/learningQueries";
import type { GoalActivity, GoalIn, GoalMetric, LearningGoal } from "@/types/analytics";
import type { LearningCollection } from "@/types/learning";
import { ACTIVITIES, METRICS, toInput } from "./labels";

const EMPTY: GoalIn = { title: "", period: "day", metric: "minutes", target: 20, collection_id: null, topic_scope: "none", topic_ids: [], target_date: null, activity: null };
const EXAMPLES: { label: string; values: Partial<GoalIn> }[] = [
  { label: "20 minutes every day", values: {} },
  { label: "One topic a day", values: { metric: "topics", target: 1 } },
  { label: "Explain three topics a week", values: { period: "week", metric: "explanations", target: 3, activity: "explain" } },
];
const select = `${FIELD} h-9`;

export function GoalEditor({ goal, onClose }: { goal: LearningGoal | null; onClose: () => void }) {
  const [v, setV] = useState<GoalIn>(goal ? toInput(goal) : EMPTY);
  const [regular, setRegular] = useState(goal ? goal.target !== null : true);
  const [amount, setAmount] = useState(String((goal ? goal.target : EMPTY.target) ?? 20));
  const { save } = useGoalMutations();
  const collections = useCollections().data?.items ?? [];
  const course = collections.find((c) => c.id === v.collection_id);
  const set = (change: Partial<GoalIn>) => setV((old) => ({ ...old, ...change }));
  const target = Number(amount);
  const problem = !v.title.trim()
    ? "Give the goal a name."
    : regular && !(Number.isInteger(target) && target >= 1)
      ? "Write a whole number for the target."
      : !regular && v.topic_scope === "none"
        ? "Set a daily or weekly target, choose topics, or both."
        : v.topic_scope === "chosen" && v.topic_ids.length === 0
          ? "Choose at least one topic."
          : null;
  const [tried, setTried] = useState(false);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (problem || save.isPending) return;
    const data: GoalIn = regular ? { ...v, period: v.period ?? "day", metric: v.metric ?? "minutes", target } : { ...v, period: null, metric: null, target: null };
    save.mutate({ id: goal?.id, data }, { onSuccess: onClose });
  };
  return (
    <Card className="p-5">
      <form onSubmit={submit} className="flex flex-col gap-5 text-sm" aria-label={goal ? "Edit goal" : "New goal"}>
        <h2 className="text-base font-semibold">{goal ? "Edit goal" : "New goal"}</h2>
        {!goal && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-muted-foreground">Examples:</span>
            {EXAMPLES.map((x) => (
              <Button
                key={x.label}
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => {
                  const next = { ...EMPTY, collection_id: v.collection_id, topic_scope: v.topic_scope, topic_ids: v.topic_ids, target_date: v.target_date, ...x.values, title: x.label };
                  setV(next);
                  setAmount(String(next.target));
                  setRegular(true);
                }}
              >
                {x.label}
              </Button>
            ))}
          </div>
        )}
        <label className="flex flex-col gap-1.5">
          <span className="font-medium">Name</span>
          <Input value={v.title} maxLength={200} autoFocus onChange={(e) => set({ title: e.target.value })} placeholder="For example: Kubernetes basics in 30 days" />
        </label>
        <fieldset className="flex flex-col gap-3">
          <label className="flex items-center gap-2 font-medium">
            <input type="checkbox" className="size-4 accent-primary" checked={regular} onChange={(e) => setRegular(e.target.checked)} />
            Regular target
          </label>
          {regular && (
            <div className="flex flex-wrap items-center gap-2 pl-6">
              <Input type="number" min={1} max={6720} className="w-24" aria-label="Amount" value={amount} onChange={(e) => setAmount(e.target.value)} />
              <select className={`${select} w-auto!`} aria-label="What to count" value={v.metric ?? "minutes"} onChange={(e) => set({ metric: e.target.value as GoalMetric })}>
                {Object.entries(METRICS).map(([key, m]) => (
                  <option key={key} value={key}>
                    {m.label}
                  </option>
                ))}
              </select>
              <select className={`${select} w-auto!`} aria-label="How often" value={v.period ?? "day"} onChange={(e) => set({ period: e.target.value as "day" | "week" })}>
                <option value="day">every day</option>
                <option value="week">every week</option>
              </select>
            </div>
          )}
        </fieldset>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="flex min-w-0 flex-col gap-1.5">
            <span className="font-medium">Course</span>
            <select className={select} value={v.collection_id ?? ""} onChange={(e) => set({ collection_id: Number(e.target.value) || null, topic_scope: "none", topic_ids: [] })}>
              <option value="">All courses</option>
              {collections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          </label>
          <label className="flex min-w-0 flex-col gap-1.5">
            <span className="font-medium">How do you like to learn? (optional)</span>
            <select className={select} value={v.activity ?? ""} onChange={(e) => set({ activity: (e.target.value || null) as GoalActivity | null })}>
              <option value="">No preference</option>
              {Object.entries(ACTIVITIES).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>
        {course && (
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1.5 font-medium">Topics to complete</legend>
            {(
              [
                ["none", "No topics, only the regular target"],
                ["all", "The whole course"],
                ["chosen", "Topics I choose"],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="flex items-center gap-2">
                <input type="radio" name="scope" className="size-4 accent-primary" checked={v.topic_scope === key} onChange={() => set({ topic_scope: key })} />
                {label}
              </label>
            ))}
            {v.topic_scope === "chosen" && <TopicChoice course={course} chosen={v.topic_ids} onChange={(topic_ids) => set({ topic_ids })} />}
          </fieldset>
        )}
        {v.topic_scope !== "none" && (
          <label className="flex max-w-60 flex-col gap-1.5">
            <span className="font-medium">Complete them by (optional)</span>
            <Input type="date" min={goal?.target_date && goal.target_date < isoDay() ? undefined : isoDay()} value={v.target_date ?? ""} onChange={(e) => set({ target_date: e.target.value || null })} />
          </label>
        )}
        {(save.error || (tried && problem)) && <Alert tone="error">{problem && tried ? problem : save.error?.message}</Alert>}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={save.isPending}>
            {save.isPending ? "Saving…" : "Save goal"}
          </Button>
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Card>
  );
}

function TopicChoice({ course, chosen, onChange }: { course: LearningCollection; chosen: number[]; onChange: (ids: number[]) => void }) {
  const { data, error } = usePlan(course);
  if (error) return <Alert tone="error">{error.message}</Alert>;
  if (!data || data.collection_id !== course.id) return <Loading />;
  if (data.topics.length === 0) return <p className="text-muted-foreground">This course has no topics yet. Make a learning plan for it first.</p>;
  return (
    <ul className="max-h-60 overflow-auto rounded-lg border border-border p-3">
      {data.topics.map((t) => (
        <li key={t.id}>
          <label className="flex items-start gap-2 py-1">
            <input
              type="checkbox"
              className="mt-0.5 size-4 shrink-0 accent-primary"
              checked={chosen.includes(t.id)}
              onChange={(e) => onChange(e.target.checked ? [...chosen, t.id] : chosen.filter((i) => i !== t.id))}
            />
            <span className="min-w-0 break-words">
              {t.title}
              {t.status === "completed" && <span className="text-muted-foreground"> (completed)</span>}
            </span>
          </label>
        </li>
      ))}
    </ul>
  );
}
