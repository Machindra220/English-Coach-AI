import type { EntryKind, EntryTexts, JournalEntry } from "@/types/journal";

export const KINDS: Record<EntryKind, string> = { note: "Own note", topic: "Lesson", quiz: "Quiz", task: "Hands-on", revision: "Revision", reflection: "Reflection", teachback: "Explained aloud" };

/** In the order in which they are shown. */
export const TEXTS: { key: keyof EntryTexts; label: string; hint?: string; always?: boolean }[] = [
  { key: "covered", label: "What I learned", always: true },
  { key: "concepts", label: "Key concepts" },
  { key: "takeaways", label: "Key takeaways", always: true },
  { key: "understood", label: "What I understood well", always: true },
  { key: "difficult", label: "What was difficult", hint: "Or what needs more practice", always: true },
  { key: "mistakes", label: "Mistakes and misunderstandings" },
  { key: "questions", label: "Open questions", always: true },
  { key: "next_steps", label: "What to learn next", always: true },
  { key: "reflections", label: "Reflections", hint: "Where could I use this?", always: true },
];

export const RATINGS = ["Not yet", "A little", "Partly", "Well", "Very well"];

export const FIELD = "w-full rounded-md border border-border bg-surface px-3 text-sm shadow-sm placeholder:text-muted-foreground";

const pad = (n: number) => String(n).padStart(2, "0");
export const isoDay = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** "Today", "Yesterday" or "Mon, 28 Dec 2026". */
export function dayTitle(day: string, now = new Date()): string {
  if (day === isoDay(now)) return "Today";
  if (day === isoDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1))) return "Yesterday";
  return new Date(`${day}T00:00:00`).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric" });
}

export function byDay(entries: JournalEntry[]): { day: string; entries: JournalEntry[] }[] {
  const days: { day: string; entries: JournalEntry[] }[] = [];
  for (const e of entries) {
    if (days.at(-1)?.day === e.day) days.at(-1)!.entries.push(e);
    else days.push({ day: e.day, entries: [e] });
  }
  return days;
}

/** The first words of an entry, for the closed view. */
export const preview = (e: JournalEntry) => (TEXTS.map((t) => e[t.key]).find(Boolean) ?? "").replace(/^- /gm, "").replace(/\s+/g, " ").slice(0, 200);
