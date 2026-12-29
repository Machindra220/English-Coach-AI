import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { CalendarDays, CheckCircle2, ListChecks, MessageCircle, Plus, Timer, TrendingUp } from "lucide-react";
import { ActivityCard } from "@/components/analytics/ActivityCard";
import { AiUse } from "@/components/analytics/AiUse";
import { Gaps, Recommendations } from "@/components/analytics/ActionList";
import { SummaryCard } from "@/components/analytics/SummaryCard";
import { TopicTable } from "@/components/analytics/TopicTable";
import { Trends } from "@/components/analytics/Trends";
import { FIELD, isoDay } from "@/components/journal/fields";
import { minutesText, plural } from "@/components/learning/actions";
import { StudioTabs } from "@/components/learning/StudioTabs";
import { PageContainer, PageHeader } from "@/components/PageHeader";
import { LoadError, Loading } from "@/components/QueryState";
import { StatCard } from "@/components/StatCard";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useLearningAnalytics } from "@/hooks/analyticsQueries";
import type { AnalyticsFilter, LearningAnalytics } from "@/types/analytics";

const RANGES = { "30": "Last 30 days", "90": "Last 90 days", "365": "Last 12 months", all: "All time", own: "Choose dates" };
type Range = keyof typeof RANGES;

function startOf(range: Range): string | undefined {
  const days = Number(range);
  if (!days) return undefined;
  const d = new Date();
  d.setDate(d.getDate() - days + 1);
  return isoDay(d);
}

/** Every number is counted by the server from saved results. Opening the page uses no AI. */
export function LearningAnalyticsPage() {
  const [range, setRange] = useState<Range>("30");
  const [dates, setDates] = useState<{ start?: string; end?: string }>({});
  const [course, setCourse] = useState<number>();
  const filter: AnalyticsFilter = { ...(range === "own" ? dates : { start: startOf(range) }), collection_id: course };
  const { data, error, isPlaceholderData } = useLearningAnalytics(filter);
  const nothing = data && data.first_day === null && data.topics.length === 0;
  return (
    <PageContainer wide>
      <PageHeader title="Learning analytics" description="How your learning is going, counted from your saved results. This page uses no AI unless you ask for a summary." />
      <StudioTabs />
      {(data || error) && (
        <div className="mb-6 flex flex-wrap items-end gap-3">
          <Filter label="Dates">
            <select className={`${FIELD} h-9 text-foreground`} value={range} onChange={(e) => setRange(e.target.value as Range)}>
              {Object.entries(RANGES).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </Filter>
          {range === "own" && (
            <>
              <Filter label="From">
                <Input type="date" className="text-foreground" value={dates.start ?? ""} max={dates.end ?? isoDay()} onChange={(e) => setDates({ ...dates, start: e.target.value || undefined })} />
              </Filter>
              <Filter label="To">
                <Input type="date" className="text-foreground" value={dates.end ?? ""} min={dates.start} max={isoDay()} onChange={(e) => setDates({ ...dates, end: e.target.value || undefined })} />
              </Filter>
            </>
          )}
          {data && data.collections.length > 1 && (
            <Filter label="Course">
              <select className={`${FIELD} h-9 max-w-64 text-foreground`} value={course ?? ""} onChange={(e) => setCourse(Number(e.target.value) || undefined)}>
                <option value="">All courses</option>
                {data.collections.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </select>
            </Filter>
          )}
        </div>
      )}
      {error ? (
        <LoadError error={error} />
      ) : !data ? (
        <Loading />
      ) : nothing ? (
        <Card className="flex flex-col items-center gap-3 px-6 py-14 text-center">
          <TrendingUp className="size-8 text-muted-foreground" aria-hidden />
          <div className="text-sm font-medium">Nothing to show yet</div>
          <p className="max-w-md text-sm text-muted-foreground">Study a topic and take a quiz. Your activity, levels and next steps then appear here. Nothing is estimated or filled in.</p>
          <Button asChild className="mt-2">
            <Link to="/learning/new">
              <Plus /> Add material
            </Link>
          </Button>
        </Card>
      ) : (
        <div aria-busy={isPlaceholderData} className={isPlaceholderData ? "opacity-60 transition-opacity" : undefined}>
          <Body data={data} filter={filter} />
        </div>
      )}
    </PageContainer>
  );
}

function Filter({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex min-w-0 flex-col gap-1 text-xs text-muted-foreground">
      {label}
      {children}
    </label>
  );
}

function Section({ title, text, children }: { title: string; text?: string; children: ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2">{title}</CardTitle>
        {text && <CardDescription>{text}</CardDescription>}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

function Body({ data: a, filter }: { data: LearningAnalytics; filter: AnalyticsFilter }) {
  const t = a.totals;
  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Measured study time" value={minutesText(t.minutes)} hint={plural(t.sessions, "study session")} icon={Timer} />
        <StatCard label="Active days" value={String(t.active_days)} hint={t.unmeasured_days > 0 ? `${t.unmeasured_days} without measured time` : undefined} icon={CalendarDays} />
        <StatCard label="Topics completed" value={String(t.topics)} hint={`${plural(t.revisions, "revision")} by reading`} icon={CheckCircle2} />
        <StatCard label="Checks" value={plural(t.quizzes, "quiz", "quizzes")} hint={`${plural(t.explanations, "explanation")} aloud · ${plural(t.tasks, "hands-on task")}`} icon={ListChecks} />
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Section title="Recommended next" text="From your latest results, each with its reason.">
          {a.recommendations.length > 0 ? <Recommendations items={a.recommendations} /> : <p className="text-sm text-muted-foreground">Make a learning plan for a course, and the next step appears here.</p>}
        </Section>
        <Section title="Knowledge gaps" text="Topics that need attention now, with one step for each.">
          {a.gaps.length > 0 ? <Gaps items={a.gaps} /> : <p className="text-sm text-muted-foreground">No gap found in your results so far.</p>}
        </Section>
      </div>
      {a.first_day && <ActivityCard data={a} />}
      <Section title="Understanding of topics" text="The situation today, independent of the chosen dates.">
        <TopicTable data={a} />
      </Section>
      <Trends data={a} />
      {a.repeated_mistakes.length > 0 && (
        <Section title="Repeated mistakes" text="Still open: answered wrongly on more than one day, or missing in more than one explanation.">
          <ul className="divide-y divide-border text-sm">
            {a.repeated_mistakes.map((m, i) => (
              <li key={i} className="flex gap-3 py-2 first:pt-0 last:pb-0">
                {m.kind === "quiz" ? <ListChecks className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden /> : <MessageCircle className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />}
                <div className="min-w-0">
                  <div className="break-words">{m.text}</div>
                  <div className="break-words text-xs text-muted-foreground">
                    {m.topic} · {m.kind === "quiz" ? `wrong on ${m.times} days` : `not explained in ${m.times} attempts`}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </Section>
      )}
      <SummaryCard />
      <AiUse filter={filter} />
    </div>
  );
}
