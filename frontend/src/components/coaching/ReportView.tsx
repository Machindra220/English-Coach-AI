import { Link } from "react-router-dom";
import { ArrowRight, Dumbbell, Lightbulb, Repeat, Sparkles, Star, Target } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { Score, SessionReport } from "@/types/api";
import { formatUsd } from "@/utils/format";
import { CorrectionCard } from "./CorrectionCard";

export function ReportView({ report }: { report: SessionReport }) {
  const content = report.content;
  const m = report.metrics;
  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {report.scores.map((s) => (
          <ScoreCard key={s.key} score={s} cefr={s.key === "vocabulary" ? report.cefr_estimate : null} />
        ))}
      </div>

      {content?.summary && (
        <Card className="p-5">
          <p className="text-sm leading-relaxed">{content.summary}</p>
          <p className="mt-3 text-xs text-muted-foreground">
            Analysed by {report.model}
            {report.estimated_cost_usd != null ? ` · estimated analysis cost ${formatUsd(report.estimated_cost_usd)}` : ""}. Scores are estimates
            from your transcript, not an official test result.
          </p>
        </Card>
      )}

      <div className="grid gap-5 md:grid-cols-2">
        {content && content.strengths.length > 0 && (
          <Section icon={Star} title="What went well">
            <ul className="list-disc space-y-1.5 pl-5 text-sm">
              {content.strengths.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ul>
          </Section>
        )}
        {content && content.improvement_areas.length > 0 && (
          <Section icon={Target} title="Top areas to improve">
            <ol className="list-decimal space-y-2 pl-5 text-sm">
              {content.improvement_areas.map((a, i) => (
                <li key={i}>
                  <span className="font-medium">{a.title}.</span> <span className="text-muted-foreground">{a.detail}</span>
                </li>
              ))}
            </ol>
          </Section>
        )}
      </div>

      <Section
        icon={Sparkles}
        title={`Sentence corrections (${report.corrections.length})`}
        description="Your original sentence is kept next to each correction. Listen to the better version, then practise saying it."
        action={
          report.corrections.length > 0 ? (
            <Button asChild size="sm">
              <Link to={`/mistakes?session=${report.session_id}`}>
                Practise these <ArrowRight />
              </Link>
            </Button>
          ) : undefined
        }
      >
        {report.corrections.length === 0 ? (
          <p className="text-sm text-muted-foreground">No mistakes were found in what you said. Nice work.</p>
        ) : (
          <div className="flex flex-col gap-3">
            {report.corrections.map((c) => (
              <CorrectionCard key={c.id} correction={c} />
            ))}
          </div>
        )}
      </Section>

      {content && content.repeated_mistakes.length > 0 && (
        <Section icon={Repeat} title="Repeated mistakes" description="Patterns that came up more than once in this session.">
          <ul className="space-y-2 text-sm">
            {content.repeated_mistakes.map((r, i) => (
              <li key={i}>
                <span className="font-medium">{r.pattern}</span> <Badge>{r.count}×</Badge>
                {r.examples.length > 0 && <div className="mt-0.5 text-muted-foreground">e.g. “{r.examples.slice(0, 2).join("”, “")}”</div>}
              </li>
            ))}
          </ul>
        </Section>
      )}

      {report.vocabulary.length > 0 && (
        <Section icon={Lightbulb} title="Better word choices">
          <div className="grid gap-3 md:grid-cols-2">
            {report.vocabulary.map((v) => (
              <div key={v.id} className="rounded-lg border border-border p-4 text-sm">
                <div>
                  <span className="text-muted-foreground line-through">{v.original_phrase}</span> →{" "}
                  <span className="font-medium text-primary">{v.suggestion}</span>
                </div>
                <p className="mt-1.5 text-muted-foreground">{v.meaning}</p>
                <p className="mt-1.5 italic">“{v.example}”</p>
                {v.when_to_use && <p className="mt-1.5 text-xs text-muted-foreground">Use it: {v.when_to_use}</p>}
              </div>
            ))}
          </div>
          {content && content.vocabulary_to_practice.length > 0 && (
            <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
              <span className="text-muted-foreground">Words to practise:</span>
              {content.vocabulary_to_practice.map((w) => (
                <Badge key={w} variant="primary">
                  {w}
                </Badge>
              ))}
            </div>
          )}
        </Section>
      )}

      {m && (
        <Section title="Fluency measurements" description="Counted directly from your transcript and speaking time.">
          <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
            <Metric label="Your turns" value={String(m.turns)} />
            <Metric label="Words per turn" value={m.avg_words_per_turn.toFixed(1)} />
            <Metric label="Filler words" value={`${m.filler_count} (${m.fillers_per_100_words.toFixed(1)}/100 words)`} />
            <Metric
              label="Speaking rate"
              value={m.words_per_minute != null ? `${Math.round(m.words_per_minute)} wpm` : "Not measured"}
              hint={m.words_per_minute == null ? "Speaking time wasn't captured for enough turns" : undefined}
            />
          </div>
          {content && content.fluency_observations.length > 0 && (
            <ul className="mt-4 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
              {content.fluency_observations.map((o, i) => (
                <li key={i}>{o}</li>
              ))}
            </ul>
          )}
        </Section>
      )}

      {content && content.exercises.length > 0 && (
        <Section icon={Dumbbell} title="Exercises for next time">
          <ol className="space-y-3 text-sm">
            {content.exercises.map((e, i) => (
              <li key={i} className="rounded-lg border border-border p-3">
                <div className="font-medium">
                  {i + 1}. {e.title}
                </div>
                <p className="mt-1 text-muted-foreground">{e.instructions}</p>
                {e.example && <p className="mt-1 italic">“{e.example}”</p>}
              </li>
            ))}
          </ol>
        </Section>
      )}

      {content?.next_topic && (
        <Card className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="text-xs uppercase tracking-wide text-muted-foreground">Recommended next topic</div>
            <div className="mt-1 font-medium">{content.next_topic.title}</div>
            <p className="mt-0.5 text-sm text-muted-foreground">{content.next_topic.reason}</p>
          </div>
          <Button asChild>
            <Link to={`/practice?topic=${content.next_topic.topic_key}`}>
              Start this topic <ArrowRight />
            </Link>
          </Button>
        </Card>
      )}
    </div>
  );
}

