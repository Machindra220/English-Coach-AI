export function ProgressLine({ done, total }: { done: number; total: number }) {
  return (
    <div className="flex items-center gap-3 text-xs text-muted-foreground">
      <div role="progressbar" aria-label="Topics completed" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
        <div className="h-full rounded-full bg-success" style={{ width: `${(done / total) * 100}%` }} />
      </div>
      <span className="tabular-nums">
        {done} of {total} topics
      </span>
    </div>
  );
}
