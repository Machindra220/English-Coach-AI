import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Plus, Target } from "lucide-react";
import { Alert } from "@/components/Alert";
import { GoalCard } from "@/components/goals/GoalCard";
import { GoalEditor } from "@/components/goals/GoalEditor";
import { toInput } from "@/components/goals/labels";
import { StudioTabs } from "@/components/learning/StudioTabs";
import { PageContainer, PageHeader } from "@/components/PageHeader";
import { LoadError, Loading } from "@/components/QueryState";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useGoalMutations, useGoals } from "@/hooks/analyticsQueries";
import type { LearningGoal } from "@/types/analytics";

/** Optional goals. Progress is counted from saved results; missing a day has no consequence. */
export function LearningGoalsPage() {
  const [params, setParams] = useSearchParams();
  const [editing, setEditing] = useState<LearningGoal | null>(null);
  const { data, error } = useGoals();
  const { save, status, remove } = useGoalMutations();
  const adding = params.get("new") === "1";
  const open = adding || editing !== null;
  const close = () => {
    setEditing(null);
    if (adding) setParams({}, { replace: true });
  };
  const add = () => {
    setEditing(null);
    setParams({ new: "1" }, { replace: true });
  };
  const problem = status.error ?? remove.error ?? (open ? null : save.error);
  const items = data?.items ?? [];
  const cards = (list: LearningGoal[]) => (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      {list.map((g) => (
        <GoalCard
          key={g.id}
          goal={g}
          busy={status.isPending || remove.isPending || save.isPending}
          onEdit={() => {
            if (adding) setParams({}, { replace: true });
            setEditing(g);
            document.querySelector("main")?.scrollTo?.({ top: 0 });
          }}
          onStatus={(s) => status.mutate({ id: g.id, status: s })}
          onDelete={() => remove.mutate(g.id)}
          onTarget={(target) => save.mutate({ id: g.id, data: { ...toInput(g), target } })}
        />
      ))}
    </div>
  );
  const finished = items.filter((g) => g.status === "finished");
  return (
    <PageContainer wide>
      <PageHeader
        title="Learning goals"
        description="Optional targets that fit your days. A missed day changes nothing about what you have learned."
        actions={
          !open && (
            <Button onClick={add}>
              <Plus /> New goal
            </Button>
          )
        }
      />
      <StudioTabs />
      <div className="flex flex-col gap-6">
        {open && <GoalEditor key={editing?.id ?? "new"} goal={editing} onClose={close} />}
        {problem && <Alert tone="error">{problem.message}</Alert>}
        {error ? (
          <LoadError error={error} />
        ) : !data ? (
          <Loading />
        ) : items.length === 0 ? (
          !open && (
            <Card className="flex flex-col items-center gap-3 px-6 py-14 text-center">
              <Target className="size-8 text-muted-foreground" aria-hidden />
              <div className="text-sm font-medium">No goal yet</div>
              <p className="max-w-md text-sm text-muted-foreground">Start small, for example 20 minutes a day, or choose topics and a date. You can change a goal at any time.</p>
            </Card>
          )
        ) : (
          cards(items.filter((g) => g.status === "active"))
        )}
        {finished.length > 0 && (
          <details>
            <summary className="mb-3 cursor-pointer text-sm font-medium">Finished goals ({finished.length})</summary>
            {cards(finished)}
          </details>
        )}
      </div>
    </PageContainer>
  );
}
