import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Loading } from "@/components/QueryState";
import { useAppUsage } from "@/hooks/queries";

const count = (n: number) => n.toLocaleString("en");
const money = (v: number | null) => (v === null ? "No price known" : v > 0 && v < 0.01 ? "< $0.01" : `$${v.toFixed(2)}`);

/** What the AI providers reported for this learner, by part of the app. */
export function UsageCard() {
  const { data: usage, isError } = useAppUsage();
  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2">Your AI usage, last 30 days</CardTitle>
        <CardDescription>Where your tokens go. Costs are estimates; your provider's dashboard shows the actual charges.</CardDescription>
      </CardHeader>
      <CardContent>
        {isError && <p className="text-sm text-muted-foreground">Usage couldn't be loaded.</p>}
        {!isError && !usage && <Loading />}
        {usage && usage.areas.length === 0 && <p className="text-sm text-muted-foreground">No AI calls yet.</p>}
        {usage && usage.areas.length > 0 && (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs text-muted-foreground">
                    <th className="py-2 pr-4 font-medium">Part of the app</th>
                    <th className="py-2 pr-4 text-right font-medium">AI calls</th>
                    <th className="py-2 pr-4 text-right font-medium">Tokens in</th>
                    <th className="py-2 pr-4 text-right font-medium">Tokens out</th>
                    <th className="py-2 text-right font-medium">Est. cost</th>
                  </tr>
                </thead>
                <tbody className="tabular-nums">
                  {usage.areas.map((a) => (
                    <tr key={a.key} className="border-b border-border">
                      <td className="py-2 pr-4">{a.label}</td>
                      <td className="py-2 pr-4 text-right">{count(a.calls)}</td>
                      <td className="py-2 pr-4 text-right">
                        {count(a.input_tokens)}
                        {!!a.cached_input_tokens && <span className="block text-xs text-muted-foreground">{count(a.cached_input_tokens)} at the lower cached price</span>}
                      </td>
                      <td className="py-2 pr-4 text-right">{count(a.output_tokens)}</td>
                      <td className="py-2 text-right">{money(a.estimated_cost_usd)}</td>
                    </tr>
                  ))}
                  <tr className="font-medium">
                    <td className="py-2 pr-4" colSpan={4}>
                      {count(usage.total_tokens)} tokens in total
                    </td>
                    <td className="py-2 text-right">{money(usage.estimated_cost_usd)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-xs text-muted-foreground">{usage.note}</p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
