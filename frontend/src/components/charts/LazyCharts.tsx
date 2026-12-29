/** The charts, downloaded after the page around them is visible: the chart library is larger than the rest of the dashboard. */
import { Suspense, lazy, type ComponentProps, type ReactNode } from "react";
import type { WeekStat } from "@/types/api";
import { PageErrorBoundary, loadWithRetry } from "@/lib/lazyPage";

const Score = lazy(() => loadWithRetry(() => import("./ScoreTrendChart")).then((m) => ({ default: m.ScoreTrendChart })));
const Weekly = lazy(() => loadWithRetry(() => import("./WeeklyPracticeChart")).then((m) => ({ default: m.WeeklyMinutesChart })));

export function LazyBlock({ height, children }: { height: number; children: ReactNode }) {
  return (
    <PageErrorBoundary fallback={<p className="text-sm text-muted-foreground">This part couldn't be downloaded. Reload the page to try again.</p>}>
      <Suspense fallback={<div style={{ height }} className="animate-pulse rounded-md bg-muted/60" role="status" aria-label="Loading chart" />}>{children}</Suspense>
    </PageErrorBoundary>
  );
}

export const ScoreTrendChart = (props: ComponentProps<typeof Score>) => (
  <LazyBlock height={props.height ?? 240}>
    <Score {...props} />
  </LazyBlock>
);

export const WeeklyMinutesChart = (props: ComponentProps<typeof Weekly>) => (
  <LazyBlock height={props.height ?? 220}>
    <Weekly {...props} />
  </LazyBlock>
);

/** Speaking practice. */
export const WeeklyPracticeChart = ({ weeks, height }: { weeks: WeekStat[]; height?: number }) => (
  <WeeklyMinutesChart
    label="Minutes practised per week"
    height={height}
    weeks={weeks.map((w) => ({
      week_start: w.week_start,
      minutes: w.minutes,
      details: [`${w.sessions} session${w.sessions === 1 ? "" : "s"}`, ...(w.sentences_practised > 0 ? [`${w.sentences_practised} sentence attempts`] : [])],
    }))}
  />
);

const Results = lazy(() => loadWithRetry(() => import("./ResultsChart")).then((m) => ({ default: m.ResultsChart })));

export const ResultsChart = (props: ComponentProps<typeof Results>) => (
  <LazyBlock height={props.height ?? 200}>
    <Results {...props} />
  </LazyBlock>
);
