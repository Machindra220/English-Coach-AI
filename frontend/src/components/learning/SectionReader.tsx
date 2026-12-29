import type { ReactNode } from "react";
import { ArrowLeft, ArrowRight, ExternalLink, GraduationCap, MessageCircleQuestion } from "lucide-react";
import { LoadError, Loading } from "@/components/QueryState";
import { Button } from "@/components/ui/button";
import { useSection } from "@/hooks/learningQueries";
import { Markdown } from "./Markdown";
import { placeOf } from "./format";

export function SectionReader({
  sectionId,
  version,
  previous,
  next,
  onSelect,
  onExplain,
  onTeach,
  teaching,
  children,
}: {
  sectionId: number;
  version: string;
  previous: number | null;
  next: number | null;
  onSelect: (id: number) => void;
  onExplain: () => void;
  onTeach: () => void;
  teaching: boolean;
  children?: ReactNode;
}) {
  const { data: s, isLoading, error } = useSection(sectionId, version);
  if (isLoading) return <Loading />;
  if (error) return <LoadError error={error} />;
  if (!s) return null;
  const place = placeOf(s);
  // The first line of a PDF section is usually its heading, which is already shown above.
  const text = s.content.trimStart();
  const plain = text.toLowerCase().startsWith(`${s.title.toLowerCase()}\n`) ? text.slice(s.title.length).trimStart() : text;
  return (
    <article aria-labelledby="section-title" className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      <header className="flex flex-col gap-1">
        <div className="break-words text-xs text-muted-foreground">
          {s.document_title}
          {place && ` · ${place}`}
        </div>
        <h2 id="section-title" className="break-words text-lg font-semibold">
          {s.title}
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" disabled={teaching} onClick={onTeach} title="Opens a lesson about this section and everything below it">
            <GraduationCap /> Teach me this
          </Button>
          <Button size="sm" variant="secondary" onClick={onExplain}>
            <MessageCircleQuestion /> Explain briefly
          </Button>
          {s.source_url && (
            <Button asChild size="sm" variant="ghost">
              <a href={s.source_url} target="_blank" rel="noopener noreferrer">
                <ExternalLink /> View on GitHub
              </a>
            </Button>
          )}
        </div>
        {children}
      </header>
      {!s.content.trim() ? (
        <p className="text-sm text-muted-foreground">This heading has no text of its own. Continue with the next section.</p>
      ) : s.kind === "code" ? (
        <pre tabIndex={0} aria-label="Source code" className="overflow-x-auto rounded-lg border border-border bg-muted p-4 font-mono text-[13px] leading-relaxed">
          {s.content}
        </pre>
      ) : s.kind === "pdf" || s.kind === "text" ? (
        <div className="whitespace-pre-line break-words text-[15px] leading-relaxed">{plain}</div>
      ) : (
        <Markdown text={s.content} className="text-[15px]" />
      )}
      <footer className="flex justify-between gap-2 border-t border-border pt-4">
        <Button variant="secondary" disabled={previous === null} onClick={() => previous !== null && onSelect(previous)}>
          <ArrowLeft /> Previous
        </Button>
        <Button variant="secondary" disabled={next === null} onClick={() => next !== null && onSelect(next)}>
          Next <ArrowRight />
        </Button>
      </footer>
    </article>
  );
}
