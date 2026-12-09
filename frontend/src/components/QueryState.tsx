import { Loader2 } from "lucide-react";
import { Alert } from "./Alert";

export function Loading({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="flex items-center gap-2 py-10 text-sm text-muted-foreground" role="status">
      <Loader2 className="size-4 animate-spin" /> {label}
    </div>
  );
}

export function LoadError({ error }: { error: unknown }) {
  return (
    <Alert tone="error" title="Couldn't load this page">
      {error instanceof Error ? error.message : "Unknown error"}
    </Alert>
  );
}
