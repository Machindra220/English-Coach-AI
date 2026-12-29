import { useCallback, useEffect, useRef, useState } from "react";
import { randomId } from "@/lib/retry";
import { ApiError } from "@/services/api/client";
import { journalApi } from "@/services/api/journal";
import type { EntryChange, JournalEntry } from "@/types/journal";

export type SaveState = "clean" | "waiting" | "saving" | "saved" | "failed";
const WAIT_MS = 1200;
const RETRY_MS = 8000;

/** Saves changes of one journal entry shortly after typing stops, one request at a time. A new entry starts as a draft. */
export function useAutosave(entry: JournalEntry | null, onSaved: () => void) {
  const [state, setState] = useState<SaveState>("clean");
  const [error, setError] = useState<string | null>(null);
  const target = useRef<{ id: number } | { clientId: string }>(entry ? { id: entry.id } : { clientId: randomId() });
  const pending = useRef<EntryChange>({});
  const running = useRef<Promise<boolean> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const saved = useRef(onSaved);
  useEffect(() => {
    saved.current = onSaved;
  });

  const flush = useCallback(async function send(): Promise<boolean> {
    clearTimeout(timer.current);
    while (running.current) await running.current;
    const data = pending.current;
    if (Object.keys(data).length === 0) return true;
    pending.current = {};
    setState("saving");
    const to = target.current;
    running.current = ("id" in to ? journalApi.update(to.id, data) : journalApi.create(to.clientId, { draft: true, ...data })).then(
      (row) => {
        target.current = { id: row.id };
        setError(null);
        setState(Object.keys(pending.current).length ? "waiting" : "saved");
        saved.current();
        return true;
      },
      (err: Error) => {
        // Newer changes win over the ones that couldn't be sent.
        pending.current = { ...data, ...pending.current };
        setError(err.message);
        setState("failed");
        // An answer like "title too long" won't change by itself.
        const final = err instanceof ApiError && err.status >= 400 && err.status < 500;
        if (!final) timer.current = setTimeout(() => void send(), RETRY_MS);
        return false;
      },
    );
    const ok = await running.current;
    running.current = null;
    return ok;
  }, []);

  const change = useCallback(
    (data: EntryChange) => {
      pending.current = { ...pending.current, ...data };
      setState("waiting");
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), WAIT_MS);
    },
    [flush],
  );

  /** Forgets changes that aren't saved yet, before the entry is deleted. */
  const drop = useCallback(async () => {
    clearTimeout(timer.current);
    pending.current = {};
    await running.current;
    return "id" in target.current ? target.current.id : null;
  }, []);

  useEffect(() => {
    const onClose = () => {
      clearTimeout(timer.current);
      const data = pending.current;
      if (Object.keys(data).length === 0) return;
      pending.current = {};
      journalApi.saveOnClose(target.current, "id" in target.current ? data : { draft: true, ...data });
    };
    window.addEventListener("pagehide", onClose);
    return () => {
      window.removeEventListener("pagehide", onClose);
      void flush();
    };
  }, [flush]);

  return { state, error, change, flush, drop };
}
