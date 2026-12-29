import { useState, type FormEvent, type ReactNode } from "react";
import { Loader2, Pencil, Plus } from "lucide-react";
import { Alert } from "@/components/Alert";
import { LoadError, Loading } from "@/components/QueryState";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useCardMutations, usePractice, usePracticeMutations, useRecap, useTopicCards } from "@/hooks/practiceQueries";
import type { Flashcard, LearningCollection, LearningTopic, Mistake, Quiz } from "@/types/learning";
import { ConsentStep } from "./AskPanel";
import { CardReview } from "./CardReview";
import { ConfirmButton } from "./ConfirmButton";
import { DiagramView } from "./DiagramView";
import { formatDue } from "./format";
import { Markdown } from "./Markdown";
import { QuizView } from "./QuizView";
import { UnderstandingBadge } from "./UnderstandingBadge";

/** Quiz, flashcards and a short recap for one topic. */
export function PracticeView({ collection: c, topic: t }: { collection: LearningCollection; topic: LearningTopic }) {
  const { data, error } = usePractice(t.id);
  const cards = useTopicCards(t.id);
  const { make, start } = usePracticeMutations(t.id);
  const [quiz, setQuiz] = useState<Quiz | null>(null);
  const [reviewing, setReviewing] = useState<Flashcard[] | null>(null);
  if (error) return <LoadError error={error} />;
  if (!data) return <Loading />;
  if (quiz) return <QuizView quiz={quiz} collectionId={c.id} onDone={() => setQuiz(null)} />;
  if (reviewing) return <CardReview cards={reviewing} onDone={() => setReviewing(null)} />;

  const empty = data.questions === 0 && data.cards === 0;
  // The first part without questions comes next, so a long topic gets covered.
  const part = Array.from({ length: data.parts }, (_, i) => i + 1).find((n) => !data.parts_with_questions.includes(n)) ?? Math.min(t.part, Math.max(data.parts, 1));
  const items = cards.data?.items ?? [];
  const due = items.filter((x) => new Date(x.due_at) <= new Date());
  const writer = (want: "both" | "questions" | "cards", label: string, primary = false) => (
    <Button size={primary ? "default" : "sm"} variant={primary ? "default" : "secondary"} disabled={make.isPending || data.parts === 0} onClick={() => make.mutate({ part, want })}>
      {make.isPending && make.variables.want === want && <Loader2 className="animate-spin" />} {label}
    </Button>
  );
  const problem = make.isError && (
    <Alert tone="error" title="Not written">
      {make.error.message}
    </Alert>
  );

  return (
    <div className="flex flex-col gap-6 text-sm">
      {empty && !c.consent.given ? (
        <ConsentStep collection={c} title="Practise with AI" />
      ) : empty ? (
        <div className="flex flex-col items-start gap-3 rounded-xl border border-border bg-surface p-5">
          <p className="text-muted-foreground">
            One AI request writes quiz questions and flashcards from this topic. They are saved, so practising again is free. Only answers in your own words are
            checked by AI.
          </p>
          {data.parts > 1 && <p className="text-muted-foreground">This topic is long. Practice is written part by part; you start with part {part}.</p>}
          {problem}
          {writer("both", make.isPending ? "Writing your practice…" : "Make practice for this topic", true)}
        </div>
      ) : (
        <>
          <section aria-labelledby="quiz-title" className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 id="quiz-title" className="font-semibold">
                Quiz
              </h3>
              <UnderstandingBadge level={data.understanding} average={data.average} />
            </div>
            <p className="text-muted-foreground">
              {data.questions} saved questions, up to 5 per round. Questions you missed come first.
              {data.review_due_at && ` Next revision: ${formatDue(data.review_due_at)}.`}
            </p>
            {data.outdated_questions > 0 && <p className="text-warning">{data.outdated_questions} older questions aren't used any more because your material changed.</p>}
            {start.isError && <Alert tone="error">{start.error.message}</Alert>}
            {problem}
            <div className="flex flex-wrap items-center gap-2">
              <Button disabled={start.isPending || data.questions === 0} onClick={() => start.mutate(undefined, { onSuccess: setQuiz })}>
                Start a quiz
              </Button>
              {c.consent.given && writer("questions", data.parts > 1 ? `More questions (part ${part})` : "More questions")}
            </div>
          </section>
          <section aria-labelledby="cards-title" className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-5">
            <h3 id="cards-title" className="font-semibold">
              Flashcards
            </h3>
            <p className="text-muted-foreground">
              {items.length} cards, {due.length} due now. Known cards come back after longer and longer breaks.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Button disabled={due.length === 0} onClick={() => setReviewing(due)}>
                Review {due.length} due
              </Button>
              <Button size="sm" variant="secondary" disabled={items.length === 0} onClick={() => setReviewing(items)}>
                Go through all
              </Button>
              {c.consent.given && writer("cards", "More cards")}
            </div>
            <CardList cards={items} collectionId={c.id} topicId={t.id} />
          </section>
        </>
      )}
      {empty && <CardList cards={items} collectionId={c.id} topicId={t.id} />}
      <RecapSection topicId={t.id} />
    </div>
  );
}

function CardList({ cards, collectionId, topicId }: { cards: Flashcard[]; collectionId: number; topicId: number }) {
  const { add, update, remove } = useCardMutations(topicId);
  const [editing, setEditing] = useState<number | "new" | null>(null);
  const error = add.error ?? update.error ?? remove.error;
  const close = () => setEditing(null);
  return (
    <details>
      <summary className="cursor-pointer text-muted-foreground">{cards.length ? "Edit cards" : "Write your own flashcards"}</summary>
      <div className="mt-3 flex flex-col gap-2">
        {error && <Alert tone="error">{error.message}</Alert>}
        {editing === "new" ? (
          <CardForm busy={add.isPending} onCancel={close} onSave={(v) => add.mutate({ collectionId, ...v }, { onSuccess: close })} />
        ) : (
          <Button size="sm" variant="secondary" className="self-start" onClick={() => setEditing("new")}>
            <Plus /> Write a card
          </Button>
        )}
        <ul className="flex flex-col divide-y divide-border">
          {cards.map((x) => (
            <li key={x.id} className="py-2">
              {editing === x.id ? (
                <CardForm card={x} busy={update.isPending} onCancel={close} onSave={(v) => update.mutate({ id: x.id, ...v }, { onSuccess: close })} />
              ) : (
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 break-words">
                    <span className="font-medium">{x.front}</span>
                    {x.rating && x.rating !== "easy" && (
                      <Badge variant="warning" className="ml-2">
                        Difficult
                      </Badge>
                    )}
                    <div className="text-muted-foreground">{x.back}</div>
                  </div>
                  <span className="flex shrink-0">
                    <Button size="sm" variant="ghost" aria-label={`Edit ${x.front}`} onClick={() => setEditing(x.id)}>
                      <Pencil />
                    </Button>
                    <ConfirmButton label={`Delete ${x.front}`} question="Delete?" pending={remove.isPending} onConfirm={() => remove.mutate(x.id)} />
                  </span>
                </div>
              )}
            </li>
          ))}
        </ul>
      </div>
    </details>
  );
}

function CardForm({ card, busy, onSave, onCancel }: { card?: Flashcard; busy: boolean; onSave: (v: { front: string; back: string }) => void; onCancel: () => void }) {
  const [front, setFront] = useState(card?.front ?? "");
  const [back, setBack] = useState(card?.back ?? "");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (front.trim() && back.trim()) onSave({ front: front.trim(), back: back.trim() });
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-2">
      <Input autoFocus aria-label="Front" placeholder="Front: a term or question" maxLength={500} value={front} onChange={(e) => setFront(e.target.value)} />
      <Input aria-label="Back" placeholder="Back: the answer" maxLength={2000} value={back} onChange={(e) => setBack(e.target.value)} />
      <div className="flex gap-2">
        <Button size="sm" type="submit" disabled={busy || !front.trim() || !back.trim()}>
          Save card
        </Button>
        <Button size="sm" type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function RecapSection({ topicId }: { topicId: number }) {
  const { data } = useRecap(topicId);
  const { review } = usePracticeMutations(topicId);
  if (!data || (data.takeaways.length === 0 && data.terms.length === 0 && data.wrong.length === 0)) return null;
  const list = (title: string, items: string[]): ReactNode =>
    items.length > 0 && (
      <div>
        <h4 className="mb-1.5 font-medium">{title}</h4>
        <ul className="flex list-disc flex-col gap-1.5 pl-5">
          {items.map((x, i) => (
            <li key={i}>
              <Markdown text={x.replace(/\s*\[S\d+(?:\s*[,;]\s*S\d+)*\]/g, "")} />
            </li>
          ))}
        </ul>
      </div>
    );
  return (
    <section aria-labelledby="recap-title" className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-5">
      <div>
        <h3 id="recap-title" className="font-semibold">
          Quick recap
        </h3>
        <p className="text-muted-foreground">Put together from your lesson, cards and answers. No AI request.</p>
      </div>
      {data.outdated && <p className="text-warning">Your material changed after this lesson was written.</p>}
      {list("Remember", data.takeaways)}
      {data.terms.length > 0 && (
        <div>
          <h4 className="mb-1.5 font-medium">Key terms</h4>
          <dl className="flex flex-col gap-1.5">
            {data.terms.map((x) => (
              <div key={x.id} className="break-words">
                <dt className="inline font-medium">{x.front}: </dt>
                <dd className="inline text-muted-foreground">{x.back}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
      {data.diagrams.map((d, i) => (
        <DiagramView key={i} diagram={d} />
      ))}
      {list("Common mistakes", data.mistakes)}
      {data.wrong.length > 0 && <Mistakes items={data.wrong} />}
      {review.isError && <Alert tone="error">{review.error.message}</Alert>}
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="secondary" disabled={review.isPending || review.isSuccess} onClick={() => review.mutate(undefined)}>
          {review.isSuccess ? "Revision saved" : "I revised this"}
        </Button>
        <span className="text-xs text-muted-foreground">The break before the next revision only grows after a good quiz.</span>
      </div>
    </section>
  );
}

export function Mistakes({ items, as: Heading = "h4" }: { items: Mistake[]; as?: "h2" | "h4" }) {
  return (
    <div>
      <Heading className="mb-1.5 font-medium">Answers to look at again</Heading>
      <ul className="flex flex-col gap-3">
        {items.map((m) => (
          <li key={m.question_id} className="rounded-lg border border-border p-3">
            <Markdown text={m.question} className="font-medium" />
            {m.your_answer && <p className="mt-1.5 whitespace-pre-wrap break-words text-danger">You: {m.your_answer.length > 300 ? `${m.your_answer.slice(0, 300)}…` : m.your_answer}</p>}
            <div className="mt-1.5 flex gap-1.5">
              <span className="shrink-0 text-success">Answer:</span>
              <Markdown text={m.correct_answer} />
            </div>
            {m.why && <Markdown text={m.why} className="mt-1.5 text-muted-foreground" />}
          </li>
        ))}
      </ul>
    </div>
  );
}
