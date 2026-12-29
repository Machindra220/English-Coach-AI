import { useState, type FormEvent } from "react";
import { BookmarkPlus, Check, Pencil, Plus } from "lucide-react";
import { Alert } from "@/components/Alert";
import { LoadError, Loading } from "@/components/QueryState";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useNoteMutations, useNotes } from "@/hooks/practiceQueries";
import { cn } from "@/lib/utils";
import type { LearningNote, NoteIn, NoteKind } from "@/types/learning";
import { ConfirmButton } from "./ConfirmButton";
import { Markdown } from "./Markdown";

const KINDS: Record<NoteKind, string> = { note: "Note", explanation: "Explanation", code: "Code", link: "Link", question: "Question to revisit" };

/** Notes of a collection, or of one topic. */
export function NotesPanel({ collectionId, topicId, onTopic }: { collectionId: number; topicId?: number; onTopic?: (id: number) => void }) {
  const { data, error } = useNotes(collectionId);
  const { add, update, remove } = useNoteMutations(collectionId);
  const [editing, setEditing] = useState<number | "new" | null>(null);
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState<NoteKind | "all">("all");
  if (error) return <LoadError error={error} />;
  if (!data) return <Loading />;
  const mine = data.items.filter((n) => topicId === undefined || n.topic_id === topicId);
  const q = search.trim().toLowerCase();
  const shown = mine.filter((n) => (kind === "all" || n.kind === kind) && (!q || `${n.title} ${n.body} ${n.topic_title ?? ""}`.toLowerCase().includes(q)));
  const problem = add.error ?? update.error ?? remove.error;
  const close = () => setEditing(null);
  return (
    <div className="flex flex-col gap-4 text-sm">
      {problem && <Alert tone="error">{problem.message}</Alert>}
      {editing === "new" ? (
        <NoteForm busy={add.isPending} onCancel={close} onSave={(v) => add.mutate({ ...v, topic_id: topicId }, { onSuccess: close })} />
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={() => setEditing("new")}>
            <Plus /> New note
          </Button>
          {mine.length > 3 && (
            <>
              <Input aria-label="Search notes" placeholder="Search notes" value={search} onChange={(e) => setSearch(e.target.value)} className="h-8 min-w-32 flex-1" />
              <KindSelect value={kind} onChange={setKind} all />
            </>
          )}
        </div>
      )}
      {shown.length === 0 && editing !== "new" && (
        <p className="text-muted-foreground">
          {mine.length ? "No note matches." : "No notes yet. Write your own, or save an explanation or answer with “Save to notes”."}
        </p>
      )}
      <ul className="flex flex-col gap-3">
        {shown.map((n) => (
          <li key={n.id} className="rounded-xl border border-border bg-surface p-4">
            {editing === n.id ? (
              <NoteForm note={n} busy={update.isPending} onCancel={close} onSave={(v) => update.mutate({ id: n.id, title: v.title, body: v.body }, { onSuccess: close })} />
            ) : (
              <div className="flex flex-col gap-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className={cn("break-words font-semibold", n.done && "text-muted-foreground line-through")}>{n.title}</div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <Badge variant={n.kind === "question" && !n.done ? "warning" : "neutral"}>{KINDS[n.kind]}</Badge>
                      {topicId === undefined &&
                        n.topic_title &&
                        (n.topic_id && onTopic ? (
                          <button type="button" className="break-words text-left hover:text-foreground hover:underline" onClick={() => onTopic(n.topic_id!)}>
                            {n.topic_title}
                          </button>
                        ) : (
                          <span className="break-words">{n.topic_title}</span>
                        ))}
                      {new Date(n.updated_at).toLocaleDateString()}
                    </div>
                  </div>
                  <span className="flex shrink-0">
                    {n.kind === "question" && (
                      <Button size="sm" variant="ghost" aria-pressed={n.done} aria-label={n.done ? `Open ${n.title} again` : `${n.title} is answered`} onClick={() => update.mutate({ id: n.id, done: !n.done })}>
                        <Check />
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" aria-label={`Edit ${n.title}`} onClick={() => setEditing(n.id)}>
                      <Pencil />
                    </Button>
                    <ConfirmButton label={`Delete ${n.title}`} question="Delete?" pending={remove.isPending} onConfirm={() => remove.mutate(n.id)} />
                  </span>
                </div>
                {n.body &&
                  (n.kind === "code" && !n.body.includes("```") ? (
                    <pre tabIndex={0} aria-label="Code" className="overflow-x-auto rounded-lg bg-muted p-3 font-mono text-[13px]">
                      {n.body}
                    </pre>
                  ) : (
                    <Markdown text={n.body} />
                  ))}
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function KindSelect<T extends NoteKind | "all">({ value, onChange, all }: { value: T; onChange: (k: T) => void; all?: boolean }) {
  return (
    <select aria-label="Kind of note" value={value} onChange={(e) => onChange(e.target.value as T)} className="h-8 rounded-md border border-border bg-surface px-2 text-sm">
      {all && <option value="all">All kinds</option>}
      {Object.entries(KINDS).map(([k, label]) => (
        <option key={k} value={k}>
          {label}
        </option>
      ))}
    </select>
  );
}

function NoteForm({ note, busy, onSave, onCancel }: { note?: LearningNote; busy: boolean; onSave: (v: Pick<NoteIn, "kind" | "title" | "body">) => void; onCancel: () => void }) {
  const [title, setTitle] = useState(note?.title ?? "");
  const [body, setBody] = useState(note?.body ?? "");
  const [kind, setKind] = useState<NoteKind>(note?.kind ?? "note");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (title.trim()) onSave({ kind, title: title.trim(), body: body.trim() });
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        <Input autoFocus aria-label="Title" placeholder="Title" maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} className="min-w-40 flex-1" />
        {!note && <KindSelect value={kind} onChange={setKind} />}
      </div>
      <textarea
        aria-label="Text"
        rows={6}
        maxLength={20_000}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        placeholder="Markdown works here"
        className="w-full resize-y rounded-md border border-border bg-surface px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground"
      />
      <div className="flex gap-2">
        <Button size="sm" type="submit" disabled={busy || !title.trim()}>
          Save
        </Button>
        <Button size="sm" type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** Copies an AI text into the notes, with its sources as text. No AI request. */
export function SaveNoteButton({ collectionId, note, sources = [] }: { collectionId: number; note: NoteIn; sources?: { number: number; label: string }[] }) {
  const { add } = useNoteMutations(collectionId);
  const save = () => {
    const from = sources.length ? `\n\nSources: ${sources.map((s) => `[${s.number}] ${s.label}`).join("; ")}` : "";
    add.mutate({ ...note, title: note.title.slice(0, 200), body: (note.body.replace(/\[S\d+(?:\s*[,;]\s*S\d+)*\]/g, (marks) => marks.replaceAll("S", "")) + from).slice(0, 20_000) });
  };
  return (
    <Button size="sm" variant="ghost" disabled={add.isPending || add.isSuccess} onClick={save} title={add.error?.message}>
      {add.isSuccess ? <Check /> : <BookmarkPlus />} {add.isSuccess ? "Saved to notes" : add.isError ? "Not saved, try again" : "Save to notes"}
    </Button>
  );
}
