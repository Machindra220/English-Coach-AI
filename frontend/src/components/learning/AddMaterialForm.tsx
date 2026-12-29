import { useId, useRef, useState, type DragEvent, type FormEvent } from "react";
import { CheckCircle2, FileText, Loader2, UploadCloud, X, XCircle } from "lucide-react";
import { Alert } from "@/components/Alert";
import { SegmentedTabs } from "@/components/SegmentedTabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useCatalog, useSettings } from "@/hooks/queries";
import { cn } from "@/lib/utils";
import { learningApi } from "@/services/api/learning";
import type { SearchMode } from "@/types/learning";
import { ConsentNotice, SearchModeChoice } from "./ConsentNotice";
import { RepoPicker, type RepoSelection } from "./RepoPicker";
import { formatSize } from "./format";

const EXTENSIONS = ["pdf", "docx", "pptx", "md", "markdown", "txt"];
const MAX_BYTES = 25_000_000;

interface Item {
  key: number;
  file: File;
  state: "waiting" | "sending" | "done" | "error";
  percent: number;
  error?: string;
}

function problemWith(file: File): string | undefined {
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (!EXTENSIONS.includes(ext)) return "This file type isn't supported.";
  if (file.size > MAX_BYTES) return `Larger than the limit of ${formatSize(MAX_BYTES)}.`;
  if (file.size === 0) return "This file is empty.";
  return undefined;
}

/**
 * Upload files or choose a repository. Without `collectionId` it also asks for a name and consent and creates the
 * collection first. `onDone` gets the collection id once everything was accepted.
 */
