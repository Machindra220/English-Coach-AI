import { useEffect, useRef } from "react";
import { CheckCircle2, Circle, CircleDot } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { LearningPlan, LearningTopic } from "@/types/learning";
import { modulesOf } from "./format";
import { ProgressLine } from "./ProgressLine";

const STATUS = {
  not_started: { Icon: Circle, cls: "text-muted-foreground", label: "Not started" },
  in_progress: { Icon: CircleDot, cls: "text-primary", label: "In progress" },
  completed: { Icon: CheckCircle2, cls: "text-success", label: "Completed" },
};

export function StatusIcon({ status }: { status: LearningTopic["status"] }) {
  const { Icon, cls, label } = STATUS[status];
  return <Icon className={cn("size-4 shrink-0", cls)} role="img" aria-label={label} />;
}

/** The plan in the left panel. */
export function TopicList({ plan, current, onSelect, onOverview }: { plan: LearningPlan; current: number | null; onSelect: (id: number) => void; onOverview: () => void }) {
  const active = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    active.current?.scrollIntoView?.({ block: "nearest" });
  }, [current]);
  if (plan.topics.length === 0) {
    return (
      <div className="flex flex-col items-start gap-3 p-1 text-sm text-muted-foreground">
        <p>No learning plan yet.</p>
        <Button size="sm" onClick={onOverview}>
          Make a plan
        </Button>
      </div>
    );
  }
  return (
    <nav aria-label="Learning plan" className="flex flex-col gap-3">
      <ProgressLine done={plan.completed} total={plan.topics.length} />
      <Button size="sm" variant="secondary" aria-current={current === null ? "page" : undefined} onClick={onOverview}>
        Plan overview
      </Button>
      {modulesOf(plan.topics).map((g) => (
        <div key={g.topics[0].id}>
          {g.module && <div className="break-words px-2 pb-1 text-xs font-medium text-muted-foreground">{g.module}</div>}
          <ul className="flex flex-col gap-0.5">
            {g.topics.map((t) => (
              <li key={t.id}>
                <button
                  type="button"
                  ref={t.id === current ? active : undefined}
                  aria-current={t.id === current ? "true" : undefined}
                  onClick={() => onSelect(t.id)}
                  className={cn(
                    "flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left text-sm",
                    t.id === current ? "bg-primary-soft font-medium text-primary" : "text-foreground/80 hover:bg-muted hover:text-foreground",
                  )}
                >
                  <span className="mt-0.5">
                    <StatusIcon status={t.status} />
                  </span>
                  <span className="min-w-0 break-words">{t.title}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}
