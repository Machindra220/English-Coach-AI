import type { LearningCollection, LearningSection, LearningSource, LearningTopic } from "@/types/learning";

/** The collection to continue with. */
export const latestOf = (items: LearningCollection[]) => items.find((c) => c.last_active_at && (c.section_count > 0 || c.topic_count > 0));

export const formatTokens = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 10_000 ? `${Math.round(n / 1000)}K` : n.toLocaleString());

/** Single answers cost fractions of a cent, so small amounts keep more digits than formatUsd. */
export function formatSmallUsd(value: number | null): string {
  if (value === null) return "cost unknown";
  if (value === 0) return "$0";
  if (value < 0.0001) return "<$0.0001";
  return `$${value.toFixed(value < 0.01 ? 4 : 2)}`;
}

export function formatSize(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`;
  if (bytes < 1_000_000) return `${Math.round(bytes / 1000)} KB`;
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}

export function placeOf(s: Pick<LearningSection, "page_start" | "page_end" | "line_start" | "line_end">): string | null {
  if (s.page_start) return s.page_end && s.page_end !== s.page_start ? `Pages ${s.page_start}–${s.page_end}` : `Page ${s.page_start}`;
  if (s.line_start) return s.line_end && s.line_end !== s.line_start ? `Lines ${s.line_start}–${s.line_end}` : `Line ${s.line_start}`;
  return null;
}

export function sourceDetails(s: LearningSource): string {
  const parts: string[] = [];
  if (s.kind === "github") {
    if (s.file_count) parts.push(`${s.file_count} ${s.file_count === 1 ? "file" : "files"}`);
    if (s.branch) parts.push(s.commit_sha ? `${s.branch} at ${s.commit_sha.slice(0, 7)}` : s.branch);
  } else {
    if (s.extension) parts.push(s.extension.toUpperCase());
    if (s.page_count) parts.push(`${s.page_count} ${s.extension === "pptx" ? "slides" : "pages"}`);
  }
  if (s.size_bytes) parts.push(formatSize(s.size_bytes));
  return parts.join(" · ");
}

export const SOURCE = "#source-";

/** "[S1]" and "[S1, S3]" become links that open the source; text inside code is left alone. */
export function linkSources(text: string): string {
  return text
    .split(/(```[\s\S]*?(?:```|$)|`[^`\n]*`)/)
    .map((part, i) =>
      i % 2 ? part : part.replace(/\[(S\d+(?:\s*[,;]\s*S\d+)*)\](?!\()/g, (_, list: string) => list.split(/[,;]/).map((s) => `[${s.trim().slice(1)}](${SOURCE}${s.trim().slice(1)})`).join(" ")),
    )
    .join("");
}

/** Topics that follow each other in the same module, together. */
export function modulesOf(topics: LearningTopic[]): { module: string | null; topics: LearningTopic[] }[] {
  const groups: { module: string | null; topics: LearningTopic[] }[] = [];
  for (const t of topics) {
    const last = groups[groups.length - 1];
    if (last && last.module === t.module) last.topics.push(t);
    else groups.push({ module: t.module, topics: [t] });
  }
  return groups;
}

/** "today", "tomorrow", or "on 3 Jan". */
export function formatDue(iso: string, now = new Date()): string {
  const due = new Date(iso);
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((day(due) - day(now)) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "tomorrow";
  return `on ${due.toLocaleDateString(undefined, { day: "numeric", month: "short", ...(due.getFullYear() !== now.getFullYear() && { year: "numeric" }) })}`;
}

/** The start of a Markdown text as a plain title. */
export function titleOf(markdown: string): string {
  const text = markdown.replace(/\s*\[S\d+(?:\s*[,;]\s*S\d+)*\]/g, "").replace(/[*_`#>|]/g, "").replace(/\s+/g, " ").trim();
  return text.length <= 70 ? text || "Explanation" : `${text.slice(0, 70).replace(/\s\S*$/, "")}…`;
}
