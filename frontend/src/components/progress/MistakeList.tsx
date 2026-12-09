import { Link } from "react-router-dom";
import { TrendingDown, TrendingUp, Minus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { RecurringMistake } from "@/types/api";

const TREND = {
  improving: { label: "Improving", variant: "success" as const, icon: TrendingDown },
  worse: { label: "More often", variant: "warning" as const, icon: TrendingUp },
  steady: { label: "No change", variant: "neutral" as const, icon: Minus },
};

/** Mistake types with counts. The bar is the share of the most frequent type (one series). */
export function MistakeList({ items, showTrend = false, showExample = false }: { items: RecurringMistake[]; showTrend?: boolean; showExample?: boolean }) {
  const max = Math.max(1, ...items.map((i) => i.total));
  return (
    <ul className="flex flex-col gap-3">
      {items.map((m) => {
        const t = m.trend !== "not_enough_data" ? TREND[m.trend] : null;
        return (
          <li key={m.category}>
            <div className="flex items-center gap-2 text-sm">
              <Link to={`/mistakes?category=${m.category}`} className="font-medium hover:text-primary">
                {m.label}
              </Link>
              {showTrend && t && (
                <Badge variant={t.variant} title={`Per session: ${m.earlier_per_session} before, ${m.recent_per_session} in your last 3 reports`}>
                  <t.icon className="size-3" /> {t.label}
                </Badge>
              )}
              <span className="ml-auto text-xs tabular-nums text-muted-foreground">
                {m.total}× in {m.sessions} session{m.sessions === 1 ? "" : "s"}
                {m.learned > 0 ? ` · ${m.learned} learned` : ""}
              </span>
            </div>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full bg-primary" style={{ width: `${(m.total / max) * 100}%` }} />
            </div>
            {showExample && (
              <p className="mt-1.5 text-xs text-muted-foreground">
                <span className="line-through">{m.example_original}</span> → <span className="text-foreground">{m.example_corrected}</span>
              </p>
            )}
          </li>
        );
      })}
    </ul>
  );
}