export function AddMaterialForm({ collectionId, onDone, onAdded }: { collectionId?: number; onDone: (collectionId: number) => void; onAdded?: () => void }) {
  const [kind, setKind] = useState<"files" | "github">("files");
  const [items, setItems] = useState<Item[]>([]);
  const [repo, setRepo] = useState<RepoSelection | null>(null);
  const [title, setTitle] = useState("");
  const [mode, setMode] = useState<SearchMode>("hybrid");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Set once the collection exists, so trying again after an error doesn't create a second one.
  const [createdId, setCreatedId] = useState<number | undefined>(collectionId);
  const nextKey = useRef(1);
  const input = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const settings = useSettings();
  const catalog = useCatalog();
  const provider = settings.data?.preferred_provider ?? "openai";
  const providerName = catalog.data?.providers.find((p) => p.id === provider)?.name ?? "your AI provider";

  const suggestion = kind === "files" ? items[0]?.file.name.replace(/\.[^.]+$/, "") : repo?.preview.name;
  const name = (title.trim() || suggestion || "").slice(0, 200);
  const sendable = items.filter((i) => i.state !== "done" && !problemWith(i.file));
  const ready = kind === "files" ? sendable.length > 0 : repo !== null && repo.paths.length > 0 && repo.paths.length <= repo.preview.max_files;

  const addFiles = (files: FileList | null) => {
    const added = Array.from(files ?? []).map((file): Item => {
      const problem = problemWith(file);
      return { key: nextKey.current++, file, percent: 0, state: problem ? "error" : "waiting", error: problem };
    });
    setItems((old) => [...old, ...added.filter((a) => !old.some((o) => o.file.name === a.file.name && o.file.size === a.file.size))]);
  };
  const patch = (key: number, change: Partial<Item>) => setItems((old) => old.map((i) => (i.key === key ? { ...i, ...change } : i)));
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (!busy) addFiles(e.dataTransfer.files);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    try {
      let id = createdId;
      if (id === undefined) {
        id = (await learningApi.createCollection({ title: name, search_mode: mode, consent })).id;
        setCreatedId(id);
      }
      let failures = 0;
      if (kind === "files") {
        for (const item of sendable) {
          patch(item.key, { state: "sending", percent: 0, error: undefined });
          try {
            await learningApi.uploadFile(id, item.file, (percent) => patch(item.key, { percent }));
            patch(item.key, { state: "done", percent: 100 });
          } catch (err) {
            failures += 1;
            patch(item.key, { state: "error", error: (err as Error).message });
          }
        }
      } else if (repo) {
        const { url, branch, commit_sha } = repo.preview;
        await learningApi.addRepo(id, { url, branch, commit_sha, paths: repo.paths });
      }
      onAdded?.();
      if (failures === 0) onDone(id);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const someFailed = createdId !== undefined && !busy && items.some((i) => i.state === "done") && items.some((i) => i.state === "error");

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <SegmentedTabs
        label="Kind of material"
        tabs={[
          { key: "files", label: "Files" },
          { key: "github", label: "GitHub repository" },
        ]}
        value={kind}
        onChange={(k) => !busy && setKind(k)}
      />
      {kind === "files" ? (
        <div className="flex flex-col gap-3">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            className={cn(
              "flex flex-col items-center gap-2 rounded-lg border-2 border-dashed px-4 py-8 text-center text-sm",
              dragging ? "border-primary bg-primary-soft" : "border-border",
            )}
          >
            <UploadCloud className="size-8 text-muted-foreground" aria-hidden />
            <div className="font-medium">Drop files here</div>
            <Button type="button" variant="secondary" disabled={busy} onClick={() => input.current?.click()}>
              Choose files
            </Button>
            <input
              ref={input}
              type="file"
              multiple
              hidden
              data-testid="file-input"
              accept={EXTENSIONS.map((x) => `.${x}`).join()}
              onChange={(e) => {
                addFiles(e.target.files);
                e.target.value = "";
              }}
            />
            <p className="text-xs text-muted-foreground">PDF, Word, PowerPoint, Markdown or text, up to 25 MB each. Scanned PDFs without text can't be read yet.</p>
          </div>
          {items.length > 0 && (
            <ul className="flex flex-col gap-2" aria-label="Chosen files">
              {items.map((i) => (
                <li key={i.key} className="flex items-center gap-2.5 rounded-md border border-border px-3 py-2 text-sm">
                  {i.state === "done" ? (
                    <CheckCircle2 className="size-4 shrink-0 text-success" />
                  ) : i.state === "error" ? (
                    <XCircle className="size-4 shrink-0 text-danger" />
                  ) : i.state === "sending" ? (
                    <Loader2 className="size-4 shrink-0 animate-spin text-primary" />
                  ) : (
                    <FileText className="size-4 shrink-0 text-muted-foreground" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="truncate">{i.file.name}</div>
                    {i.error && <div className="text-danger">{i.error}</div>}
                    {i.state === "sending" && <ProgressBar value={i.percent} label={`Uploading ${i.file.name}`} />}
                  </div>
                  <span className="shrink-0 text-xs text-muted-foreground">{i.state === "done" ? "Uploaded" : formatSize(i.file.size)}</span>
                  {!busy && i.state !== "done" && (
                    <button type="button" aria-label={`Remove ${i.file.name}`} className="rounded p-1 text-muted-foreground hover:bg-muted" onClick={() => setItems((old) => old.filter((o) => o.key !== i.key))}>
                      <X className="size-4" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <RepoPicker value={repo} onChange={setRepo} disabled={busy} />
      )}

      {createdId === undefined && (
        <>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={titleId}>Collection name</Label>
            <Input id={titleId} value={title} maxLength={200} placeholder={suggestion || "e.g. Kubernetes in Action"} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="flex flex-col gap-3 rounded-lg border border-border p-4">
            <div className="text-sm font-medium">What is sent to {providerName}</div>
            <ConsentNotice provider={provider} providerName={providerName} mode={mode} />
            <SearchModeChoice value={mode} onChange={setMode} disabled={busy} />
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-0.5 size-4 accent-primary" checked={consent} disabled={busy} onChange={(e) => setConsent(e.target.checked)} />
              <span>
                <span className="font-medium">I agree to send this material to {providerName} as described</span>
                <span className="block text-muted-foreground">Without this you can still read the material here, and agree later.</span>
              </span>
            </label>
          </div>
        </>
      )}
      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={!ready || busy || (createdId === undefined && !name)}>
          {busy && <Loader2 className="animate-spin" />}
          {busy ? "Adding…" : createdId === undefined ? "Create collection" : "Add material"}
        </Button>
        {someFailed && (
          <Button type="button" variant="secondary" onClick={() => onDone(createdId)}>
            Continue without the failed files
          </Button>
        )}
      </div>
    </form>
  );
}

export function ProgressBar({ value, label }: { value: number; label: string }) {
  return (
    <div role="progressbar" aria-label={label} aria-valuenow={value} aria-valuemin={0} aria-valuemax={100} className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
      <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${Math.max(3, value)}%` }} />
    </div>
  );
}
