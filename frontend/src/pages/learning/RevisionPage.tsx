import { useState } from "react";
import { Link } from "react-router-dom";
import { CalendarCheck } from "lucide-react";
import { PageContainer, PageHeader } from "@/components/PageHeader";
import { LoadError, Loading } from "@/components/QueryState";
import { CardReview } from "@/components/learning/CardReview";
import { formatDue } from "@/components/learning/format";
import { Mistakes } from "@/components/learning/PracticeView";
import { UnderstandingBadge } from "@/components/learning/UnderstandingBadge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useRevision } from "@/hooks/practiceQueries";
import { useStudyTimer } from "@/hooks/useStudyTimer";
import type { Flashcard, RevisionTopic } from "@/types/learning";

/** Everything that is due for revision, from all collections. No AI. */
export function RevisionPage() {
  const { data, error } = useRevision();
  useStudyTimer({});
  const [cards, setCards] = useState<Flashcard[] | null>(null);
  const nothing = data && data.due_card_count === 0 && data.topics.length === 0;
  return (
    <PageContainer>
      <Link to="/learning" className="mb-3 inline-block text-sm text-muted-foreground hover:text-foreground">
        ← AI Learning Studio
      </Link>
      <PageHeader title="Revision" description="Short, repeated practice helps you remember. This page shows what is due today and uses no AI." />
      {error ? (
        <LoadError error={error} />
      ) : !data ? (
        <Loading />
      ) : cards ? (
        <div className="mx-auto max-w-2xl">
          <CardReview cards={cards} onDone={() => setCards(null)} />
        </div>
      ) : (
        <div className="flex max-w-3xl flex-col gap-6 text-sm">
          {nothing ? (
            <Card className="flex flex-col items-center gap-2 px-6 py-10 text-center">
              <CalendarCheck className="size-8 text-muted-foreground" aria-hidden />
              <p className="font-medium">Nothing is due now</p>
              <p className="max-w-md text-muted-foreground">
                {data.next_card_due_at
                  ? `The next cards are due ${formatDue(data.next_card_due_at)}.`
                  : "Complete a topic or make practice for it. Revision is then planned for you."}
              </p>
            </Card>
          ) : (
            data.due_card_count > 0 && (
              <Card className="flex flex-wrap items-center justify-between gap-3 border-primary/30 bg-primary-soft p-5">
                <div>
                  <div className="font-semibold">
                    {data.due_card_count} {data.due_card_count === 1 ? "flashcard is" : "flashcards are"} due
                  </div>
                  <div className="text-muted-foreground">
                    {data.card_count} cards in total{data.due_card_count > data.due_cards.length && `; you go through ${data.due_cards.length} at a time`}
                  </div>
                </div>
                <Button onClick={() => setCards(data.due_cards)}>Review now</Button>
              </Card>
            )
          )}
          <Topics title="Topics to revise" items={data.topics} />
          {data.mistakes.length > 0 && (
            <section aria-label="Mistakes" className="flex flex-col gap-2">
              <Mistakes items={data.mistakes} as="h2" />
              {data.mistake_count > data.mistakes.length && <p className="text-muted-foreground">and {data.mistake_count - data.mistakes.length} older ones</p>}
            </section>
          )}
          <Topics title="Coming up" items={data.upcoming} />
          <p className="text-xs text-muted-foreground">
            Breaks between revisions: {data.intervals.join(", ")} days. A quiz result of 80% or an easy card moves to the next break, below 60% starts again.
          </p>
        </div>
      )}
    </PageContainer>
  );
}

function Topics({ title, items }: { title: string; items: RevisionTopic[] }) {
  if (items.length === 0) return null;
  return (
    <section aria-label={title}>
      <h2 className="mb-2 font-semibold">{title}</h2>
      <ul className="divide-y divide-border rounded-xl border border-border bg-surface">
        {items.map((t) => (
          <li key={t.topic_id} className="flex flex-wrap items-center justify-between gap-2 p-3.5">
            <div className="min-w-0">
              <Link to={`/learning/${t.collection_id}?topic=${t.topic_id}&tab=practice`} className="break-words font-medium hover:text-primary">
                {t.title}
              </Link>
              <div className="break-words text-xs text-muted-foreground">
                {[t.collection_title, ...(t.reasons.length ? t.reasons : t.due_at ? [`Due ${formatDue(t.due_at)}`] : [])].join(" · ")}
              </div>
            </div>
            <UnderstandingBadge level={t.understanding} average={t.average} />
          </li>
        ))}
      </ul>
    </section>
  );
}
