import { memo } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { cn } from "@/lib/utils";
import { linkSources, SOURCE } from "./format";

/**
 * Markdown from documents and AI answers. Raw HTML is shown as text, never as page content; remote pictures
 * are not loaded (they could reveal that you opened the document); only http(s) links work.
 */
export const Markdown = memo(function Markdown({
  text,
  onSource,
  className,
}: {
  text: string;
  onSource?: (n: number) => void;
  className?: string;
}) {
  const components: Components = {
    a: ({ href, children }) => {
      if (onSource && href?.startsWith(SOURCE)) {
        const n = Number(href.slice(SOURCE.length));
        return (
          <button
            type="button"
            onClick={() => onSource(n)}
            aria-label={`Open source ${n}`}
            className="mx-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded bg-primary-soft px-1 align-text-bottom text-xs font-semibold text-primary hover:underline"
          >
            {n}
          </button>
        );
      }
      if (!href || !/^https?:\/\//i.test(href)) return <span>{children}</span>;
      return (
        <a href={href} target="_blank" rel="noopener noreferrer nofollow">
          {children}
        </a>
      );
    },
    img: ({ alt }) => <span className="text-muted-foreground">[Picture{alt ? `: ${alt}` : ""}]</span>,
    table: ({ children }) => (
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Table">
        <table>{children}</table>
      </div>
    ),
    pre: ({ children }) => <pre tabIndex={0}>{children}</pre>,
  };
  return (
    <div className={cn("learning-prose", className)}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {onSource ? linkSources(text) : text}
      </ReactMarkdown>
    </div>
  );
});
