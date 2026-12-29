import { Link } from "react-router-dom";
import { Check, Pencil } from "lucide-react";
import { shortDate } from "@/components/charts/chartTheme";
import { actionLabel, actionLink, dateText, plural } from "@/components/learning/actions";
import { ConfirmButton } from "@/components/learning/ConfirmButton";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import type { LearningGoal } from "@/types/analytics";
import { ACTIVITIES, METRICS, targetText } from "./labels";
import { Progress } from "./Progress";

export function GoalCard({
  goal: g,
  busy,
  onEdit,
  onStatus,
  onDelete,
  onTarget,
}: {
  goal: LearningGoal;
  busy: boolean;
  onEdit: () => void;
  onStatus: (status: LearningGoal["status"]) => void;
  onDelete: () => void;
  onTarget: (target: number) => void;
}) {
  const active = g.status === "active";
  return (
    <Card className="flex flex-col gap-4 p-5 text-sm" role="article" aria-label={g.title}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="break-words text-base font-semibold">{g.title}</h2>
          <p className="break-words text-xs text-muted-foreground">
            {[
              targetText(g), g.collection_title, g.target_date && `until ${dateText(g.target_date)}`, g.activity && `prefers: ${ACTIVITIES[g.activity].toLowerCase()}`,
              g.finished_day && `finished ${dateText(g.finished_day)}`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        {!active && <Badge variant="success">Finished</Badge>}
      </div>
      <p>{g.message}</p>
      {g.metric && g.target !== null && active && (
        <div>
          <div className="mb-1 flex justify-between gap-2">
            <span>{g.period === "day" ? "Today" : "This week"}</span>
            <span className="tabular-nums text-muted-foreground">
              {g.value} of {plural(g.target, METRICS[g.metric].one, METRICS[g.metric].many)}
            </span>
          </div>
          <Progress label={g.period === "day" ? "Today" : "This week"} value={g.value ?? 0} max={g.target} />
        </div>
      )}
      {g.history.length > 0 && g.metric && (
        <div>
          <div className="mb-1 text-muted-foreground">
            Reached {g.period === "week" ? "in" : "on"} {g.periods_reached} of {plural(g.periods_finished, g.period!)} so far
            {g.periods_finished > g.history.length && `, the last ${g.history.length} are shown`}
          </div>
          <ul className="flex flex-wrap gap-1.5">
            {g.history.map((p) => {
              const text = `${g.period === "week" ? "Week of " : ""}${shortDate(p.start)}: ${plural(p.value, METRICS[g.metric!].one, METRICS[g.metric!].many)}${p.reached ? ", reached" : ""}`;
              return (
                <li key={p.start} title={text} className={cn("flex h-9 min-w-11 flex-col items-center justify-center rounded-md px-1 text-xs tabular-nums", p.reached ? "bg-success-soft text-success" : "bg-muted text-muted-foreground")}>
                  <span className="sr-only">{text}</span>
                  <span aria-hidden>{p.reached ? <Check className="size-3.5" /> : p.value}</span>
                  <span aria-hidden className="text-[10px] leading-none">
                    {shortDate(p.start)}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {g.topics_total > 0 && (
        <div>
          <div className="mb-1 flex justify-between gap-2">
            <span>Topics</span>
            <span className="tabular-nums text-muted-foreground">
              {g.topics_completed} of {g.topics_total} completed
            </span>
          </div>
          <Progress label="Topics" value={g.topics_completed} max={g.topics_total} />
          {active && g.topics_left.length > 0 && (
            <details className="mt-2">
              <summary className="cursor-pointer text-muted-foreground">Still to do</summary>
              <ul className="mt-1 list-disc pl-5">
                {g.topics_left.map((t) => (
                  <li key={t.id} className="break-words">
                    <Link className="hover:underline" to={actionLink({ action: "study", collection_id: g.collection_id!, topic_id: t.id })}>
                      {t.title}
                    </Link>
                  </li>
                ))}
              </ul>
              {g.topics_total - g.topics_completed > g.topics_left.length && <p className="text-muted-foreground">and {g.topics_total - g.topics_completed - g.topics_left.length} more</p>}
            </details>
          )}
        </div>
      )}
      {g.topics_missing > 0 && <p className="text-muted-foreground">{plural(g.topics_missing, "chosen topic is", "chosen topics are")} no longer in your plan and not counted.</p>}
      <div className="mt-auto flex flex-wrap items-center gap-2">
        {g.next_step && (
          <Button asChild size="sm">
            <Link to={actionLink(g.next_step)}>
              {actionLabel(g.next_step)}: <span className="max-w-48 truncate">{g.next_step.topic}</span>
            </Link>
          </Button>
        )}
        {g.suggested_target !== null && (
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => onTarget(g.suggested_target!)}>
            Change to {targetText({ ...g, target: g.suggested_target })}
          </Button>
        )}
        {active && (
          <Button size="sm" variant="secondary" disabled={busy} onClick={onEdit} aria-label={`Edit ${g.title}`}>
            <Pencil /> Edit
          </Button>
        )}
        <Button size="sm" variant="secondary" disabled={busy} onClick={() => onStatus(active ? "finished" : "active")}>
          {active ? "Finish goal" : "Open again"}
        </Button>
        <ConfirmButton label={`Delete ${g.title}`} question="Delete this goal? Your results stay." pending={busy} onConfirm={onDelete} />
      </div>
    </Card>
  );
}