function ScoreCard({ score, cefr }: { score: Score; cefr: string | null }) {
  const v = score.value;
  const tone = v == null ? "text-muted-foreground" : v >= 80 ? "text-success" : v >= 60 ? "text-primary" : "text-warning";
  return (
    <Card className={score.key === "overall" ? "col-span-2 p-4 md:col-span-1" : "p-4"} title={score.methodology} data-testid={`score-${score.key}`}>
      <div className="text-xs text-muted-foreground">{score.label}</div>
      <div className={`mt-1 text-2xl font-semibold tabular-nums ${tone}`}>
        {v == null ? <span className="text-base font-medium">Not assessed</span> : v}
        {v != null && cefr && <span className="ml-2 align-middle text-xs font-medium text-muted-foreground">≈ {cefr}</span>}
      </div>
      <div className="mt-1 text-xs leading-snug text-muted-foreground">{score.methodology}</div>
    </Card>
  );
}

function Metric({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-lg bg-muted/60 p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-0.5 font-medium">{value}</div>
      {hint && <div className="mt-0.5 text-xs text-muted-foreground">{hint}</div>}
    </div>
  );
}

function Section({
  icon: Icon,
  title,
  description,
  action,
  children,
}: {
  icon?: typeof Star;
  title: string;
  description?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-3">
        <div>
          <CardTitle className="flex items-center gap-2">
            {Icon && <Icon className="size-4 text-primary" />}
            {title}
          </CardTitle>
          {description && <CardDescription>{description}</CardDescription>}
        </div>
        {action}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}
