import { useState } from "react";
import { Link } from "react-router-dom";
import { Loader2, Sparkles, X } from "lucide-react";
import { Alert } from "@/components/Alert";
import { LoadError, Loading } from "@/components/QueryState";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useJournalMutations, useReflection } from "@/hooks/journalQueries";
import type { JournalEntry } from "@/types/journal";
import { FIELD } from "./fields";
import { Rating } from "./Rating";

/** A few questions about today. The answers become an entry, written by the AI in one request or kept as they are. */
export function ReflectPanel({ onClose, onSaved }: { onClose: () => void; onSaved: (e: JournalEntry) => void }) {
  const { data, error } = useReflection();
  const { reflect } = useJournalMutations();
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [understanding, setUnderstanding] = useState<number | null>(null);
  const empty = !Object.values(answers).some((a) => a.trim());
  const save = (use_ai: boolean) =>
    reflect.mutate({ answers: Object.entries(answers).map(([key, text]) => ({ key, text })), use_ai, understanding }, { onSuccess: onSaved });

  return (
    <Card className="flex flex-col gap-4 border-primary/30 p-5 text-sm" role="group" aria-label="Reflect on today's learning">
      <div className="flex items-start justify-between gap-2">
        <h2 className="text-base font-semibold">Reflect on today's learning</h2>
        <Button size="sm" variant="ghost" aria-label="Close" onClick={onClose}>
          <X />
        </Button>
      </div>
      {error ? (
        <LoadError error={error} />
      ) : !data ? (
        <Loading />
      ) : (
        <>
          {data.facts.length > 0 ? (
            <div className="rounded-lg bg-muted/60 p-3">
              <div className="text-xs font-semibold text-muted-foreground">Today so far</div>
              <ul className="mt-1 list-disc pl-5">
                {data.facts.map((f) => (
                  <li key={f} className="break-words">
                    {f}
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="text-muted-foreground">Nothing was finished in the Learning Studio today. You can still write about what you learned.</p>
          )}
          <p className="text-muted-foreground">Answer the questions you like, in your own words. One answer is enough.</p>
          {data.questions.map((q) => (
            <label key={q.key} className="flex flex-col gap-1.5 break-words font-medium">
              {q.question}
              <textarea
                rows={2}
                maxLength={3000}
                disabled={reflect.isPending}
                value={answers[q.key] ?? ""}
                onChange={(e) => setAnswers({ ...answers, [q.key]: e.target.value })}
                className={`${FIELD} resize-y py-2 font-normal [field-sizing:content]`}
              />
            </label>
          ))}
          <Rating value={understanding} disabled={reflect.isPending} onChange={setUnderstanding} />
          {reflect.error && (
            <Alert tone="error" title="Not saved">
              {reflect.error.message} Your answers are still here.
            </Alert>
          )}
          <div className="flex flex-wrap gap-2">
            {data.ai_available && (
              <Button disabled={empty || reflect.isPending} onClick={() => save(true)}>
                {reflect.isPending && reflect.variables.use_ai ? <Loader2 className="animate-spin" /> : <Sparkles />} Write my entry
              </Button>
            )}
            <Button variant={data.ai_available ? "secondary" : "default"} disabled={empty || reflect.isPending} onClick={() => save(false)}>
              Save my answers as they are
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            {data.ai_available ? (
              "“Write my entry” sends your answers and today's results above to your AI provider, in one request. It only corrects and sorts what you wrote."
            ) : (
              <>
                {data.ai_message}{" "}
                <Link to="/settings" className="underline">
                  Open Settings
                </Link>
              </>
            )}
          </p>
        </>
      )}
    </Card>
  );
}
