import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { api } from "@/services/api/endpoints";
import type { Correction, Variant } from "@/types/api";
import { ListenButton } from "./ListenButton";

export const VARIANT_LABEL: Record<Variant, string> = {
  corrected: "Corrected",
  natural: "Natural",
  professional: "Professional",
};

export function variantsOf(c: Correction): { key: Variant; text: string }[] {
  const out: { key: Variant; text: string }[] = [{ key: "corrected", text: c.corrected }];
  if (c.natural && c.natural.trim() && c.natural.trim() !== c.corrected.trim()) out.push({ key: "natural", text: c.natural });
  if (c.professional && c.professional.trim() && c.professional.trim() !== c.corrected.trim()) out.push({ key: "professional", text: c.professional });
  return out;
}

/** Original sentence, the corrected version and its alternatives, with the explanation. */
export function CorrectionCard({ correction: c, actions, listen = true }: { correction: Correction; actions?: ReactNode; listen?: boolean }) {
  return (
    <div className="rounded-lg border border-border bg-surface p-4" data-testid="correction">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Badge variant={c.is_grammar_error ? "danger" : "primary"}>{c.category_label}</Badge>
        {c.severity === "important" && <Badge variant="warning">Important</Badge>}
        {c.status === "learned" && <Badge variant="success">Learned</Badge>}
      </div>
      <div className="space-y-2 text-sm">
        <Line label="You said" tone="original">
          {c.original}
        </Line>
        {variantsOf(c).map((v) => (
          <Line key={v.key} label={VARIANT_LABEL[v.key]} tone={v.key} action={listen ? <ListenButton text={v.text} src={api.speechUrl(c.id, v.key)} variant="ghost" /> : undefined}>
            {v.text}
          </Line>
        ))}
      </div>
      <p className="mt-3 text-sm text-muted-foreground">{c.explanation}</p>
      {actions && <div className="mt-3 flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

function Line({ label, tone, children, action }: { label: string; tone: "original" | Variant; children: ReactNode; action?: ReactNode }) {
  const color =
    tone === "original" ? "text-danger line-through decoration-danger/40" : tone === "corrected" ? "text-success font-medium" : "text-foreground";
  return (
    <div className="flex items-start gap-3">
      <span className="w-24 shrink-0 pt-0.5 text-xs uppercase tracking-wide text-muted-foreground">{label}</span>
      <span className={`min-w-0 flex-1 ${color}`}>{children}</span>
      {action && <span className="-my-1 shrink-0">{action}</span>}
    </div>
  );
}
