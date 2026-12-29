import type { ReactNode } from "react";
import { Check, Loader2 } from "lucide-react";
import { Alert } from "@/components/Alert";
import { LoadError, Loading } from "@/components/QueryState";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useComparison, useUpdateSettings } from "@/hooks/queries";
import { cn } from "@/lib/utils";
import type { Catalog, ProviderComparison, ProviderStatus } from "@/types/api";

const BLURB: Record<string, string> = {
  openai: "Natural voices and a separate transcription model with noise reduction. Higher audio price.",
  gemini: "Lower audio price and a free tier. Your speech is transcribed by the Live model itself.",
};

/** Choose which provider runs new voice sessions, writing practice and their reports. */
export function ProviderChoiceCard({
  providers,
  statuses,
  preferred,
}: {
  providers: Catalog["providers"];
  statuses: ProviderStatus[];
  preferred: string;
}) {
  const update = useUpdateSettings();
  const preferredStatus = statuses.find((s) => s.provider === preferred);
  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2">AI provider</CardTitle>
        <CardDescription>
          Used for new voice sessions and writing practice. Past sessions keep the provider they were recorded with, so their
          reports and sentence practice still work.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div role="radiogroup" aria-label="AI provider" className="grid gap-3 sm:grid-cols-2">
          {providers.map((p) => {
            const selected = p.id === preferred;
            const status = statuses.find((s) => s.provider === p.id);
            return (
              <button
                key={p.id}
                type="button"
                role="radio"
                aria-checked={selected}
                disabled={update.isPending}
                onClick={() => !selected && update.mutate({ preferred_provider: p.id })}
                className={cn(
                  "flex flex-col gap-1.5 rounded-lg border p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  selected ? "border-primary bg-primary-soft" : "border-border hover:bg-muted/60",
                )}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 font-medium">
                    <span
                      className={cn(
                        "flex size-4 items-center justify-center rounded-full border",
                        selected ? "border-primary bg-primary text-primary-foreground" : "border-muted-foreground/40",
                      )}
                    >
                      {selected && <Check className="size-3" />}
                    </span>
                    {p.name}
                  </span>
                  {update.isPending && update.variables?.preferred_provider === p.id ? (
                    <Loader2 className="size-4 animate-spin text-muted-foreground" />
                  ) : status?.status === "valid" ? (
                    <Badge variant="success">Key connected</Badge>
                  ) : (
                    <Badge variant="neutral">No key yet</Badge>
                  )}
                </span>
                <span className="text-sm text-muted-foreground">{BLURB[p.id] ?? ""}</span>
              </button>
            );
          })}
        </div>
        {preferredStatus && preferredStatus.status !== "valid" && (
          <Alert tone="warning">Add a working {preferredStatus.name} key below before you start a session or check your writing.</Alert>
        )}
        {update.error && <Alert tone="error">{(update.error as Error).message}</Alert>}
      </CardContent>
    </Card>
  );
}

const money = (n: number | null) => (n === null ? "-" : "$" + n.toFixed(2));

/** Side-by-side comparison of the providers, with the learner's own usage. */
export function ComparisonCard() {
  const q = useComparison();
  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2">Compare providers</CardTitle>
        <CardDescription>What each provider offers, and how you've used it so far. Your numbers come from your own sessions.</CardDescription>
      </CardHeader>
      <CardContent>
        {q.isLoading ? <Loading /> : q.error ? <LoadError error={q.error} /> : <ComparisonTable providers={q.data!.providers} note={q.data!.price_note} />}
      </CardContent>
    </Card>
  );
}

function ComparisonTable({ providers, note }: { providers: ProviderComparison[]; note: string }) {
  const rows: { label: string; value: (p: ProviderComparison) => ReactNode }[] = [
    { label: "Voice connection", value: (p) => p.realtime_transport },
    { label: "Default voice model", value: (p) => <span className="font-mono text-xs">{p.default_realtime_model}</span> },
    { label: "Default report model", value: (p) => <span className="font-mono text-xs">{p.default_analysis_model}</span> },
    { label: "Audio price per 1M tokens (in / out)", value: (p) => `${money(p.audio_in_per_million)} / ${money(p.audio_out_per_million)}` },
    { label: "Voices", value: (p) => p.voices },
    { label: "Your speech is transcribed by", value: (p) => (p.built_in_transcription ? "The Live model" : "A separate model") },
    { label: "Pronunciation scoring", value: (p) => (p.pronunciation_assessment ? "Yes" : "Not available") },
    { label: "Your sessions", value: (p) => p.usage.sessions },
    { label: "Your speaking time", value: (p) => `${p.usage.speaking_minutes} min` },
    { label: "Your average score", value: (p) => (p.usage.average_overall_score === null ? "No reports yet" : `${p.usage.average_overall_score} / 100`) },
    { label: "Writing checks", value: (p) => p.usage.writing_submissions },
    { label: "Your estimated cost", value: (p) => "$" + p.usage.estimated_cost_usd.toFixed(2) },
  ];
  return (
    <div className="flex flex-col gap-4">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-left text-xs text-muted-foreground">
              <th className="py-2 pr-4 font-medium" scope="col">
                <span className="sr-only">Feature</span>
              </th>
              {providers.map((p) => (
                <th key={p.id} scope="col" className="py-2 pr-4 font-medium text-foreground">
                  <span className="flex items-center gap-2">
                    {p.name} {p.is_preferred && <Badge variant="primary">In use</Badge>}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label} className="border-b border-border last:border-0">
                <th scope="row" className="py-2 pr-4 text-left font-normal text-muted-foreground">
                  {r.label}
                </th>
                {providers.map((p) => (
                  <td key={p.id} className="py-2 pr-4 tabular-nums">
                    {r.value(p)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="grid gap-4 text-sm sm:grid-cols-2">
        {providers.map((p) => (
          <div key={p.id}>
            <div className="font-medium">{p.name}</div>
            <ul className="mt-1 list-disc pl-5 text-muted-foreground">
              {p.notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">{note}</p>
    </div>
  );
}
