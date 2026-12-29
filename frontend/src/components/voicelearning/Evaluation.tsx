import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowDown, ArrowUp, BookOpen, CheckCircle2, CircleDashed, CircleHelp, CircleSlash, Eye, NotebookPen, RotateCcw, XCircle } from "lucide-react";
import { Alert } from "@/components/Alert";
import { EntryEditor } from "@/components/journal/EntryEditor";
import { ConfirmButton } from "@/components/learning/ConfirmButton";
import { Markdown } from "@/components/learning/Markdown";
import { formatSmallUsd, formatTokens } from "@/components/learning/format";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { usePlanMutations } from "@/hooks/learningQueries";
import { useTeachbackMutations } from "@/hooks/voiceQueries";
import { cn } from "@/lib/utils";
import type { LearningTopic } from "@/types/learning";
import type { KeyPoint, PointResult, ScoreKey, Teachback } from "@/types/voice";

const SCORES: { key: ScoreKey; label: string; hint: string }[] = [
  { key: "completeness", label: "Completeness", hint: "Counted from the key points below" },
  { key: "accuracy", label: "Technical accuracy", hint: "Is what you said correct?" },
  { key: "concepts", label: "Understanding of the ideas", hint: "Do you explain what they mean and how they relate?" },
  { key: "practical", label: "Practical use", hint: "An example, a use or a consequence" },
  { key: "clarity", label: "Clear order", hint: "Could another person follow it? Grammar doesn't count" },
];
const RESULTS: Record<PointResult, { label: string; Icon: typeof CheckCircle2; className: string }> = {
  explained: { label: "Explained", Icon: CheckCircle2, className: "text-success" },
  partly: { label: "Partly", Icon: CircleSlash, className: "text-warning" },
  missing: { label: "Not mentioned", Icon: CircleDashed, className: "text-muted-foreground" },
  wrong: { label: "Not right", Icon: XCircle, className: "text-danger" },
  unchecked: { label: "Not checked", Icon: CircleHelp, className: "text-muted-foreground" },
};

