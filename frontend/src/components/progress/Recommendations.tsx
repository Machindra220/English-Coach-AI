import { Link } from "react-router-dom";
import { ArrowRight, Lightbulb } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { Recommendation } from "@/types/api";

export function Recommendations({ items, limit }: { items: Recommendation[]; limit?: number }) {
  const shown = limit ? items.slice(0, limit) : items;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Lightbulb className="size-4 text-primary" /> What to practise next
        </CardTitle>
        <CardDescription>Based on your saved sessions and reports.</CardDescription>
      </CardHeader>
      <CardContent>
        {shown.length === 0 ? (
          <p className="text-sm text-muted-foreground">You're all caught up. Have another conversation to get new suggestions.</p>
        ) : (
          <ul className="divide-y divide-border">
            {shown.map((r, i) => (
              <li key={`${r.kind}-${i}`} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="text-sm font-medium">{r.title}</div>
                  <p className="mt-0.5 text-sm text-muted-foreground">{r.detail}</p>
                </div>
                <Button asChild size="sm" variant={i === 0 ? "default" : "secondary"} className="shrink-0">
                  <Link to={r.action_url}>
                    {r.action_label} <ArrowRight />
                  </Link>
                </Button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
