import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { WeekStat } from "@/types/api";
import { shortDate, useChartTheme } from "./chartTheme";

/** Minutes practised per week (one series, so no legend). */
export function WeeklyPracticeChart({ weeks, height = 220 }: { weeks: WeekStat[]; height?: number }) {
  const CHART = useChartTheme();
  const data = weeks.map((w) => ({ ...w, label: shortDate(w.week_start) }));
  return (
    <div style={{ height }} role="img" aria-label={`Minutes practised per week: ${weeks.map((w) => `${shortDate(w.week_start)} ${w.minutes}`).join(", ")}`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: -18 }} barCategoryGap="25%">
          <CartesianGrid vertical={false} stroke={CHART.grid} />
          <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: CHART.axis, fontSize: 11 }} interval="preserveStartEnd" minTickGap={12} />
          <YAxis tickLine={false} axisLine={false} tick={{ fill: CHART.axis, fontSize: 11 }} allowDecimals={false} width={44} />
          <Tooltip cursor={{ fill: "rgba(100,116,139,0.08)" }} content={<WeekTooltip />} />
          <Bar dataKey="minutes" fill={CHART.bar} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function WeekTooltip({ active, payload }: { active?: boolean; payload?: { payload: WeekStat & { label: string } }[] }) {
  if (!active || !payload?.length) return null;
  const w = payload[0].payload;
  return (
    <div className="rounded-md border border-border bg-surface px-3 py-2 text-xs shadow-card">
      <div className="font-medium">Week of {w.label}</div>
      <div className="mt-1 text-muted-foreground">
        {w.minutes} min · {w.sessions} session{w.sessions === 1 ? "" : "s"}
      </div>
      {w.sentences_practised > 0 && <div className="text-muted-foreground">{w.sentences_practised} sentence attempts</div>}
    </div>
  );
}
