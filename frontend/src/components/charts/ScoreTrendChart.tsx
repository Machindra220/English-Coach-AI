import { useState } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { ScorePoint } from "@/types/api";
import { shortDate, useChartTheme } from "./chartTheme";

/** Grammar, vocabulary and fluency per analysed session, with a table view. */
export function ScoreTrendChart({ points, height = 240 }: { points: ScorePoint[]; height?: number }) {
  const CHART = useChartTheme();
  const SCORE_SERIES = CHART.scoreSeries;
  const [asTable, setAsTable] = useState(false);
  const data = points.map((p, i) => ({ ...p, idx: i + 1, label: shortDate(p.date) }));
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <ul className="flex flex-wrap gap-3 text-xs text-muted-foreground" aria-label="Legend">
          {SCORE_SERIES.map((s) => (
            <li key={s.key} className="inline-flex items-center gap-1.5">
              <span className="inline-block h-0.5 w-3 rounded" style={{ background: s.color }} />
              {s.label}
            </li>
          ))}
        </ul>
        <button type="button" className="text-xs text-primary hover:underline" onClick={() => setAsTable((v) => !v)}>
          {asTable ? "Show chart" : "Show as table"}
        </button>
      </div>
      {asTable ? (
        <div className="max-h-64 overflow-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs text-muted-foreground">
                <th className="py-1.5 pr-3 font-medium">Session</th>
                {SCORE_SERIES.map((s) => (
                  <th key={s.key} className="py-1.5 pr-3 text-right font-medium">
                    {s.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[...data].reverse().map((p) => (
                <tr key={p.session_id} className="border-b border-border last:border-0">
                  <td className="py-1.5 pr-3">
                    {p.label} · <span className="text-muted-foreground">{p.topic_title}</span>
                  </td>
                  {SCORE_SERIES.map((s) => (
                    <td key={s.key} className="py-1.5 pr-3 text-right tabular-nums">
                      {p[s.key] ?? "–"}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div style={{ height }} role="img" aria-label="Scores per analysed session. Use “Show as table” for the numbers.">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: -18 }}>
              <CartesianGrid vertical={false} stroke={CHART.grid} />
              <XAxis dataKey="idx" tickFormatter={(i: number) => data[i - 1]?.label ?? ""} tickLine={false} axisLine={false} tick={{ fill: CHART.axis, fontSize: 11 }} minTickGap={16} />
              <YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tickLine={false} axisLine={false} tick={{ fill: CHART.axis, fontSize: 11 }} width={44} />
              <Tooltip content={<ScoreTooltip />} cursor={{ stroke: CHART.axis, strokeWidth: 1 }} />
              {SCORE_SERIES.map((s) => (
                <Line
                  key={s.key}
                  type="monotone"
                  dataKey={s.key}
                  name={s.label}
                  stroke={s.color}
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  connectNulls
                  dot={data.length <= 12 ? { r: 4, fill: s.color, stroke: CHART.surface, strokeWidth: 2 } : false}
                  activeDot={{ r: 5, fill: s.color, stroke: CHART.surface, strokeWidth: 2 }}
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

function ScoreTooltip({ active, payload }: { active?: boolean; payload?: { payload: ScorePoint & { label: string } }[] }) {
  const CHART = useChartTheme();
  const SCORE_SERIES = CHART.scoreSeries;
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <div className="rounded-md border border-border bg-surface px-3 py-2 text-xs shadow-card">
      <div className="font-medium">
        {p.label} · {p.topic_title}
      </div>
      <ul className="mt-1 space-y-0.5">
        {SCORE_SERIES.map((s) => (
          <li key={s.key} className="flex items-center gap-2">
            <span className="inline-block size-2 rounded-full" style={{ background: s.color }} />
            <span className="text-muted-foreground">{s.label}</span>
            <span className="ml-auto pl-3 font-medium tabular-nums">{p[s.key] ?? "–"}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
