import { useState } from "react";
import { WeeklyMinutesChart } from "@/components/charts/LazyCharts";
import { dateText, minutesText, plural } from "@/components/learning/actions";
import { SegmentedTabs } from "@/components/SegmentedTabs";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { ActivityPeriod, LearningAnalytics } from "@/types/analytics";

const TABS = [
  { key: "weeks", label: "Weeks" },
  { key: "months", label: "Months" },
] as const satisfies { key: "weeks" | "months"; label: string }[];
const COLUMNS = [
  ["active_days", "Active days"], ["sessions", "Study sessions"], ["topics", "Topics completed"], ["quizzes", "Quizzes"], ["explanations", "Explanations"], ["tasks", "Hands-on tasks"], ["revisions", "Revisions"],
] as const;
const month = (start: string) => new Date(`${start}T00:00:00`).toLocaleDateString(undefined, { month: "short", year: "numeric" });
const details = (p: ActivityPeriod) => COLUMNS.filter(([key]) => p[key] > 0).map(([key, label]) => `${label}: ${p[key]}`);

/** Measured time as bars, everything else as a table: seven counts in one chart would be hard to read. */
export function ActivityCard({ data: a }: { data: LearningAnalytics }) {
  const [by, setBy] = useState<"weeks" | "months">("weeks");
  const periods = a[by];
  const name = (p: ActivityPeriod) => (by === "months" ? month(p.start) : `Week of ${dateText(p.start)}`);
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-60">
          <CardTitle as="h2">Learning activity</CardTitle>
          <CardDescription>
            {a.measured_since
              ? `Study time is measured since ${dateText(a.measured_since)}, only while a lesson or revision is open and you are using it.`
              : "Study time is measured while a lesson or revision is open and you are using it. Nothing is measured yet."}{" "}
            {a.totals.unmeasured_days > 0 && `On ${plural(a.totals.unmeasured_days, "active day")} no time was measured, so the real time is higher. It is not estimated.`}
          </CardDescription>
        </div>
        <SegmentedTabs label="Group by" tabs={[...TABS]} value={by} onChange={setBy} />
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {a.totals.minutes > 0 && (
          <WeeklyMinutesChart
            label={`Minutes studied per ${by === "weeks" ? "week" : "month"}`}
            height={200}
            weeks={periods.map((p) => ({ week_start: p.start, label: by === "months" ? month(p.start) : undefined, minutes: p.minutes, details: details(p) }))}
          />
        )}
        <div className="max-h-80 overflow-auto" tabIndex={0} role="region" aria-label="Activity table">
          <table className="w-full min-w-[44rem] text-sm">
            <thead>
              <tr className="border-b border-border text-xs text-muted-foreground">
                <th className="py-1.5 pr-3 text-left font-medium">{by === "weeks" ? "Week" : "Month"}</th>
                <th className="py-1.5 pr-3 text-right font-medium">Measured time</th>
                {COLUMNS.map(([key, label]) => (
                  <th key={key} className="py-1.5 pr-3 text-right font-medium">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[...periods].reverse().map((p) => (
                <tr key={p.start} className="border-b border-border last:border-0">
                  <th scope="row" className="whitespace-nowrap py-1.5 pr-3 text-left font-normal">
                    {name(p)}
                  </th>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{p.minutes > 0 ? minutesText(p.minutes) : "–"}</td>
                  {COLUMNS.map(([key]) => (
                    <td key={key} className="py-1.5 pr-3 text-right tabular-nums">
                      {p[key]}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-muted-foreground">A study session is one topic studied on one day for at least a minute. The first and last row can be cut by the chosen dates.</p>
      </CardContent>
    </Card>
  );
}
