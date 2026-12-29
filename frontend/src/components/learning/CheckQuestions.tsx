import { useState } from "react";
import { Check, X } from "lucide-react";
import { cn } from "@/lib/utils";
import type { LessonQuestion } from "@/types/learning";
import { Markdown } from "./Markdown";

/** Multiple-choice questions, checked in the browser: no AI request and no grade. */
export function CheckQuestions({ questions, onSource }: { questions: LessonQuestion[]; onSource: (n: number) => void }) {
  return (
    <ol className="flex flex-col gap-5">
      {questions.map((q, i) => (
        <Question key={i} number={i + 1} question={q} onSource={onSource} />
      ))}
    </ol>
  );
}

function Question({ number, question: q, onSource }: { number: number; question: LessonQuestion; onSource: (n: number) => void }) {
  const [tried, setTried] = useState<number[]>([]);
  const solved = tried.includes(q.answer);
  return (
    <li className="flex flex-col gap-2 text-sm">
      <div className="flex gap-1.5 font-medium">
        <span>{number}.</span>
        <Markdown text={q.question} onSource={onSource} />
      </div>
      <div className="flex flex-col gap-1.5" role="group" aria-label={`Answers to question ${number}`}>
        {q.options.map((o, i) => {
          const picked = tried.includes(i);
          const right = i === q.answer;
          return (
            <button
              key={i}
              type="button"
              disabled={solved || picked}
              onClick={() => setTried([...tried, i])}
              className={cn(
                "flex items-start gap-2 rounded-md border px-3 py-2 text-left",
                !picked && "border-border",
                !picked && !solved && "hover:bg-muted",
                picked && (right ? "border-success/40 bg-success-soft" : "border-danger/40 bg-danger-soft"),
              )}
            >
              <span className="min-w-0 flex-1 break-words">{o}</span>
              {picked && (right ? <Check className="size-4 text-success" aria-label="Correct" /> : <X className="size-4 text-danger" aria-label="Not correct" />)}
            </button>
          );
        })}
      </div>
      <div aria-live="polite">
        {solved ? (
          <div className="flex flex-col gap-1">
            <span className="font-medium text-success">{tried.length === 1 ? "Correct." : "Correct now."}</span>
            {q.why && <Markdown text={q.why} onSource={onSource} />}
          </div>
        ) : (
          tried.length > 0 && <span className="text-danger">Not quite. Try another answer.</span>
        )}
      </div>
    </li>
  );
}
