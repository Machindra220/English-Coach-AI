import { Link } from "react-router-dom";
import { ArrowRight, BookA, CalendarCheck, Flame, GraduationCap, Mic, NotebookPen, SpellCheck, Timer, Waves } from "lucide-react";
import { ScoreTrendChart } from "@/components/charts/ScoreTrendChart";
import { WeeklyPracticeChart } from "@/components/charts/WeeklyPracticeChart";
import { MistakeList } from "@/components/progress/MistakeList";
import { Recommendations } from "@/components/progress/Recommendations";
import { ReportBadge } from "@/components/coaching/ReportBadge";
import { Alert } from "@/components/Alert";
import { PageContainer, PageHeader } from "@/components/PageHeader";
import { LoadError, Loading } from "@/components/QueryState";
import { SessionStatusBadge } from "@/components/SessionStatusBadge";
import { StatCard } from "@/components/StatCard";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useAnalytics, useProviders, useStats } from "@/hooks/queries";
import { formatMinutes, formatRelativeDay, levelLabel } from "@/utils/format";

export function DashboardPage() {
  const stats = useStats();
  const analytics = useAnalytics();
  const a = analytics.data;
  const providers = useProviders();
  const needsKey = providers.data && !providers.data.some((p) => p.status === "valid" || p.status === "unchecked");

  return (
    <PageContainer wide>
      <PageHeader
        title="Welcome back"
        description="Short, regular conversations build confidence fastest."
        actions={
          <Button asChild>
            <Link to="/practice">
              <Mic /> Start practice
            </Link>
          </Button>
        }
      />

      {needsKey && (
        <Alert tone="info" className="mb-6" title="One step before your first conversation">
          Add your OpenAI API key in{" "}
          <Link to="/settings" className="font-medium text-primary underline underline-offset-2">
            Settings
          </Link>
          .
        </Alert>
      )}

      {stats.isLoading ? (
        <Loading />
      ) : stats.error ? (
        <LoadError error={stats.error} />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Practice sessions" value={String(stats.data!.total_sessions)} hint={`${stats.data!.completed_sessions} completed`} icon={CalendarCheck} />
            <StatCard label="Speaking time" value={`${stats.data!.total_speaking_minutes} min`} hint="Total session time" icon={Timer} />
            <StatCard
              label="Practice streak"
              value={a ? `${a.streak.current_days} day${a.streak.current_days === 1 ? "" : "s"}` : "–"}
              hint={a ? (a.streak.practiced_today ? "You practised today" : a.streak.current_days ? "Practise today to keep it" : `Longest: ${a.streak.longest_days} days`) : undefined}
              icon={Flame}
            />
            <StatCard label="Selected level" value={levelLabel(stats.data!.current_level)} hint="Change it in Settings" icon={GraduationCap} />
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Grammar" value={scoreText(stats.data!.avg_grammar_score)} hint={scoreHint(stats.data!.analysed_sessions)} icon={SpellCheck} />
            <StatCard label="Vocabulary" value={scoreText(stats.data!.avg_vocabulary_score)} hint={scoreHint(stats.data!.analysed_sessions)} icon={BookA} />
            <StatCard label="Fluency" value={scoreText(stats.data!.avg_fluency_score)} hint={scoreHint(stats.data!.analysed_sessions)} icon={Waves} />
            <Link to="/vocabulary" className="rounded-xl focus-visible:outline-2 focus-visible:outline-ring">
              <StatCard
                label="Words learned"
                value={a ? String(a.vocabulary_learned) : "–"}
                hint={a ? `${a.vocabulary_total - a.vocabulary_learned} new word${a.vocabulary_total - a.vocabulary_learned === 1 ? "" : "s"} to learn` : undefined}
                icon={NotebookPen}
              />
            </Link>
          </div>

          {a && a.total_sessions > 0 && (
            <>
              <div className="mt-6 grid gap-6 lg:grid-cols-2">
                <Card>
                  <CardHeader className="flex-row items-center justify-between">
                    <CardTitle>Weekly practice (minutes)</CardTitle>
                    <Link to="/analytics" className="inline-flex items-center gap-1 text-sm text-primary hover:underline">
                      Analytics <ArrowRight className="size-3.5" />
                    </Link>
                  </CardHeader>
                  <CardContent>
                    <WeeklyPracticeChart weeks={a.weekly.slice(-8)} height={200} />
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader>
                    <CardTitle>Score trend</CardTitle>
                  </CardHeader>
                  <CardContent>
                    {a.score_history.length < 2 ? (
                      <p className="py-10 text-center text-sm text-muted-foreground">The trend appears after two analysed sessions.</p>
                    ) : (
                      <ScoreTrendChart points={a.score_history.slice(-12)} height={200} />
                    )}
                  </CardContent>
                </Card>
              </div>
              <div className="mt-6 grid gap-6 lg:grid-cols-2">
                <Recommendations items={a.recommendations} limit={3} />
                <Card>
                  <CardHeader className="flex-row items-center justify-between">
                    <CardTitle>Most frequent mistakes</CardTitle>
                    {stats.data!.sentences_to_practice > 0 && (
                      <Link to="/mistakes" className="inline-flex items-center gap-1 text-sm text-primary hover:underline">
                        {stats.data!.sentences_to_practice} to practise <ArrowRight className="size-3.5" />
                      </Link>
                    )}
                  </CardHeader>
                  <CardContent>
                    {a.top_mistakes.length === 0 ? (
                      <p className="text-sm text-muted-foreground">Mistakes from your feedback reports will be counted here.</p>
                    ) : (
                      <MistakeList items={a.top_mistakes.slice(0, 4)} />
                    )}
                  </CardContent>
                </Card>
              </div>
            </>
          )}

          <Card className="mt-6">
            <CardHeader className="flex-row items-center justify-between">
              <CardTitle>Recent sessions</CardTitle>
              {stats.data!.recent_sessions.length > 0 && (
                <Link to="/history" className="inline-flex items-center gap-1 text-sm text-primary hover:underline">
                  View all <ArrowRight className="size-3.5" />
                </Link>
              )}
            </CardHeader>
            <CardContent>
              {stats.data!.recent_sessions.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">
                  No sessions yet. Your first conversation will show up here.
                </p>
              ) : (
                <ul className="divide-y divide-border">
                  {stats.data!.recent_sessions.map((s) => (
                    <li key={s.id}>
                      <Link to={`/history/${s.id}`} className="-mx-2 flex items-center justify-between gap-3 rounded-md px-2 py-3 hover:bg-muted/50">
                        <div className="min-w-0">
                          <div className="truncate text-sm font-medium">{s.topic_title}</div>
                          <div className="text-xs text-muted-foreground">
                            {formatRelativeDay(s.started_at)} · {levelLabel(s.level)}
                          </div>
                        </div>
                        <div className="flex items-center gap-3">
                          <ReportBadge session={s} />
                          <span className="text-sm tabular-nums text-muted-foreground">{formatMinutes(s.duration_seconds)}</span>
                          <SessionStatusBadge status={s.status} />
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <p className="mt-6 text-xs text-muted-foreground">
            Scores are averages of your last 10 analysed sessions. They are estimates from your transcripts, not test results.
            Pronunciation isn't scored, because the current providers give no reliable pronunciation score. All numbers here come from your saved sessions.
          </p>
        </>
      )}
    </PageContainer>
  );
}

function scoreText(v: number | null) {
  return v == null ? "–" : String(v);
}

function scoreHint(analysed: number) {
  return analysed === 0 ? "After your first analysed session" : `Average of ${Math.min(analysed, 10)} report${analysed === 1 ? "" : "s"}`;
}
