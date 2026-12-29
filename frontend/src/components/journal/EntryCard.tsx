import { Link } from "react-router-dom";
import { ChevronDown, Pencil } from "lucide-react";
import { ConfirmButton } from "@/components/learning/ConfirmButton";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { JournalEntry } from "@/types/journal";
import { KINDS, TEXTS, preview } from "./fields";
import { Rating } from "./Rating";

const ORIGIN = { manual: null, auto: "Added automatically", ai: "Written by AI from your answers" };

/** One entry: closed it shows the title and the first words. */
export function EntryCard({ entry: e, open, busy, onEdit, onDelete, onRate }: {
  entry: JournalEntry;
  open?: boolean;
  busy: boolean;
  onEdit: () => void;
  onDelete: () => void;
  onRate: (v: number | null) => void;
}) {
  const origin = ORIGIN[e.origin];
  return (
    <article aria-label={e.title || "Draft"} className="rounded-xl border border-border bg-surface text-sm" data-testid="entry">
      <details open={open} className="group">
        <summary className="flex cursor-pointer list-none items-start gap-3 rounded-xl p-4 [&::-webkit-details-marker]:hidden">
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="break-words font-semibold">{e.title || "Draft without a title"}</span>
              <Badge variant={e.kind === "note" || e.kind === "reflection" ? "primary" : "neutral"}>{KINDS[e.kind]}</Badge>
              {e.draft && <Badge variant="warning">Draft</Badge>}
            </span>
            {(e.course || e.topic) && <span className="mt-0.5 block break-words text-xs text-muted-foreground">{[e.course, e.topic].filter(Boolean).join(" · ")}</span>}
            <span className="mt-1 line-clamp-2 break-words text-muted-foreground group-open:hidden">{preview(e)}</span>
          </span>
          <ChevronDown aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
        </summary>
        <div className="flex flex-col gap-4 border-t border-border p-4">
          {TEXTS.filter((t) => e[t.key]).map((t) => (
            <section key={t.key}>
              <h4 className="text-xs font-semibold text-muted-foreground">{t.label}</h4>
              <p className="mt-1 whitespace-pre-line break-words">{e[t.key]}</p>
            </section>
          ))}
          <Rating value={e.understanding} onChange={onRate} />
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="secondary" onClick={onEdit}>
              <Pencil /> {e.draft ? "Continue writing" : "Edit"}
            </Button>
            {e.collection_id !== null && (
              <Button asChild size="sm" variant="ghost">
                <Link to={`/learning/${e.collection_id}${e.topic_id ? `?topic=${e.topic_id}` : ""}`}>Open the {e.topic_id ? "topic" : "course"}</Link>
              </Button>
            )}
            <ConfirmButton label={`Delete ${e.title || "draft"}`} question="Delete this entry?" pending={busy} onConfirm={onDelete} />
            {origin && (
              <span className="ml-auto text-xs text-muted-foreground">
                {origin}
                {e.edited && ", edited by you"}
              </span>
            )}
          </div>
        </div>
      </details>
    </article>
  );
}
