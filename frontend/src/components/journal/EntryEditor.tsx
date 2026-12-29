import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Alert } from "@/components/Alert";
import { ConfirmButton } from "@/components/learning/ConfirmButton";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useJournalMutations, useRefreshJournal } from "@/hooks/journalQueries";
import { useCollections } from "@/hooks/learningQueries";
import { useAutosave, type SaveState } from "@/hooks/useAutosave";
import { learningApi } from "@/services/api/learning";
import type { EntryChange, EntryTexts, JournalEntry } from "@/types/journal";
import { FIELD, TEXTS, isoDay } from "./fields";
import { Rating } from "./Rating";

const STATES: Record<SaveState, string> = { clean: "", waiting: "Saving soon…", saving: "Saving…", saved: "Saved", failed: "Not saved yet. Trying again soon." };

type Values = EntryTexts & Pick<JournalEntry, "title" | "day" | "collection_id" | "topic_id" | "understanding">;
const EMPTY: Omit<Values, "day"> = {
  title: "", collection_id: null, topic_id: null, understanding: null, covered: "", concepts: "", takeaways: "", understood: "", difficult: "", mistakes: "", questions: "",
  next_steps: "", reflections: "",
};

/** Write or change an entry. Everything is saved while typing; a new entry stays a draft until "Save entry". */
export function EntryEditor({ entry, onClose }: { entry: JournalEntry | null; onClose: () => void }) {
  const [v, setV] = useState<Values>(() => entry ?? { ...EMPTY, day: isoDay() });
  const [all, setAll] = useState(Boolean(entry && (entry.concepts || entry.mistakes)));
  const [closing, setClosing] = useState(false);
  const refresh = useRefreshJournal();
  const { state, error, change, flush, drop } = useAutosave(entry, refresh);
  const { remove } = useJournalMutations();
  const collections = useCollections().data?.items ?? [];
  const plan = useQuery({ queryKey: ["learning", "plan", v.collection_id], queryFn: () => learningApi.plan(v.collection_id!), enabled: v.collection_id !== null });
  const topics = plan.data?.topics ?? [];
  const draft = entry?.draft ?? true;

  const set = (data: Partial<Values>) => {
    setV((old) => ({ ...old, ...data }));
    const send: EntryChange = { ...data };
    // A saved entry always keeps a title, and a half-typed date isn't sent.
    if (!draft && send.title !== undefined && !send.title.trim()) delete send.title;
    if (send.day === "") delete send.day;
    if (Object.keys(send).length) change(send);
  };
  const finish = async () => {
    setClosing(true);
    if (draft) change({ draft: false, title: v.title });
    const ok = await flush();
    setClosing(false);
    if (ok) onClose();
  };
  const later = async () => {
    setClosing(true);
    const ok = await flush();
    setClosing(false);
    if (ok) onClose();
  };
  const discard = async () => {
    const id = await drop();
    if (id === null) onClose();
    else remove.mutate(id, { onSuccess: onClose });
  };

  return (
    <Card className="flex flex-col gap-4 p-5 text-sm" role="group" aria-label={entry ? "Edit entry" : "New entry"}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-base font-semibold">{entry ? (draft ? "Your draft" : "Edit entry") : "New entry"}</h2>
        <span role="status" className="text-xs text-muted-foreground">
          {state === "saved" && draft ? "Saved as a draft" : STATES[state]}
        </span>
      </div>
      {(error || remove.error) && <Alert tone="error">{error ?? remove.error?.message}</Alert>}
      <label className="flex flex-col gap-1.5 font-medium">
        Title
        <Input autoFocus maxLength={200} value={v.title} onChange={(e) => set({ title: e.target.value })} placeholder="What was it about?" className="font-normal" />
      </label>
      <div className="grid gap-4 sm:grid-cols-3">
        <label className="flex flex-col gap-1.5 font-medium">
          Date
          <Input type="date" min="2000-01-01" max="2100-12-31" value={v.day} onChange={(e) => set({ day: e.target.value })} className="font-normal" />
        </label>
        <label className="flex min-w-0 flex-col gap-1.5 font-medium">
          Course
          <select
            value={v.collection_id ?? ""}
            onChange={(e) => set({ collection_id: Number(e.target.value) || null, topic_id: null })}
            className={`${FIELD} h-9 font-normal`}
          >
            <option value="">None</option>
            {collections.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
        </label>
        <label className="flex min-w-0 flex-col gap-1.5 font-medium">
          Topic
          <select disabled={topics.length === 0} value={v.topic_id ?? ""} onChange={(e) => set({ topic_id: Number(e.target.value) || null })} className={`${FIELD} h-9 font-normal disabled:opacity-50`}>
            <option value="">None</option>
            {topics.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title}
              </option>
            ))}
          </select>
        </label>
      </div>
      {TEXTS.filter((t) => t.always || all).map((t) => (
        <label key={t.key} className="flex flex-col gap-1.5 font-medium">
          {t.label}
          <textarea
            rows={t.key === "covered" ? 4 : 2}
            maxLength={10_000}
            value={v[t.key]}
            onChange={(e) => set({ [t.key]: e.target.value })}
            placeholder={t.hint}
            className={`${FIELD} resize-y py-2 font-normal [field-sizing:content]`}
          />
        </label>
      ))}
      {!all && (
        <Button size="sm" variant="ghost" className="self-start" onClick={() => setAll(true)}>
          Add key concepts and mistakes
        </Button>
      )}
      <Rating value={v.understanding} onChange={(understanding) => set({ understanding })} />
      <div className="flex flex-wrap items-center gap-2">
        <Button disabled={closing || !v.title.trim()} onClick={finish}>
          {draft ? "Save entry" : "Done"}
        </Button>
        {draft && (
          <Button variant="secondary" disabled={closing} onClick={later}>
            Finish later
          </Button>
        )}
        <ConfirmButton label={draft ? "Delete draft" : "Delete entry"} question="Delete this entry?" pending={remove.isPending} onConfirm={discard} />
        {!v.title.trim() && <span className="text-xs text-muted-foreground">An entry needs a title.</span>}
      </div>
    </Card>
  );
}
