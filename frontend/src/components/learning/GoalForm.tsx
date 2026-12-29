import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { Alert } from "@/components/Alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useCatalog, useSettings } from "@/hooks/queries";
import { learningApi } from "@/services/api/learning";
import type { Level } from "@/types/learning";
import { ConsentNotice } from "./ConsentNotice";
import { LevelChoice } from "./LevelChoice";

/** A new collection that starts from a goal instead of material. */
export function GoalForm({ onDone }: { onDone: (collectionId: number) => void }) {
  const qc = useQueryClient();
  const [goal, setGoal] = useState("");
  const [level, setLevel] = useState<Level>("beginner");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Set once it exists, so trying again after an error doesn't create a second one.
  const [createdId, setCreatedId] = useState<number>();
  const settings = useSettings();
  const catalog = useCatalog();
  const provider = settings.data?.preferred_provider ?? "openai";
  const providerName = catalog.data?.providers.find((p) => p.id === provider)?.name ?? "your AI provider";
  const name = goal.trim();

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name || !consent || busy) return;
    setBusy(true);
    setError(null);
    try {
      const id = createdId ?? (await learningApi.createCollection({ title: name.slice(0, 200), search_mode: "hybrid", consent })).id;
      setCreatedId(id);
      await learningApi.createPlan(id, { method: "goal", level, goal: name });
      void qc.invalidateQueries({ queryKey: ["learning"] });
      onDone(id);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-5 text-sm">
      <label className="flex flex-col gap-1.5">
        <span className="font-medium">What do you want to learn?</span>
        <Input value={goal} maxLength={300} onChange={(e) => setGoal(e.target.value)} placeholder="For example: learn Kubernetes well enough to run a small cluster" />
      </label>
      <LevelChoice value={level} onChange={setLevel} disabled={busy} />
      <Alert>
        A roadmap for a goal uses the AI's general knowledge, so lessons have no sources you can open. Check important facts in the official documentation. If you
        have a good book or repository, start from that instead.
      </Alert>
      <div className="flex flex-col gap-3 rounded-lg border border-border p-4">
        <div className="font-medium">What is sent to {providerName}</div>
        <ConsentNotice provider={provider} providerName={providerName} mode="keyword" goal />
        <label className="flex items-start gap-2">
          <input type="checkbox" className="mt-0.5 size-4 accent-primary" checked={consent} disabled={busy} onChange={(e) => setConsent(e.target.checked)} />
          <span className="font-medium">I agree to send this to {providerName}</span>
        </label>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      <Button type="submit" className="self-start" disabled={!name || !consent || busy}>
        {busy && <Loader2 className="animate-spin" />} {busy ? "Making your roadmap…" : "Make my roadmap"}
      </Button>
    </form>
  );
}
