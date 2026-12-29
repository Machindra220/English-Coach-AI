import { ResultsChart } from "@/components/charts/LazyCharts";
import { dateText, plural } from "@/components/learning/actions";
import { LEVELS } from "@/components/learning/levels";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { LearningAnalytics, TopicChange, Trend } from "@/types/analytics";

function TrendCard({ title, text, trend, need }: { title: string; text: string; trend: Trend; need: { results: number; days: number } }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2">{title}</CardTitle>
        <CardDescription>{text}</CardDescription>
      </CardHeader>
      <CardContent>
        {trend.enough ? (
          <ResultsChart points={trend.points} label={title} />
        ) : (
          <p className="text-sm text-muted-foreground">
            A trend needs at least {need.results} results on {need.days} different days. In these dates you have {plural(trend.results, "result")} on {plural(trend.days, "day")}.
          </p>
        )}
      </CardContent>
    </Card>
  );
}

const sentence = (c: TopicChange) =>
  `Your ${c.kind === "quiz" ? "quiz results" : "explanations"} for ${c.topic} went ${c.last > c.first ? "up" : "down"} from ${c.first}% to ${c.last}% across your last ${c.count} ${c.kind === "quiz" ? "quizzes" : "explanations"}.`;

export function Trends({ data: a }: { data: LearningAnalytics }) {
  const need = { results: a.trend_results, days: a.trend_days };
  const news = a.changes.length > 0 || a.level_changes.length > 0 || a.gaps_closed > 0;
  return (
    <>
      <div className="grid gap-6 lg:grid-cols-2">
        <TrendCard title="Quiz results" text="Average of each quiz, without questions repeated on the same day." trend={a.quiz_trend} need={need} />
        <TrendCard title="Explanations" text="Technical understanding when you explained a topic. English is not part of it." trend={a.explanation_trend} need={need} />
      </div>
      <Card>
        <CardHeader>
          <CardTitle as="h2">What changed</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">
          {!news && <p className="text-muted-foreground">No clear change in these dates. Changes appear after more quizzes, tasks and explanations on different days.</p>}
          {a.changes.length > 0 && (
            <ul className="flex flex-col gap-1">
              {a.changes.map((c) => (
                <li key={`${c.kind}${c.topic_id}`} className="break-words">
                  {sentence(c)}
                </li>
              ))}
            </ul>
          )}
          {a.gaps_closed > 0 && (
            <p>
              You closed {plural(a.gaps_closed, "gap")}: {a.gaps_closed === 1 ? "a question" : "questions"} you got wrong before and answered correctly on a later day.
            </p>
          )}
          {a.level_changes.length > 0 && (
            <div>
              <h3 className="text-xs font-medium text-muted-foreground">Level changes</h3>
              <ul className="mt-1 divide-y divide-border">
                {a.level_changes.map((l, i) => (
                  <li key={i} className="flex flex-wrap gap-x-3 py-1.5">
                    <span className="text-muted-foreground">{dateText(l.day)}</span>
                    <span className="break-words font-medium">{l.topic}</span>
                    <span>
                      {LEVELS[l.before].label} → {LEVELS[l.after].label}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </CardContent>
      </Card>
    </>
  );
}
