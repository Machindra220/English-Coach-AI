import { useState } from "react";
import { BookOpen, ListTree, Loader2, Sparkles } from "lucide-react";
import { Alert } from "@/components/Alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { usePlanMutations } from "@/hooks/learningQueries";
import type { LearningCollection, LearningPlan, Level } from "@/types/learning";
import { ConsentStep } from "./AskPanel";
import { LevelChoice } from "./LevelChoice";

/** The start screen of a collection, and the form for replacing a plan. */
export function PlanSetup({ collection: c, plan, onDone, onRead }: { collection: LearningCollection; plan: LearningPlan; onDone: () => void; onRead?: () => void }) {
  const [level, setLevel] = useState<Level>(plan.level);
  const [goal, setGoal] = useState(plan.goal ?? "");
  const [wantsAi, setWantsAi] = useState(false);
  const { create } = usePlanMutations(c.id);
  // Without material the plan is a roadmap for a goal, from general knowledge.
  const forGoal = c.section_count === 0;
  const make = (method: "ai" | "outline" | "goal") => create.mutate({ method, level, goal: goal.trim() || undefined }, { onSuccess: onDone });
  const replacing = plan.topics.length > 0;

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5">
      <div>
        <h2 className="text-lg font-semibold">{replacing ? "Make a new plan" : "How do you want to learn this?"}</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {replacing && forGoal
            ? "Topics you started or completed stay. The others are replaced by new ones that fit your goal and level."
            : replacing
              ? "The new plan replaces the list of topics. Your progress moves to the topics that teach the same sections; a finished topic that is joined with new sections shows as in progress. Lessons that were already written are kept."
              : "Start with a learning plan and get taught topic by topic, or simply read and ask questions. You can switch at any time."}
        </p>
      </div>
      <LevelChoice value={level} onChange={setLevel} />
      <label className="flex flex-col gap-1.5 text-sm">
        <span className="font-medium">
          Your goal {!forGoal && <span className="font-normal text-muted-foreground">(optional)</span>}
        </span>
        <Input value={goal} maxLength={300} onChange={(e) => setGoal(e.target.value)} placeholder="For example: run my first cluster at work" />
      </label>
      {create.isError && (
        <Alert tone="error" title="No plan yet">
          {create.error.message}
        </Alert>
      )}
      {wantsAi && !c.consent.given ? (
        <ConsentStep collection={c} title="Plan with AI" />
      ) : forGoal ? (
        <Button className="self-start" disabled={create.isPending || !goal.trim()} onClick={() => (c.consent.given ? make("goal") : setWantsAi(true))}>
          {create.isPending && <Loader2 className="animate-spin" />} Make my roadmap
        </Button>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          <Way
            icon={<Sparkles className="size-5 text-primary" />}
            title="Teach me from the beginning"
            text="AI puts the material in a good learning order, with goals, difficulty and what to know first. One small AI request."
          >
            <Button disabled={create.isPending} onClick={() => (c.consent.given ? make("ai") : setWantsAi(true))}>
              {create.isPending && create.variables.method === "ai" && <Loader2 className="animate-spin" />}
              Make a plan with AI
            </Button>
          </Way>
          <Way icon={<ListTree className="size-5 text-primary" />} title="Follow the outline" text="Topics in the order of the material. Made on this computer, without AI and free.">
            <Button variant="secondary" disabled={create.isPending} onClick={() => make("outline")}>
              Use the outline
            </Button>
          </Way>
        </div>
      )}
      {create.isPending && create.variables.method !== "outline" && (
        <p role="status" className="text-sm text-muted-foreground">
          Planning your course. This can take up to a minute.
        </p>
      )}
      <p className={forGoal ? "hidden" : "text-sm text-muted-foreground"}>
        Only one chapter? Open it in the outline and choose <b>Teach me this</b>.
        {onRead && (
          <Button variant="link" size="sm" className="ml-2" onClick={onRead}>
            <BookOpen /> Just read
          </Button>
        )}
      </p>
    </div>
  );
}

const Way = ({ icon, title, text, children }: { icon: React.ReactNode; title: string; text: string; children: React.ReactNode }) => (
  <section className="flex flex-col items-start gap-2 rounded-xl border border-border bg-surface p-4 shadow-sm">
    {icon}
    <h3 className="text-sm font-semibold">{title}</h3>
    <p className="flex-1 text-sm text-muted-foreground">{text}</p>
    {children}
  </section>
);
