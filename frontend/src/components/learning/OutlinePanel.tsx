import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronRight, FileCode2, FileText } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { LearningOutline } from "@/types/learning";

/** Files and chapters. Each file can be folded; the one being read is open. */
export function OutlinePanel({ outline, current, onSelect }: { outline: LearningOutline; current: number | null; onSelect: (sectionId: number) => void }) {
  const [filter, setFilter] = useState("");
  const [toggled, setToggled] = useState<Record<number, boolean>>({});
  const active = useRef<HTMLButtonElement>(null);
  const q = filter.trim().toLowerCase();
  const docs = useMemo(
    () =>
      outline.documents
        .map((d) => ({ ...d, sections: q && !d.title.toLowerCase().includes(q) ? d.sections.filter((s) => s.title.toLowerCase().includes(q)) : d.sections }))
        .filter((d) => d.sections.length > 0),
    [outline, q],
  );
  useEffect(() => {
    active.current?.scrollIntoView?.({ block: "nearest" });
  }, [current]);

  return (
    <nav aria-label="Outline" className="flex flex-col gap-2">
      <Input aria-label="Find in the outline" placeholder="Find a chapter or file" value={filter} onChange={(e) => setFilter(e.target.value)} />
      {docs.length === 0 && <p className="px-1 text-sm text-muted-foreground">Nothing in the outline matches.</p>}
      <ul className="flex flex-col gap-1">
        {docs.map((d) => {
          const open = q !== "" || (toggled[d.id] ?? (outline.documents.length <= 3 || d.sections.some((s) => s.id === current)));
          const base = Math.min(...d.sections.map((s) => s.level));
          const Icon = d.kind === "code" ? FileCode2 : FileText;
          return (
            <li key={d.id}>
              <button
                type="button"
                aria-expanded={open}
                onClick={() => setToggled((t) => ({ ...t, [d.id]: !open }))}
                className="flex w-full items-center gap-1.5 rounded-md px-1.5 py-1.5 text-left text-sm font-medium hover:bg-muted"
              >
                <ChevronRight className={cn("size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-90")} aria-hidden />
                <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                <span className="min-w-0 break-words">{d.title}</span>
              </button>
              {open && (
                <ul className="ml-3 border-l border-border pl-1">
                  {d.sections.map((s) => (
                    <li key={s.id}>
                      <button
                        type="button"
                        ref={s.id === current ? active : undefined}
                        aria-current={s.id === current ? "true" : undefined}
                        onClick={() => onSelect(s.id)}
                        style={{ paddingLeft: `${0.5 + Math.min(s.level - base, 4) * 0.75}rem` }}
                        className={cn(
                          "w-full rounded-md py-1.5 pr-2 text-left text-sm",
                          s.id === current ? "bg-primary-soft font-medium text-primary" : "text-foreground/80 hover:bg-muted hover:text-foreground",
                        )}
                      >
                        <span className="break-words">{s.title}</span>
                        {s.page_start && <span className="ml-1.5 text-xs text-muted-foreground">p. {s.page_start}</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
