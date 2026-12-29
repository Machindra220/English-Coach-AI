import { Loader2, Sparkles } from "lucide-react";
import { Alert } from "@/components/Alert";
import { plural } from "@/components/learning/actions";
import { ConfirmButton } from "@/components/learning/ConfirmButton";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useProgressSummary, useSummaryMutations } from "@/hooks/analyticsQueries";

/** The only thing on this page that uses AI, and only after a click. */
export function SummaryCard() {
  const { data: s } = useProgressSummary();
  const { write, remove } = useSummaryMutations();
  if (!s) return null;
  const parts = [
    { title: "Going well", items: s.going_well },
    { title: "Needs attention", items: s.needs_attention },
    { title: "Next steps", items: s.next_steps },
  ].filter((p) => p.items.length > 0);
  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2">Summary in words</CardTitle>
        <CardDescription>
          {s.created_at
            ? `Written by AI on ${new Date(s.created_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })} from ${plural(s.based_on_results ?? 0, "checked result")}. It can contain mistakes; the numbers on this page are the exact ones.`
            : "AI can describe your progress in a few sentences. This is one small request. Only counted results and topic names are sent, never your answers or your material."}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm" aria-live="polite">
        {s.overview && <p className="break-words">{s.overview}</p>}
        {parts.length > 0 && (
          <div className="grid gap-4 md:grid-cols-3">
            {parts.map((p) => (
              <div key={p.title}>
                <h3 className="font-medium">{p.title}</h3>
                <ul className="mt-1 list-disc pl-5 text-muted-foreground">
                  {p.items.map((i) => (
                    <li key={i} className="break-words">
                      {i}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
        {(write.error ?? remove.error) && <Alert tone="error">{(write.error ?? remove.error)!.message}</Alert>}
        <div className="flex flex-wrap items-center gap-3">
          <Button size="sm" variant="secondary" disabled={!s.available || write.isPending} onClick={() => write.mutate()}>
            {write.isPending ? <Loader2 className="animate-spin" /> : <Sparkles />} {s.overview ? "Write a new summary" : "Write a summary"}
          </Button>
          {s.overview && <ConfirmButton label="Delete the summary" question="Delete the summary?" pending={remove.isPending} onConfirm={() => remove.mutate()} />}
          {s.message && <span className="text-muted-foreground">{s.message}</span>}
        </div>
      </CardContent>
    </Card>
  );
}
