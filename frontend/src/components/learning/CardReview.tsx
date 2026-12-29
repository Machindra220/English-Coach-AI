import { useState } from "react";
import { Alert } from "@/components/Alert";
import { Button } from "@/components/ui/button";
import { useCardMutations } from "@/hooks/practiceQueries";
import type { CardRating, Flashcard } from "@/types/learning";

const RATINGS: { key: CardRating; label: string }[] = [
  { key: "again", label: "Didn't know" },
  { key: "hard", label: "Difficult" },
  { key: "easy", label: "Easy" },
];

/** Goes through the given cards once; cards that weren't known come back at the end. No AI. */
export function CardReview({ cards, onDone }: { cards: Flashcard[]; onDone: () => void }) {
  const [queue, setQueue] = useState(cards);
  const [open, setOpen] = useState(false);
  // Only the first rating of a round is saved; repeating a missed card right away isn't a success after a day.
  const [rated, setRated] = useState<ReadonlySet<number>>(new Set());
  const { rate, refresh } = useCardMutations();
  const finish = () => {
    refresh();
    onDone();
  };
  const card = queue[0];
  if (!card) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-xl border border-border bg-surface p-8 text-center text-sm">
        <p className="font-medium">Done. You went through {cards.length === 1 ? "one card" : `${cards.length} cards`}.</p>
        <Button onClick={finish}>Finish</Button>
      </div>
    );
  }
  const next = (rating: CardRating) => {
    setRated(new Set(rated).add(card.id));
    setOpen(false);
    setQueue(rating === "again" ? [...queue.slice(1), card] : queue.slice(1));
  };
  const answer = (rating: CardRating) => (rated.has(card.id) ? next(rating) : rate.mutate({ card, rating }, { onSuccess: () => next(rating) }));

  return (
    <section aria-label="Flashcards" className="flex flex-col gap-3">
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>{queue.length} left</span>
        <Button size="sm" variant="ghost" onClick={finish}>
          Stop
        </Button>
      </div>
      <div className="flex min-h-48 flex-col items-center justify-center gap-4 rounded-xl border border-border bg-surface p-6 text-center">
        <p className="max-w-full whitespace-pre-wrap break-words text-lg font-semibold">{card.front}</p>
        {open ? (
          <p className="max-w-full whitespace-pre-wrap break-words border-t border-border pt-4 text-[15px]">{card.back}</p>
        ) : (
          <Button autoFocus onClick={() => setOpen(true)}>
            Show the answer
          </Button>
        )}
      </div>
      {rate.isError && <Alert tone="error">{rate.error.message}</Alert>}
      {open && (
        <div role="group" aria-label="How well did you know it?" className="grid grid-cols-3 gap-2">
          {RATINGS.map((r) => (
            <Button key={r.key} variant="secondary" disabled={rate.isPending} onClick={() => answer(r.key)}>
              {r.label}
            </Button>
          ))}
        </div>
      )}
    </section>
  );
}
