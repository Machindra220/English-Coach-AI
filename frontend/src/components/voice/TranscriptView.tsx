import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

export interface TranscriptLine {
  key: string;
  role: "user" | "assistant";
  text: string;
  pending?: boolean;
  incomplete?: boolean;
}

export function TranscriptView({ lines, emptyText, autoScroll = true }: { lines: TranscriptLine[]; emptyText: string; autoScroll?: boolean }) {
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (autoScroll) endRef.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [lines, autoScroll]);

  if (lines.length === 0) {
    return <p className="py-10 text-center text-sm text-muted-foreground">{emptyText}</p>;
  }
  return (
    <ol className="flex flex-col gap-3" aria-label="Conversation transcript">
      {lines.map((line) => (
        <li key={line.key} className={cn("flex flex-col gap-1", line.role === "user" ? "items-end" : "items-start")}>
          <span className="px-1 text-xs font-medium text-muted-foreground">{line.role === "user" ? "You" : "Coach"}</span>
          <div
            className={cn(
              "max-w-[85%] whitespace-pre-wrap rounded-2xl px-4 py-2.5 text-[15px] leading-relaxed",
              line.role === "user" ? "rounded-br-md bg-primary text-primary-foreground" : "rounded-bl-md border border-border bg-surface",
              line.pending && "opacity-70",
            )}
          >
            {line.text}
            {line.incomplete && <span className="ml-1 text-xs opacity-70">(interrupted)</span>}
          </div>
        </li>
      ))}
      <div ref={endRef} />
    </ol>
  );
}
