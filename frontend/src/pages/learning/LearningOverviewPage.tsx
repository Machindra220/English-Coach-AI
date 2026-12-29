import { Link } from "react-router-dom";
import { CheckCircle2, Flame, GraduationCap, Plus, RotateCcw, Sparkles, Timer } from "lucide-react";
import { WeeklyMinutesChart } from "@/components/charts/LazyCharts";
import { KINDS, dayTitle, preview } from "@/components/journal/fields";
import { dateText, minutesText as minutes, plural as count } from "@/components/learning/actions";
import { latestOf } from "@/components/learning/format";
import { TodaysGoal } from "@/components/goals/TodaysGoal";
import { ContinueCard, RevisionCard } from "@/components/learning/StudioCards";
import { StudioTabs } from "@/components/learning/StudioTabs";
import { PageContainer, PageHeader } from "@/components/PageHeader";
import { LoadError, Loading } from "@/components/QueryState";
import { StatCard } from "@/components/StatCard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useLatestEntries, useLearningActivity } from "@/hooks/journalQueries";
import { useCollections } from "@/hooks/learningQueries";
import type { ActivityWeek, LearningActivity } from "@/types/journal";

const details = (w: ActivityWeek) =>
  [
    w.active_days > 0 && count(w.active_days, "active day"),
    w.topics > 0 && `${count(w.topics, "topic")} completed`,
    w.quizzes > 0 && count(w.quizzes, "quiz", "quizzes"),
    w.tasks > 0 && count(w.tasks, "hands-on task"),
    w.explanations > 0 && `${count(w.explanations, "topic")} explained aloud`,
  ].filter((x) => x !== false);

/** What was done, what is next. Every number comes from saved records; no AI. */
export function LearningOverviewPage() {
  const collections = useCollections();
  const activity = useLearningActivity();
  const latest = latestOf(collections.data?.items ?? []);
  const error = collections.error ?? activity.error;
  return (
    <PageContainer>
      <PageHeader
        title="Learning overview"
        description="What you did in the AI Learning Studio and what comes next."
        actions={
          <Button asChild variant="secondary">
            <Link to="/learning/journal?reflect=1">
              <Sparkles /> Help me reflect
            </Link>
          </Button>
        }
      />
      <StudioTabs />
      {error ? (
        <LoadError error={error} />
      ) : !collections.data || !activity.data ? (
        <Loading />
      ) : (
        <div className="flex flex-col gap-6">
          {latest ? (
            <ContinueCard collection={latest} />
          ) : (
            <Card className="flex flex-wrap items-center justify-between gap-4 p-5">
              <div className="flex items-center gap-3 text-sm">
                <GraduationCap className="size-6 shrink-0 text-muted-foreground" aria-hidden />
                Add a book, notes or a repository to start learning.
              </div>
              <Button asChild>
                <Link to="/learning/new">
                  <Plus /> Add material
                </Link>
              </Button>
            </Card>
          )}
          <TodaysGoal />
          <RevisionCard />
          <Numbers activity={activity.data} />
          <LatestEntries />
        </div>
      )}
    </PageContainer>
  );
}

function Numbers({ activity: a }: { activity: LearningActivity }) {
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Study time this week" value={minutes(a.minutes_this_week)} hint={`${minutes(a.minutes_today)} today · ${minutes(a.minutes_last_30_days)} in 30 days`} icon={Timer} />
        <StatCard label="Learning streak" value={count(a.current_streak, "day")} hint={`Longest ${a.longest_streak} · ${count(a.active_days_last_30, "active day")} in the last 30`} icon={Flame} />
        <StatCard label="Topics completed" value={String(a.topics_completed)} hint={`${count(a.quizzes, "quiz", "quizzes")} · ${count(a.tasks_done, "hands-on task")}${a.explanations > 0 ? ` · ${count(a.explanations, "explanation")} aloud` : ""}`} icon={CheckCircle2} />
        <StatCard label="Topics to revise" value={String(a.topics_to_revise)} hint="Due today or earlier" icon={RotateCcw} />
      </div>
      <Card>
        <CardHeader>
          <CardTitle as="h2">Study time per week</CardTitle>
          <CardDescription>
            {a.measured_since
              ? `Measured since ${dateText(a.measured_since)}, only while a lesson or revision is open and you are using it. Earlier study time isn't known.`
              : "Measured while a lesson or revision is open and you are using it. Nothing is measured yet, and earlier study time isn't known."}
          </CardDescription>
        </CardHeader>
        {a.measured_since && (
          <CardContent>
            <WeeklyMinutesChart label="Minutes studied per week" height={200} weeks={a.weeks.map((w) => ({ week_start: w.week_start, minutes: w.minutes, details: details(w) }))} />
          </CardContent>
        )}
      </Card>
    </>
  );
}

function LatestEntries() {
  const { data } = useLatestEntries();
  if (!data || data.items.length === 0) return null;
  return (
    <section aria-labelledby="latest">
      <div className="mb-3 flex items-baseline justify-between gap-2">
        <h2 id="latest" className="text-sm font-semibold">
          Latest journal entries
        </h2>
        <Link to="/learning/journal" className="text-sm text-primary hover:underline">
          Open the journal
        </Link>
      </div>
      <ul className="divide-y divide-border rounded-xl border border-border bg-surface text-sm">
        {data.items.map((e) => (
          <li key={e.id} className="p-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="break-words font-medium">{e.title}</span>
              <Badge>{KINDS[e.kind]}</Badge>
              <span className="text-xs text-muted-foreground">{dayTitle(e.day)}</span>
            </div>
            <p className="mt-1 line-clamp-2 break-words text-muted-foreground">{preview(e)}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
