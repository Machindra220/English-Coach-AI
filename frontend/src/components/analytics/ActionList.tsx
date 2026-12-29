import { Link } from "react-router-dom";
import { actionLabel, actionLink } from "@/components/learning/actions";
import { Button } from "@/components/ui/button";
import type { ActionTarget, LearningGap, LearningRecommendation } from "@/types/analytics";

function ActionButton({ to: a }: { to: ActionTarget }) {
  return (
    <Button asChild size="sm" variant="secondary" className="shrink-0">
      <Link to={actionLink(a)} aria-label={`${actionLabel(a)}: ${a.topic}`}>
        {actionLabel(a)}
      </Link>
    </Button>
  );
}

const TITLES: Record<LearningRecommendation["kind"], string> = {
  next: "Study next", prerequisite: "Study first", revise: "Revise", explain: "Explain in your own words", practise: "Practise", task: "Try it yourself",
};

export function Recommendations({ items }: { items: LearningRecommendation[] }) {
  return (
    <ul className="divide-y divide-border text-sm">
      {items.map((r) => (
        <li key={r.kind} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
          <div className="min-w-0 flex-1 basis-60">
            <div className="text-xs text-muted-foreground">{TITLES[r.kind]}</div>
            <div className="break-words font-medium">{r.topic}</div>
            <p className="break-words text-muted-foreground">{r.reason}</p>
          </div>
          <ActionButton to={r} />
        </li>
      ))}
    </ul>
  );
}

export function Gaps({ items }: { items: LearningGap[] }) {
  return (
    <ul className="divide-y divide-border text-sm">
      {items.map((g) => (
        <li key={g.about_id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
          <div className="min-w-0 flex-1 basis-60">
            <div className="break-words font-medium">{g.about}</div>
            <ul className="list-disc pl-5 text-muted-foreground">
              {g.reasons.map((r) => (
                <li key={r} className="break-words">
                  {r}
                </li>
              ))}
            </ul>
            <p className="mt-1 break-words">{g.advice}</p>
          </div>
          <ActionButton to={g} />
        </li>
      ))}
    </ul>
  );
}
