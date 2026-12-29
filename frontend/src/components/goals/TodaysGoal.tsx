import { Link } from "react-router-dom";
import { ArrowRight, Target } from "lucide-react";
import { actionLabel, actionLink } from "@/components/learning/actions";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useGoals } from "@/hooks/analyticsQueries";
import { targetText } from "./labels";
import { Progress } from "./Progress";

/** The daily goal first, else the weekly one, else topics with a date. */
export function TodaysGoal() {
  const { data } = useGoals();
  if (!data) return null;
  const active = data.items.filter((g) => g.status === "active");
  const goal = active.find((g) => g.period === "day") ?? active.find((g) => g.period === "week") ?? active[0];
  if (!goal) {
    return (
      <Card className="flex flex-wrap items-center justify-between gap-4 p-5 text-sm">
        <div className="flex items-center gap-3">
          <Target className="size-5 shrink-0 text-muted-foreground" aria-hidden />A small daily or weekly goal helps you keep going. It is optional.
        </div>
        <Button asChild variant="secondary">
          <Link to="/learning/goals?new=1">Set a goal</Link>
        </Button>
      </Card>
    );
  }
  return (
    <Card className="flex flex-wrap items-center justify-between gap-4 p-5">
      <div className="min-w-0 flex-1 basis-64">
        <div className="text-xs font-medium text-muted-foreground">{goal.period === "day" ? "Today's goal" : goal.period === "week" ? "This week's goal" : "Your goal"}</div>
        <Link to="/learning/goals" className="mt-1 block break-words font-semibold hover:underline">
          {goal.title}
        </Link>
        <p className="mb-2 text-sm text-muted-foreground">
          {goal.target !== null ? `${goal.value} of ${targetText(goal)}. ` : `${goal.topics_completed} of ${goal.topics_total} topics completed. `}
          {goal.message}
        </p>
        <Progress label={goal.title} value={goal.target !== null ? (goal.value ?? 0) : goal.topics_completed} max={goal.target ?? goal.topics_total} />
      </div>
      {goal.next_step && (
        <Button asChild variant="secondary">
          <Link to={actionLink(goal.next_step)}>
            {actionLabel(goal.next_step)} <ArrowRight />
          </Link>
        </Button>
      )}
    </Card>
  );
}