/** The result of one explanation: what is understood, then, separately, the English. */
export function Evaluation({ teachback: t, topic, latest, onAgain }: { teachback: Teachback; topic: LearningTopic; latest: boolean; onAgain: () => void }) {
  const { answer, journal, forget } = useTeachbackMutations(topic.id);
  const { update } = usePlanMutations(t.collection_id);
  // The missing ideas stay hidden at first, so that a second try is a real one.
  const [reveal, setReveal] = useState(t.answer_shown);
  const [saving, setSaving] = useState(false);
  // The form it replaces had the focus; screen readers go on with the result.
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (latest) heading.current?.focus({ preventScroll: true });
  }, [latest]);
  if (t.overall === null || t.scores === null) {
    return (
      <Alert title="Tell me more">
        {t.next_step || "Your explanation was too unclear to judge it fairly."} There is no score yet. Add to your text below and check it again.
      </Alert>
    );
  }
  const hidden = t.points.some((p) => p.result === "missing" || p.result === "partly") && !reveal;
  const problem = answer.error ?? journal.error ?? forget.error ?? update.error;
  return (
    <div className="flex flex-col gap-5">
      <Card className="flex flex-col gap-4 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 ref={heading} tabIndex={-1} className="text-sm font-semibold outline-none">
              What you understand
            </h2>
            <p className="mt-1 text-3xl font-semibold tabular-nums">{t.overall}%</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Badge>Attempt {t.number}</Badge>
            {t.after_answer && <Badge variant="warning">After reading the complete explanation</Badge>}
            {t.change && t.change.overall !== 0 && (
              <Badge variant={t.change.overall > 0 ? "success" : "warning"}>
                {t.change.overall > 0 ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />} {Math.abs(t.change.overall)} points {t.change.overall > 0 ? "better" : "lower"} than before
              </Badge>
            )}
          </div>
        </div>
        <ul className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
          {SCORES.map((s) => (
            <li key={s.key}>
              <div className="flex justify-between gap-2 text-sm">
                <span title={s.hint}>{s.label}</span>
                <span className="tabular-nums">{t.scores![s.key]}%</span>
              </div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
                <div className="h-full rounded-full bg-primary" style={{ width: `${t.scores![s.key]}%` }} />
              </div>
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted-foreground">
          An assessment by {t.usage.model}, not an exam. It can be wrong. Completeness is counted from the key points; your English never changes these numbers.
        </p>
        {t.change && t.change.improved.length > 0 && <Notes title="Better than last time" items={t.change.improved} />}
      </Card>

      <Section title="Key points">
        <ul className="flex flex-col gap-3">
          {t.points.map((p, i) => (
            <Point key={p.text} point={p} number={i + 1} collectionId={t.collection_id} hide={!reveal && (p.result === "missing" || p.result === "partly")} />
          ))}
        </ul>
        {hidden && (
          <Button size="sm" variant="secondary" className="self-start" onClick={() => setReveal(true)}>
            <Eye /> Show what was missing
          </Button>
        )}
      </Section>

      {t.misconceptions.length > 0 && (
        <Section title="Let's correct this">
          <ul className="flex flex-col gap-3">
            {t.misconceptions.map((m) => (
              <li key={m.said} className="flex flex-col gap-1 break-words">
                <span className="text-muted-foreground">You said: {m.said}</span>
                <span>{m.why}</span>
                <span className="font-medium">{m.correct}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {t.beyond.length > 0 && (
        <Section title="Beyond your material">
          <Notes items={t.beyond} />
          <p className="text-xs text-muted-foreground">General knowledge of the AI, not from your material.</p>
        </Section>
      )}
      {(t.next_step || t.followups.length > 0) && (
        <Section title="Next">
          {t.next_step && <p className="break-words">{t.next_step}</p>}
          {t.followups.length > 0 && <Notes title="Questions for your next explanation" items={t.followups} />}
        </Section>
      )}

      {t.language && (
        <Section title="Your English" note="Separate from the result above">
          {t.language.structure && <p className="break-words">{t.language.structure}</p>}
          {t.language.corrections.length > 0 && (
            <ul className="flex flex-col gap-2">
              {t.language.corrections.map((c) => (
                <li key={c.said} className="break-words">
                  <span className="text-muted-foreground line-through decoration-danger/60">{c.said}</span> <span className="font-medium">{c.better}</span>
                  {c.why && <span className="block text-xs text-muted-foreground">{c.why}</span>}
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs text-muted-foreground">
            {t.language.filler_count === null
              ? "Filler words and speed are only measured in recordings."
              : `Measured: ${t.language.filler_count} filler words such as "um" or "you know", ${t.language.repeated_words} repeated words${t.language.words_per_minute ? `, about ${Math.round(t.language.words_per_minute)} words a minute` : ""}. Speech recognition can leave some out.`}
          </p>
        </Section>
      )}

      {problem && <Alert tone="error">{problem.message}</Alert>}
      <div className="flex flex-wrap items-center gap-2">
        {latest && (
          <Button onClick={onAgain}>
            <RotateCcw /> Try again
          </Button>
        )}
        <Button variant="secondary" disabled={answer.isPending || answer.isSuccess} onClick={() => answer.mutate(t.id, { onSuccess: () => setReveal(true) })}>
          <BookOpen /> Show a complete explanation
        </Button>
        <Button variant="secondary" disabled={journal.isPending || saving} onClick={() => journal.mutate(t.id, { onSuccess: () => setSaving(true) })}>
          <NotebookPen /> {t.journal_entry_id ? "Open the journal entry" : "Save to Learning Journal"}
        </Button>
        {topic.status === "completed" ? (
          <Badge variant="success">Topic completed</Badge>
        ) : (
          <Button variant="secondary" disabled={update.isPending} onClick={() => update.mutate({ id: topic.id, status: "completed" })}>
            <CheckCircle2 /> I understand this topic
          </Button>
        )}
      </div>
      {answer.data && (
        <Section title="A complete explanation" note="From your saved lesson">
          {answer.data.explanation ? (
            <>
              <Markdown text={answer.data.explanation} />
              {answer.data.example && <Markdown text={answer.data.example} />}
            </>
          ) : (
            <>
              <p>A complete explanation covers these points. Start the lesson of this topic to read one in full.</p>
              <Notes items={answer.data.points.map((p) => p.text)} />
            </>
          )}
        </Section>
      )}
      {saving && journal.data && <EntryEditor key={journal.data.id} entry={journal.data} onClose={() => setSaving(false)} />}
      <div className="flex flex-col gap-2 text-xs text-muted-foreground">
        {t.transcript !== null ? (
          <details>
            <summary className="cursor-pointer">Your words</summary>
            <p className="mt-2 whitespace-pre-line break-words text-sm">{t.transcript}</p>
            <ConfirmButton label="Delete this text" question="Delete your words and quotes? The scores stay." pending={forget.isPending} onConfirm={() => forget.mutate(t.id)}>
              Delete this text
            </ConfirmButton>
          </details>
        ) : (
          <p>You deleted the text of this explanation.</p>
        )}
        <p>
          One AI call
          {t.usage.input_tokens === null ? ", token count not reported" : `: ${formatTokens(t.usage.input_tokens)} tokens in, ${formatTokens(t.usage.output_tokens ?? 0)} out, est. ${formatSmallUsd(t.usage.estimated_cost_usd)}`}.
        </p>
      </div>
    </div>
  );
}

function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <Card className="flex flex-col gap-3 p-5 text-sm" role="group" aria-label={title}>
      <h3 className="font-semibold">
        {title} {note && <span className="ml-1 text-xs font-normal text-muted-foreground">{note}</span>}
      </h3>
      {children}
    </Card>
  );
}

const Notes = ({ title, items }: { title?: string; items: string[] }) => (
  <div className="text-sm">
    {title && <p className="mb-1 font-medium">{title}</p>}
    <ul className="flex list-disc flex-col gap-1 break-words pl-5">
      {items.map((x) => (
        <li key={x}>{x}</li>
      ))}
    </ul>
  </div>
);

function Point({ point: p, number, collectionId, hide }: { point: KeyPoint; number: number; collectionId: number; hide: boolean }) {
  const { label, Icon, className } = RESULTS[p.result];
  return (
    <li className="flex gap-3">
      <Icon className={cn("mt-0.5 size-4 shrink-0", className)} aria-hidden />
      <div className="min-w-0 break-words">
        <span className={cn("mr-1.5 text-xs font-medium", className)}>{label}</span>
        <span>{hide ? `Key point ${number}` : p.text}</span>
        {p.note && (
          <p className="text-muted-foreground">
            {p.result === "missing" ? "Hint: " : ""}
            {p.note}
          </p>
        )}
        {p.result !== "explained" && p.section_id && p.label && (
          <Link to={`/learning/${collectionId}?section=${p.section_id}`} className="text-xs text-primary underline">
            Read again: {p.label}
          </Link>
        )}
      </div>
    </li>
  );
}
