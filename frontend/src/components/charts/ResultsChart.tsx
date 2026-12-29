import { useState } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { TrendPoint } from "@/types/analytics";
import { shortDate, useChartTheme } from "./chartTheme";

type Point = TrendPoint & { idx: number };

/** Results in percent, in the order they were made. One series, so the title of the card names it. */
export function ResultsChart({ points, label, height = 200 }: { points: TrendPoint[]; label: string; height?: number }) {
  const CHART = useChartTheme();
  const [asTable, setAsTable] = useState(false);
  const data: Point[] = points.map((p, i) => ({ ...p, idx: i + 1 }));
  return (
    <div>
      <div className="mb-2 flex justify-end">
        <button type="button" className="text-xs text-primary hover:underline" onClick={() => setAsTable((v) => !v)}>
          {asTable ? "Show chart" : "Show as table"}
        </button>
      </div>
      {asTable ? (
        <div className="overflow-auto" style={{ maxHeight: height }} tabIndex={0} role="region" aria-label={label}>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs text-muted-foreground">
                <th className="py-1.5 pr-3 font-medium">Day</th>
                <th className="py-1.5 pr-3 font-medium">Topic</th>
                <th className="py-1.5 pr-3 text-right font-medium">Result</th>
              </tr>
            </thead>
            <tbody>
              {[...data].reverse().map((p) => (
                <tr key={p.idx} className="border-b border-border last:border-0">
                  <td className="whitespace-nowrap py-1.5 pr-3">{shortDate(p.day)}</td>
                  <td className="break-words py-1.5 pr-3">{p.topic}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{p.score}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div style={{ height }} role="img" aria-label={`${label}, from ${points[0].score}% to ${points[points.length - 1].score}%. Use “Show as table” for the numbers.`}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: -18 }}>
              <CartesianGrid vertical={false} stroke={CHART.grid} />
              <XAxis dataKey="idx" tickFormatter={(i: number) => (data[i - 1] ? shortDate(data[i - 1].day) : "")} tickLine={false} axisLine={false} tick={{ fill: CHART.axis, fontSize: 11 }} minTickGap={16} />
              <YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tickLine={false} axisLine={false} tick={{ fill: CHART.axis, fontSize: 11 }} width={44} />
              <Tooltip content={<ResultTooltip />} cursor={{ stroke: CHART.axis, strokeWidth: 1 }} />
              <Line
                type="linear"
                dataKey="score"
                stroke={CHART.bar}
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
                dot={data.length <= 20 ? { r: 4, fill: CHART.bar, stroke: CHART.surface, strokeWidth: 2 } : false}
                activeDot={{ r: 5, fill: CHART.bar, stroke: CHART.surface, strokeWidth: 2 }}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}

function ResultTooltip({ active, payload }: { active?: boolean; payload?: { payload: Point }[] }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <div className="max-w-64 rounded-md border border-border bg-surface px-3 py-2 text-xs shadow-card">
      <div className="break-words font-medium">{p.topic}</div>
      <div className="mt-1 text-muted-foreground">
        {shortDate(p.day)} · <span className="font-medium tabular-nums text-foreground">{p.score}%</span>
      </div>
    </div>
  );
}
