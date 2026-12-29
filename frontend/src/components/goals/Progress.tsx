/** A bar with its numbers in words next to it, so nothing depends on the colour. */
export function Progress({ value, max, label }: { value: number; max: number; label: string }) {
  const done = max > 0 ? Math.min(100, Math.round((100 * value) / max)) : 0;
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={Math.min(value, max)} aria-valuetext={`${value} of ${max}`} className="h-2 w-full rounded-full bg-muted">
      <div className="h-2 rounded-full bg-primary" style={{ width: `${done}%` }} />
    </div>
  );
}
