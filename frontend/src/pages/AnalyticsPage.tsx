import { Link } from "react-router-dom";
import { BookA, CheckCircle2, Flame, MessagesSquare, Mic, Presentation, Timer } from "lucide-react";
import { ScoreTrendChart } from "@/components/charts/ScoreTrendChart";
import { WeeklyPracticeChart } from "@/components/charts/WeeklyPracticeChart";
import { PageContainer, PageHeader } from "@/components/PageHeader";
import { MistakeList } from "@/components/progress/MistakeList";
import { Recommendations } from "@/components/progress/Recommendations";
import { LoadError, Loading } from "@/components/QueryState";
import { StatCard } from "@/components/StatCard";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useAnalytics } from "@/hooks/queries";
import { cn } from "@/lib/utils";

export function AnalyticsPage() {
  const { data, isLoading, error } = useAnalytics();

  return (
    <PageContainer wide>
      <PageHeader title="Progress Analytics" description="How your English is changing over time. Every number comes from your saved sessions and reports." />
      {isLoading ? (
        <Loading />
      ) : error ? (
        <LoadError error={error} />
      ) : data!.total_sessions === 0 ? (
        <Card className="flex flex-col items-center gap-3 px-6 py-14 text-center">
          <MessagesSquare className="size-8 text-muted-foreground" />
          <div className="text-sm font-medium">No progress to show yet</div>
          <p className="max-w-sm text-sm text-muted-foreground">Have a few conversations with your coach. Your trends, streak and recurring mistakes will appear here.</p>
          <Button asChild className="mt-2">
            <Link to="/practice">
              <Mic /> Start practising
            </Link>
          </Button>
        </Card>
      ) : (
        <AnalyticsBody />
      )}
    </PageContainer>
  );
}

function AnalyticsBody() {
  const a = useAnalytics().data!;
  const m = a.mistakes;
  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Practice streak"
          value={`${a.streak.current_days} day${a.streak.current_days === 1 ? "" : "s"}`}
          hint={`Longest ${a.streak.longest_days} · ${a.streak.active_days_last_30} active day${a.streak.active_days_last_30 === 1 ? "" : "s"} in the last 30`}
          icon={Flame}
        />
        <StatCard label="Speaking time" value={`${a.total_minutes} min`} hint={`${a.total_sessions} sessions · ${a.analysed_sessions} analysed`} icon={Timer} />
        <StatCard
          label="Mistakes corrected"
          value={`${m.learned} of ${m.total}`}
          hint={m.attempts ? `${m.correct_attempts} of ${m.attempts} practice attempts correct` : "Marked as learned in the Mistake Notebook"}
          icon={CheckCircle2}
        />
        <StatCard label="Words learned" value={`${a.vocabulary_learned} of ${a.vocabulary_total}`} hint="From your Vocabulary notebook" icon={BookA} />
      </div>

      {a.improvement.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Improvement</CardTitle>
            <CardDescription>
              Average of your first {a.improvement[0].reports_compared} analysed sessions compared with your latest {a.improvement[0].reports_compared}.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {a.improvement.map((i) => (
              <div key={i.metric} className="rounded-lg bg-muted/60 p-3" data-testid={`improvement-${i.metric}`}>
                <div className="text-xs text-muted-foreground">{i.label}</div>
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="text-xl font-semibold tabular-nums">{i.recent}</span>
                  <span className={cn("text-sm font-medium tabular-nums", i.change > 0 ? "text-success" : i.change < 0 ? "text-danger" : "text-muted-foreground")}>
                    {i.change > 0 ? "+" : ""}
                    {i.change}
                  </span>
                </div>
                <div className="text-xs text-muted-foreground">was {i.earlier}</div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Weekly practice</CardTitle>
            <CardDescription>Minutes of conversation per week (last 12 weeks).</CardDescription>
          </CardHeader>
          <CardContent>
            <WeeklyPracticeChart weeks={a.weekly} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Scores over time</CardTitle>
            <CardDescription>Each point is one analysed session. Pronunciation isn't scored.</CardDescription>
          </CardHeader>
          <CardContent>
            {a.score_history.length < 2 ? (
              <p className="py-10 text-center text-sm text-muted-foreground">
                {a.score_history.length === 0 ? "No analysed sessions yet." : "One analysed session so far. The trend appears after the second."}
              </p>
            ) : (
              <ScoreTrendChart points={a.score_history} />
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Recurring mistakes</CardTitle>
            <CardDescription>Mistake types that came up in more than one session, and whether they're getting less frequent.</CardDescription>
          </CardHeader>
          <CardContent>
            {a.recurring_mistakes.length === 0 ? (
              <p className="text-sm text-muted-foreground">No mistake type has come up in more than one session yet.</p>
            ) : (
              <MistakeList items={a.recurring_mistakes} showTrend showExample />
            )}
          </CardContent>
        </Card>
        <Recommendations items={a.recommendations} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Weekly progress</CardTitle>
          <CardDescription>Week by week, newest first. Scores are averages of that week's reports.</CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs text-muted-foreground">
                <th className="py-2 pr-4 font-medium">Week of</th>
                <th className="py-2 pr-4 text-right font-medium">Sessions</th>
                <th className="py-2 pr-4 text-right font-medium">Minutes</th>
                <th className="py-2 pr-4 text-right font-medium">Sentence attempts</th>
                <th className="py-2 pr-4 text-right font-medium">Grammar</th>
                <th className="py-2 pr-4 text-right font-medium">Vocabulary</th>
                <th className="py-2 text-right font-medium">Fluency</th>
              </tr>
            </thead>
            <tbody>
              {[...a.weekly]
                .reverse()
                .filter((w, i) => i === 0 || w.sessions > 0 || w.sentences_practised > 0)
                .map((w) => (
                  <tr key={w.week_start} className="border-b border-border last:border-0 tabular-nums">
                    <td className="py-2 pr-4">{new Date(`${w.week_start}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}</td>
                    <td className="py-2 pr-4 text-right">{w.sessions}</td>
                    <td className="py-2 pr-4 text-right">{w.minutes}</td>
                    <td className="py-2 pr-4 text-right">{w.sentences_practised}</td>
                    <td className="py-2 pr-4 text-right">{w.grammar ?? "–"}</td>
                    <td className="py-2 pr-4 text-right">{w.vocabulary ?? "–"}</td>
                    <td className="py-2 text-right">{w.fluency ?? "–"}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="flex flex-col gap-3 py-5 sm:flex-row sm:items-center">
          <Presentation className="size-5 shrink-0 text-primary" aria-hidden />
          <div className="flex-1">
            <p className="font-medium">Body language progress</p>
            <p className="text-sm text-muted-foreground">Camera framing, head and shoulder trends from AI Presentation Coach live in its own Progress tab.</p>
          </div>
          <Button asChild variant="secondary" size="sm">
            <Link to="/presentation?tab=progress">Open Presentation progress</Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
