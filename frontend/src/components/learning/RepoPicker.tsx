import { useId, useMemo, useState } from "react";
import { FolderGit2, Loader2 } from "lucide-react";
import { useMutation } from "@tanstack/react-query";
import { Alert } from "@/components/Alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { learningApi } from "@/services/api/learning";
import type { RepoPreview } from "@/types/learning";
import { formatSize } from "./format";

export interface RepoSelection {
  preview: RepoPreview;
  paths: string[];
}

const SHOWN = 400;

/** Public GitHub repository: link, then a file list with sensible files already ticked. */
export function RepoPicker({ value, onChange, disabled }: { value: RepoSelection | null; onChange: (v: RepoSelection | null) => void; disabled?: boolean }) {
  const [url, setUrl] = useState("");
  const [filter, setFilter] = useState("");
  const urlId = useId();
  const check = useMutation({
    mutationFn: learningApi.previewRepo,
    onSuccess: (preview) => onChange({ preview, paths: preview.suggested }),
    onError: () => onChange(null),
  });
  const run = () => {
    if (url.trim() && !check.isPending) check.mutate(url.trim());
  };
  const files = value?.preview.files;
  const visible = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return (files ?? []).filter((f) => !q || f.path.toLowerCase().includes(q));
  }, [files, filter]);
  const chosen = useMemo(() => new Set(value?.paths), [value]);
  const setPaths = (next: Set<string>) => value && onChange({ ...value, paths: value.preview.files.filter((f) => next.has(f.path)).map((f) => f.path) });
  const toggle = (paths: string[], on: boolean) => {
    const next = new Set(chosen);
    for (const p of paths) {
      if (on) next.add(p);
      else next.delete(p);
    }
    setPaths(next);
  };
  const max = value?.preview.max_files ?? 0;
  const size = (files ?? []).reduce((n, f) => n + (chosen.has(f.path) ? f.size : 0), 0);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={urlId}>Link to a public GitHub repository</Label>
        <div className="flex gap-2">
          <Input
            id={urlId}
            value={url}
            disabled={disabled}
            placeholder="https://github.com/owner/repository"
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                run();
              }
            }}
          />
          <Button type="button" variant="secondary" onClick={run} disabled={disabled || !url.trim() || check.isPending}>
            {check.isPending ? <Loader2 className="animate-spin" /> : <FolderGit2 />} Check
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          Add <code>/tree/main/docs</code> to pre-select one folder. Code is only read as text, never run. Private repositories aren't supported yet.
        </p>
      </div>
      {check.isError && <Alert tone="error">{check.error.message}</Alert>}
      {value && (
        <fieldset disabled={disabled} className="flex min-w-0 flex-col gap-2 rounded-lg border border-border p-3">
          <legend className="px-1 text-sm font-medium">
            {value.preview.owner}/{value.preview.name}
          </legend>
          {value.preview.description && <p className="text-sm text-muted-foreground">{value.preview.description}</p>}
          <p className="text-xs text-muted-foreground">
            Branch {value.preview.branch}, commit <code>{value.preview.commit_sha.slice(0, 7)}</code>.{" "}
            {Object.keys(value.preview.excluded).length > 0 &&
              `Left out: ${Object.entries(value.preview.excluded)
                .map(([reason, n]) => `${n.toLocaleString()} ${reason}`)
                .join(", ")}.`}
          </p>
          {value.preview.truncated && <Alert tone="warning">This repository is very large, so GitHub returned only part of its file list.</Alert>}
          <div className="flex flex-wrap items-center gap-2">
            <Input aria-label="Filter files" placeholder="Filter files, e.g. docs/ or .py" value={filter} onChange={(e) => setFilter(e.target.value)} className="w-56 flex-1" />
            <Button type="button" size="sm" variant="secondary" onClick={() => toggle(visible.map((f) => f.path), true)}>
              Tick {filter ? "matches" : "all"}
            </Button>
            <Button type="button" size="sm" variant="secondary" onClick={() => toggle(visible.map((f) => f.path), false)}>
              Untick {filter ? "matches" : "all"}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setPaths(new Set(value.preview.suggested))}>
              Suggested
            </Button>
          </div>
          <ul className="max-h-72 overflow-y-auto rounded-md border border-border" aria-label="Files">
            {visible.slice(0, SHOWN).map((f) => (
              <li key={f.path} className="border-b border-border last:border-0">
                <label className="flex cursor-pointer items-center gap-2 px-2.5 py-1.5 text-sm hover:bg-muted">
                  <input type="checkbox" className="size-4 shrink-0 accent-primary" checked={chosen.has(f.path)} onChange={(e) => toggle([f.path], e.target.checked)} />
                  <span className="min-w-0 flex-1 break-all">{f.path}</span>
                  <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{formatSize(f.size)}</span>
                </label>
              </li>
            ))}
            {visible.length > SHOWN && <li className="px-2.5 py-2 text-sm text-muted-foreground">{(visible.length - SHOWN).toLocaleString()} more. Use the filter to see them.</li>}
            {visible.length === 0 && <li className="px-2.5 py-2 text-sm text-muted-foreground">No files match.</li>}
          </ul>
          <p className={chosen.size > max ? "text-sm font-medium text-danger" : "text-sm text-muted-foreground"} role="status">
            {chosen.size.toLocaleString()} of up to {max} files selected ({formatSize(size)}).{chosen.size > max && " Untick some files first."}
          </p>
        </fieldset>
      )}
    </div>
  );
}
