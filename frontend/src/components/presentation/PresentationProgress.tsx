import { useState } from "react";
import { CalendarRange, Clock, Presentation, TrendingUp } from "lucide-react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Alert } from "@/components/Alert";
import { SegmentedTabs } from "@/components/SegmentedTabs";
import { StatCard } from "@/components/StatCard";
import { Card } from "@/components/ui/card";
import { shortDate, useChartTheme } from "@/components/charts/chartTheme";
import { usePresentationProgress } from "@/hooks/queries";
import type {
  PresentationArea,
  PresentationMode,
  PresentationProgressPoint,
} from "@/types/api";
import { MODE_LABEL } from "./modes";

const RANGES = [
  { key: "30", label: "30 days", days: 30 },
  { key: "90", label: "90 days", days: 90 },
  { key: "all", label: "All time", days: undefined },
] as const;

const AREA_LABEL: Record<PresentationArea, string> = {
  framing: "Camera framing",
  head: "Head position",
  posture: "Posture",
  movement: "Movement",
  hands: "Hands",
  lighting: "Lighting",
};

/** Minimum usable sessions before a trend is drawn. */
const MIN_FOR_TREND = 3;

type ModeFilter = PresentationMode | "all";

/** Body-language progress over time, from the stored session numbers. */
export function PresentationProgress() {
  const [mode, setMode] = useState<ModeFilter>("all");
  const [range, setRange] = useState<(typeof RANGES)[number]["key"]>("90");
  const days = RANGES.find((r) => r.key === range)?.days;
  const q = usePresentationProgress(mode === "all" ? undefined : mode, days);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <div className="max-w-full overflow-x-auto">
          <SegmentedTabs
            label="Mode"
            tabs={[
              { key: "all", label: "All modes" },
              { key: "interview", label: MODE_LABEL.interview },
              { key: "presentation", label: MODE_LABEL.presentation },
              { key: "meeting", label: MODE_LABEL.meeting },
              { key: "camera_only", label: MODE_LABEL.camera_only },
            ]}
            value={mode}
            onChange={setMode}
          />
        </div>
        <SegmentedTabs
          label="Time range"
          tabs={RANGES.map((r) => ({ key: r.key, label: r.label }))}
          value={range}
          onChange={setRange}
        />
      </div>

      {q.isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
      {q.error && <Alert tone="error" title="Couldn't load your progress" />}
      {q.data && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              label="Sessions"
              value={String(q.data.sessions)}
              hint={`${q.data.usable_sessions} with enough camera data`}
              icon={Presentation}
            />
            <StatCard
              label="Practice time"
              value={`${q.data.practice_minutes} min`}
              icon={Clock}
            />
            <StatCard
              label="This month"
              value={`${q.data.this_month_minutes} min`}
              hint={`Last month: ${q.data.last_month_minutes} min`}
              icon={CalendarRange}
            />
            <StatCard
              label="Facing the camera"
              value={latestAverage(q.data.points)}
              hint="Average of your last 3 sessions"
              icon={TrendingUp}
            />
          </div>

          {q.data.usable_sessions < MIN_FOR_TREND ? (
            <Card className="p-5 text-sm text-muted-foreground">
              Trends appear after {MIN_FOR_TREND} sessions with enough camera
              data ({q.data.usable_sessions} so far in this view). Sessions
              marked “not enough data” are counted above but not drawn.
            </Card>
          ) : (
            <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
              <Card className="p-5">
                <h3 className="font-semibold">Head and shoulders over time</h3>
                <p className="mb-3 text-sm text-muted-foreground">
                  % of analysed time per session. Gaps mean it wasn't measured
                  in that session.
                </p>
                <TrendChart points={q.data.points} />
              </Card>
              <Card className="p-5">
                <h3 className="font-semibold">
                  Most frequent things to work on
                </h3>
                <p className="mb-3 text-sm text-muted-foreground">
                  How many sessions listed each area in their summary.
                </p>
                {q.data.frequent_areas.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    Nothing came up more than once. Nice work.
                  </p>
                ) : (
                  <ul className="space-y-2.5">
                    {q.data.frequent_areas.map((a) => (
                      <li key={a.area} className="text-sm">
                        <div className="flex justify-between">
                          <span>{AREA_LABEL[a.area] ?? a.area}</span>
                          <span className="tabular-nums text-muted-foreground">
                            {a.sessions} of {q.data!.usable_sessions}
                          </span>
                        </div>
                        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
                          <div
                            className="h-full rounded-full bg-primary"
                            style={{
                              width: `${Math.min(100, (a.sessions / Math.max(1, q.data!.usable_sessions)) * 100)}%`,
                            }}
                          />
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function latestAverage(points: PresentationProgressPoint[]): string {
  const vals = points
    .map((p) => p.facing_camera_pct)
    .filter((v): v is number => v != null)
    .slice(-3);
  if (!vals.length) return "–";
  return `${Math.round(vals.reduce((a, b) => a + b, 0) / vals.length)}%`;
}

const SERIES = [
  { key: "facing_camera_pct", label: "Facing the camera", slot: "grammar" },
  { key: "shoulders_level_pct", label: "Shoulders level", slot: "fluency" },
  {
    key: "looking_down_pct",
    label: "Head down (lower is better)",
    slot: "vocabulary",
  },
] as const;

function TrendChart({ points }: { points: PresentationProgressPoint[] }) {
  const C = useChartTheme();
  const [asTable, setAsTable] = useState(false);
  const data = points.map((p, i) => ({
    ...p,
    idx: i + 1,
    label: shortDate(p.started_at),
  }));
  const series = SERIES.map((s) => ({ ...s, color: C.series[s.slot] }));
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <ul
          className="flex flex-wrap gap-3 text-xs text-muted-foreground"
          aria-label="Legend"
        >
          {series.map((s) => (
            <li key={s.key} className="inline-flex items-center gap-1.5">
              <span
                className="inline-block h-0.5 w-3 rounded"
                style={{ background: s.color }}
              />
              {s.label}
            </li>
          ))}
        </ul>
        <button
          type="button"
          className="text-xs text-primary hover:underline"
          onClick={() => setAsTable((v) => !v)}
        >
          {asTable ? "Show chart" : "Show as table"}
        </button>
      </div>
      {asTable ? (
        <div className="max-h-64 overflow-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs text-muted-foreground">
                <th className="py-1.5 pr-3 font-medium">Session</th>
                {series.map((s) => (
                  <th
                    key={s.key}
                    className="py-1.5 pr-3 text-right font-medium"
                  >
                    {s.label}
                  </th>
                ))}
                <th className="py-1.5 pr-3 text-right font-medium">
                  Out of frame / min
                </th>
              </tr>
            </thead>
            <tbody>
              {[...data].reverse().map((p) => (
                <tr key={p.id} className="border-b border-border last:border-0">
                  <td className="py-1.5 pr-3">
                    {p.label} ·{" "}
                    <span className="text-muted-foreground">
                      {MODE_LABEL[p.mode]}
                    </span>
                  </td>
                  {series.map((s) => (
                    <td
                      key={s.key}
                      className="py-1.5 pr-3 text-right tabular-nums"
                    >
                      {fmt(p[s.key])}
                    </td>
                  ))}
                  <td className="py-1.5 pr-3 text-right tabular-nums">
                    {p.out_of_frame_per_min ?? "–"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div
          style={{ height: 240 }}
          role="img"
          aria-label="Head and shoulder measurements per session. Use “Show as table” for the numbers."
        >
          <ResponsiveContainer width="100%" height="100%">
            <LineChart
              data={data}
              margin={{ top: 8, right: 12, bottom: 0, left: 0 }}
            >
              <CartesianGrid vertical={false} stroke={C.grid} />
              <XAxis
                dataKey="idx"
                tickFormatter={(i: number) => data[i - 1]?.label ?? ""}
                tickLine={false}
                axisLine={false}
                tick={{ fill: C.axis, fontSize: 11 }}
                minTickGap={16}
              />
              <YAxis
                domain={[0, 100]}
                ticks={[0, 25, 50, 75, 100]}
                tickFormatter={(v: number) => `${v}%`}
                tickLine={false}
                axisLine={false}
                tick={{ fill: C.axis, fontSize: 11 }}
                width={44}
              />
              <Tooltip
                cursor={{ stroke: C.axis, strokeWidth: 1 }}
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const p = payload[0].payload as (typeof data)[number];
                  return (
                    <div className="rounded-md border border-border bg-surface px-3 py-2 text-xs shadow-card">
                      <div className="font-medium">
                        {p.label} · {MODE_LABEL[p.mode]}
                      </div>
                      <ul className="mt-1 space-y-0.5">
                        {series.map((s) => (
                          <li key={s.key} className="flex items-center gap-2">
                            <span
                              className="inline-block h-0.5 w-3 rounded"
                              style={{ background: s.color }}
                            />
                            <span className="text-muted-foreground">
                              {s.label}
                            </span>
                            <span className="ml-auto tabular-nums">
                              {fmt(p[s.key])}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  );
                }}
              />
              {series.map((s) => (
                <Line
                  key={s.key}
                  type="monotone"
                  dataKey={s.key}
                  name={s.label}
                  stroke={s.color}
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  connectNulls={false}
                  dot={
                    data.length <= 12
                      ? {
                          r: 4,
                          fill: s.color,
                          stroke: C.surface,
                          strokeWidth: 2,
                        }
                      : false
                  }
                  activeDot={{
                    r: 5,
                    fill: s.color,
                    stroke: C.surface,
                    strokeWidth: 2,
                  }}
                  isAnimationActive={false}
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}

const fmt = (v: number | null) =>
  v == null ? "not measured" : `${Math.round(v)}%`;
