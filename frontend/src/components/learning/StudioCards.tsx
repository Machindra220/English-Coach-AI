import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useRevision } from "@/hooks/practiceQueries";
import type { LearningCollection } from "@/types/learning";
import { LEVEL_ORDER, LEVELS } from "./levels";

/** The collection the learner used last. */
export function ContinueCard({ collection: c }: { collection: LearningCollection }) {
  return (
    <Card className="flex flex-wrap items-center justify-between gap-4 border-primary/30 bg-primary-soft p-5">
      <div className="min-w-0">
        <div className="text-xs font-medium text-primary">Continue learning</div>
        <div className="mt-1 break-words font-semibold">{c.title}</div>
        {c.current_topic_title ? (
          <div className="break-words text-sm text-muted-foreground">Next topic: {c.current_topic_title}</div>
        ) : (
          c.current_section_title && <div className="break-words text-sm text-muted-foreground">You were reading: {c.current_section_title}</div>
        )}
      </div>
      <Button asChild>
        <Link to={`/learning/${c.id}${c.current_topic_id ? `?topic=${c.current_topic_id}` : ""}`}>
          Continue <ArrowRight />
        </Link>
      </Button>
    </Card>
  );
}

/** Shown once there is something to revise, now or later. */
export function RevisionCard() {
  const { data } = useRevision();
  if (!data || (data.card_count === 0 && data.topics.length === 0 && data.upcoming.length === 0)) return null;
  const due = [
    data.due_card_count > 0 && `${data.due_card_count} ${data.due_card_count === 1 ? "flashcard" : "flashcards"}`,
    data.topics.length > 0 && `${data.topics.length} ${data.topics.length === 1 ? "topic" : "topics"}`,
  ].filter(Boolean);
  const levels = [...LEVEL_ORDER]
    .reverse()
    .filter((l) => data.understanding[l])
    .map((l) => `${data.understanding[l]} ${LEVELS[l].label.toLowerCase()}`);
  return (
    <Card className="flex flex-wrap items-center justify-between gap-4 p-5">
      <div className="min-w-0">
        <div className="text-xs font-medium text-muted-foreground">Revision</div>
        <div className="mt-1 font-semibold">{due.length ? `${due.join(" and ")} due now` : "Nothing is due now"}</div>
        {levels.length > 0 && <div className="text-sm text-muted-foreground">Topics: {levels.join(", ")}</div>}
      </div>
      <Button asChild variant={due.length ? "default" : "secondary"}>
        <Link to="/learning/revision">{due.length ? "Revise" : "Open revision"}</Link>
      </Button>
    </Card>
  );
}
