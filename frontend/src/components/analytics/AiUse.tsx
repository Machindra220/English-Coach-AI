import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { WeeklyMinutesChart } from "@/components/charts/LazyCharts";
import { dateText, minutesText, plural } from "@/components/learning/actions";
import { formatSmallUsd, formatTokens } from "@/components/learning/format";
import { SegmentedTabs } from "@/components/SegmentedTabs";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useUsageReport } from "@/hooks/analyticsQueries";
import type { AnalyticsFilter, UsageReport } from "@/types/analytics";
import type { LearningUsage } from "@/types/learning";
import { startOf, usagePeriods, type By } from "./usagePeriods";

const BY: { key: By; label: string }[] = [{ key: "days", label: "Days" }, { key: "weeks", label: "Weeks" }, { key: "months", label: "Months" }];

/** The rows of one model added up. */
function byModel(rows: LearningUsage["rows"]) {
  const models = new Map<string, { model: string; calls: number; tokens: number; seconds: number; cost: number | null }>();
  for (const r of rows) {
    const m = models.get(r.model) ?? { model: r.model, calls: 0, tokens: 0, seconds: 0, cost: null };
    m.calls += r.calls;
    m.tokens += r.input_tokens + r.output_tokens;
    m.seconds += r.audio_seconds ?? 0;
    if (r.estimated_cost_usd !== null) m.cost = (m.cost ?? 0) + r.estimated_cost_usd;
    models.set(r.model, m);
  }
  return [...models.values()].sort((a, b) => b.tokens - a.tokens);
}

export function AiUse({ filter }: { filter: AnalyticsFilter }) {
  const { data: u, isError } = useUsageReport(filter);
  if (!u) return isError ? <p className="text-sm text-muted-foreground">Your AI use couldn't be loaded.</p> : null;
  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2">AI use in these dates</CardTitle>
        <CardDescription>
          {u.note} The whole app is shown in{" "}
          <Link to="/settings" className="underline">
            Settings
          </Link>
          .
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        {u.calls === 0 ? <p className="text-sm text-muted-foreground">No AI was used.</p> : <Numbers usage={u} />}
        <Saved usage={u} />
      </CardContent>
    </Card>
  );
}

function Numbers({ usage: u }: { usage: UsageReport }) {
  const [by, setBy] = useState<By>("weeks");
  const periods = usagePeriods(u, by);
  const models = byModel(u.rows);
  const name = (start: string) => (by === "months" ? new Date(`${start}T00:00:00`).toLocaleDateString(undefined, { month: "short", year: "numeric" }) : undefined);
  const facts = [
    plural(u.calls, "request"),
    u.failed_calls > 0 && `${u.failed_calls} failed`,
    `${u.total_tokens.toLocaleString()} tokens`,
    u.cached_input_tokens > 0 && `${formatTokens(u.cached_input_tokens)} of them at the lower cached price`,
    u.audio_seconds ? `${minutesText(u.audio_seconds / 60)} of speech` : false,
    u.estimated_cost_usd !== null && `about ${formatSmallUsd(u.estimated_cost_usd)}`,
    u.tokens_per_session !== null && `on average ${formatTokens(u.tokens_per_session)} tokens per study session`,
  ].filter(Boolean);
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 flex-1 basis-60 text-sm">{facts.join(" · ")}</p>
        <SegmentedTabs label="Show AI use by" tabs={BY} value={by} onChange={setBy} />
      </div>
      {u.total_tokens > 0 && (
        <WeeklyMinutesChart
          label={`Tokens per ${by.slice(0, -1)}`}
          unit="tokens"
          height={180}
          weeks={periods.map((p) => ({
            week_start: p.start,
            label: name(p.start),
            title: by === "days" ? dateText(p.start) : undefined,
            minutes: p.tokens,
            details: [plural(p.calls, "request"), p.failed > 0 && `${p.failed} failed`, p.seconds > 0 && `${minutesText(p.seconds / 60)} of speech`].filter((x): x is string => !!x),
          }))}
        />
      )}
      {periods[0].start > startOf(u.start, by) && <p className="text-xs text-muted-foreground">The chart shows the latest {plural(periods.length, by.slice(0, -1))}.</p>}
      <Table
        label="AI use by task"
        head={["What for", "Requests", "Tokens in", "Tokens out", "Speech", "Estimated cost"]}
        rows={u.rows.map((r) => {
          const silent = r.unreported_calls === r.calls;
          return {
            key: `${r.operation}${r.model}`,
            name: (
              <>
                {r.label} <span className="text-xs text-muted-foreground">{r.model}</span>
              </>
            ),
            cells: [
              `${r.calls}${r.failed_calls ? ` (${r.failed_calls} failed)` : ""}`, silent ? "not reported" : formatTokens(r.input_tokens), silent ? "not reported" : formatTokens(r.output_tokens),
              r.audio_seconds ? minutesText(r.audio_seconds / 60) : "–", r.estimated_cost_usd === null ? "not known" : formatSmallUsd(r.estimated_cost_usd),
            ],
          };
        })}
      />
      {models.length > 1 && (
        <Table
          label="AI use by model"
          head={["Model", "Requests", "Tokens", "Speech", "Estimated cost"]}
          rows={models.map((m) => ({
            key: m.model,
            name: m.model,
            cells: [String(m.calls), formatTokens(m.tokens), m.seconds ? minutesText(m.seconds / 60) : "–", m.cost === null ? "not known" : formatSmallUsd(m.cost)],
          }))}
        />
      )}
    </>
  );
}

function Table({ label, head, rows }: { label: string; head: string[]; rows: { key: string; name: ReactNode; cells: string[] }[] }) {
  return (
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={label}>
      <table className="w-full min-w-[32rem] text-sm">
        <thead>
          <tr className="border-b border-border text-xs text-muted-foreground">
            {head.map((h, i) => (
              <th key={h} className={i === 0 ? "py-1.5 pr-3 text-left font-medium" : "py-1.5 pr-3 text-right font-medium"}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className="border-b border-border last:border-0">
              <th scope="row" className="py-1.5 pr-3 text-left font-normal">
                {r.name}
              </th>
              {r.cells.map((c, i) => (
                <td key={i} className="py-1.5 pr-3 text-right tabular-nums">
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Only what can be counted: a saved lesson or quiz on a later day. */
function Saved({ usage: u }: { usage: UsageReport }) {
  if (u.lessons_reused === 0 && u.quizzes_reused === 0) return null;
  const share = Math.round((100 * u.lessons_reused) / (u.lessons_reused + u.lessons_written));
  return (
    <div className="text-sm">
      <h3 className="font-medium">Requests avoided by saved work</h3>
      <ul className="mt-1 list-disc pl-5 text-muted-foreground">
        {u.lessons_reused > 0 && (
          <li>
            In {plural(u.lessons_reused, "study session")} the lesson was already saved from an earlier day, so it was used again instead of written ({share}% of the time).
            {u.lesson_tokens_saved !== null && ` Writing these lessons took ${formatTokens(u.lesson_tokens_saved)} tokens, which were not needed again.`}
          </li>
        )}
        {u.quizzes_reused > 0 && (
          <li>
            {u.quizzes_reused} of {plural(u.quizzes, "quiz", "quizzes")} used only saved questions.
          </li>
        )}
      </ul>
    </div>
  );
}
