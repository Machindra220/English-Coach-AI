import { useState } from "react";
import { Check, Loader2, Trash2, X } from "lucide-react";
import { Alert } from "@/components/Alert";
import { Button } from "@/components/ui/button";
import { usePlanMutations } from "@/hooks/learningQueries";
import { usePracticeMutations } from "@/hooks/practiceQueries";
import { cn } from "@/lib/utils";
import type { Attempt, Felt, Quiz } from "@/types/learning";
import { formatDue } from "./format";
import { Markdown } from "./Markdown";

const KIND = { choice: "Choose one", truefalse: "True or false?", short: "Short answer", explain: "Explain in your own words", scenario: "What would you do?", practical: "Practical" };
const FELT: { key: Felt; label: string }[] = [
  { key: "easy", label: "Easy" },
  { key: "ok", label: "OK" },
  { key: "hard", label: "Difficult" },
];

/** One quiz round: a question at a time, then the result and the next revision date. */
export function QuizView({ quiz, collectionId, onDone }: { quiz: Quiz; collectionId: number; onDone: () => void }) {
  const [index, setIndex] = useState(0);
  const [results, setResults] = useState<Attempt[]>([]);
  const [text, setText] = useState("");
  const [choice, setChoice] = useState<number | null>(null);
  const { answer, review, removeQuestion } = usePracticeMutations(quiz.topic_id);
  const q = quiz.questions[index];
  const result = results.find((r) => r.question_id === q?.id);

  if (!q) return <Result quiz={quiz} results={results} collectionId={collectionId} review={review} onDone={onDone} />;

  const send = (data: { choice?: number; text?: string }) =>
    answer.mutate({ id: q.id, round: quiz.round, ...data }, { onSuccess: (r) => setResults((old) => [...old.filter((x) => x.question_id !== r.question_id), r]) });
  const next = (kept = results) => {
    setText("");
    setChoice(null);
    answer.reset();
    removeQuestion.reset();
    const last = index === quiz.questions.length - 1;
    if (last && kept.length === 0) return onDone();
    if (last) review.mutate(quiz.round);
    setIndex(index + 1);
  };
  const stop = () => {
    if (results.length === 0) return onDone();
    review.mutate(quiz.round);
    setIndex(quiz.questions.length);
  };
  const discard = () =>
    removeQuestion.mutate(q.id, {
      onSuccess: () => {
        const kept = results.filter((r) => r.question_id !== q.id);
        setResults(kept);
        next(kept);
      },
    });
  const closed = q.options.length > 0;

  return (
    <section aria-label="Quiz" className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-4 sm:p-5">
      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>
          Question {index + 1} of {quiz.questions.length} · {KIND[q.kind]}
        </span>
        <Button size="sm" variant="ghost" onClick={stop}>
          Stop
        </Button>
      </div>
      <Markdown text={q.question} className="text-[15px] font-medium" />
      {closed ? (
        <div role="radiogroup" aria-label="Answers" className="flex flex-col gap-1.5">
          {q.options.map((o, i) => {
            const right = result && result.answer === i;
            const wrong = result && choice === i && !right;
            return (
              <button
                key={i}
                type="button"
                role="radio"
                aria-checked={choice === i}
                disabled={!!result || answer.isPending}
                onClick={() => setChoice(i)}
                className={cn(
                  "flex items-start gap-2 rounded-md border px-3 py-2 text-left text-sm",
                  right ? "border-success/40 bg-success-soft" : wrong ? "border-danger/40 bg-danger-soft" : choice === i ? "border-primary bg-primary-soft" : "border-border enabled:hover:bg-muted",
                )}
              >
                <span className="min-w-0 flex-1 break-words">{o}</span>
                {right && <Check className="size-4 text-success" aria-label="Correct answer" />}
                {wrong && <X className="size-4 text-danger" aria-label="Your answer, not correct" />}
              </button>
            );
          })}
        </div>
      ) : (
        <textarea
          aria-label="Your answer"
          rows={5}
          maxLength={6000}
          value={text}
          readOnly={!!result}
          onChange={(e) => setText(e.target.value)}
          placeholder="Write it in your own words. Spelling and grammar don't count."
          className="w-full resize-y rounded-md border border-border bg-surface px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground"
        />
      )}
      {answer.isError && (
        <Alert tone="error" title="Not checked">
          {answer.error.message} Your answer is still here.
        </Alert>
      )}
      {!result ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button disabled={answer.isPending || (closed ? choice === null : !text.trim())} onClick={() => send(closed ? { choice: choice! } : { text: text.trim() })}>
            {answer.isPending && <Loader2 className="animate-spin" />} {answer.isPending ? "Checking…" : "Check"}
          </Button>
          <Button variant="ghost" disabled={answer.isPending} onClick={() => send({})}>
            I don't know
          </Button>
          {!closed && <span className="text-xs text-muted-foreground">AI checks this answer. It costs a fraction of a cent.</span>}
        </div>
      ) : (
        <div aria-live="polite" className="flex flex-col gap-3 border-t border-border pt-4 text-sm">
          <p className={cn("font-medium", result.score >= 80 ? "text-success" : result.score >= 60 ? "text-warning" : "text-danger")}>
            {closed ? (result.score === 100 ? "Correct" : "Not correct") : `${result.score}% of the important points`}
          </p>
          {result.points.length > 0 && (
            <ul className="flex flex-col gap-1">
              {result.points.map((p) => (
                <li key={p.text} className="flex gap-2">
                  {p.met ? <Check className="mt-0.5 size-4 shrink-0 text-success" aria-label="Included" /> : <X className="mt-0.5 size-4 shrink-0 text-danger" aria-label="Missing" />}
                  <span className="min-w-0 break-words">{p.text}</span>
                </li>
              ))}
            </ul>
          )}
          {result.feedback && <Markdown text={result.feedback} />}
          {result.model_answer && (
            <div className="rounded-lg bg-muted p-3">
              <div className="mb-1 text-xs font-medium text-muted-foreground">A good answer</div>
              <Markdown text={result.model_answer} />
            </div>
          )}
          {result.why && <Markdown text={result.why} />}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button autoFocus onClick={() => next()}>
              {index < quiz.questions.length - 1 ? "Next question" : "See the result"}
            </Button>
            <Button size="sm" variant="ghost" disabled={removeQuestion.isPending} onClick={discard} title="It won't be asked again and doesn't count">
              <Trash2 /> Bad question? Remove it
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}

function Result({
  quiz,
  results,
  collectionId,
  review,
  onDone,
}: {
  quiz: Quiz;
  results: Attempt[];
  collectionId: number;
  review: ReturnType<typeof usePracticeMutations>["review"];
  onDone: () => void;
}) {
  const { update } = usePlanMutations(collectionId);
  const score = results.length ? Math.round(results.reduce((n, r) => n + r.score, 0) / results.length) : 0;
  const due = update.data?.review_due_at ?? review.data?.review_due_at;
  return (
    <section aria-label="Quiz result" className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-5 text-sm">
      <div>
        <div className="text-2xl font-semibold tabular-nums">{score}%</div>
        <p className="text-muted-foreground">
          {results.length} of {quiz.questions.length} questions answered. {score < 60 ? "Read the lesson again, then try the questions once more tomorrow." : "Questions you missed come back in the next quiz."}
        </p>
      </div>
      {review.isError && <Alert tone="error">{review.error.message}</Alert>}
      {due && <p>Next revision: {formatDue(due)}</p>}
      <div role="group" aria-label="How did it feel?" className="flex flex-wrap items-center gap-2">
        <span className="font-medium">How did it feel?</span>
        {FELT.map((f) => (
          <Button
            key={f.key}
            size="sm"
            variant="secondary"
            aria-pressed={update.data?.felt === f.key}
            className={cn(update.data?.felt === f.key && "border-primary text-primary")}
            disabled={update.isPending || review.isPending}
            onClick={() => update.mutate({ id: quiz.topic_id, felt: f.key })}
          >
            {f.label}
          </Button>
        ))}
      </div>
      <Button className="self-start" onClick={onDone}>
        Done
      </Button>
    </section>
  );
}
