import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { shortDate, useChartTheme } from "./chartTheme";

export interface WeekBar {
  week_start: string;
  minutes: number;
  /** Instead of the date, for example the month. */
  label?: string;
  /** Heading of the tooltip. */
  title?: string;
  /** More lines for the tooltip. */
  details: string[];
}

const compact = (n: number) => (n >= 1000 ? `${n / 1000}K` : String(n));

/** Minutes, or another amount, per week or another period (one series, so no legend). */
export function WeeklyMinutesChart({ weeks, label, height = 220, unit = "min" }: { weeks: WeekBar[]; label: string; height?: number; unit?: string }) {
  const CHART = useChartTheme();
  const data = weeks.map((w) => ({ ...w, title: w.title ?? w.label ?? `Week of ${shortDate(w.week_start)}`, label: w.label ?? shortDate(w.week_start) }));
  return (
    <div style={{ height }} role="img" aria-label={`${label}: ${data.map((w) => `${w.label} ${w.minutes}`).join(", ")}`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: data.some((w) => w.minutes > 90) ? -8 : -18 }} barCategoryGap="25%">
          <CartesianGrid vertical={false} stroke={CHART.grid} />
          <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: CHART.axis, fontSize: 11 }} interval="preserveStartEnd" minTickGap={12} />
          <YAxis tickLine={false} axisLine={false} tick={{ fill: CHART.axis, fontSize: 11 }} tickFormatter={compact} allowDecimals={false} width={44} />
          <Tooltip cursor={{ fill: "rgba(100,116,139,0.08)" }} content={<WeekTooltip unit={unit} />} />
          <Bar dataKey="minutes" fill={CHART.bar} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function WeekTooltip({ active, payload, unit }: { unit: string; active?: boolean; payload?: { payload: WeekBar & { title: string } }[] }) {
  if (!active || !payload?.length) return null;
  const w = payload[0].payload;
  return (
    <div className="rounded-md border border-border bg-surface px-3 py-2 text-xs shadow-card">
      <div className="font-medium">{w.title}</div>
      <div className="mt-1 text-muted-foreground">
        {w.minutes.toLocaleString()} {unit}
      </div>
      {w.details.map((d) => (
        <div key={d} className="text-muted-foreground">
          {d}
        </div>
      ))}
    </div>
  );
}
