import { useId } from "react";
import { cn } from "@/lib/utils";
import { RATINGS } from "./fields";

/** The learner's own rating from 1 to 5; it can be taken back. */
export function Rating({ value, onChange, disabled }: { value: number | null; onChange: (v: number | null) => void; disabled?: boolean }) {
  const name = useId();
  return (
    <fieldset disabled={disabled} className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
      <legend className="float-left mr-1 text-sm">How well do you understand it?</legend>
      <span className="flex gap-1">
        {RATINGS.map((label, i) => (
          <label
            key={label}
            title={label}
            className={cn(
              "flex size-8 cursor-pointer items-center justify-center rounded-md border text-sm font-medium tabular-nums has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring",
              value === i + 1 ? "border-primary bg-primary-soft text-primary" : "border-border bg-surface text-muted-foreground hover:text-foreground",
            )}
          >
            <input type="radio" name={name} className="sr-only" checked={value === i + 1} onChange={() => onChange(i + 1)} aria-label={`${i + 1}, ${label}`} />
            {i + 1}
          </label>
        ))}
      </span>
      <span className="text-muted-foreground">{value ? RATINGS[value - 1] : "Not rated"}</span>
      {value !== null && (
        <button type="button" className="text-xs text-muted-foreground underline hover:text-foreground" onClick={() => onChange(null)}>
          Clear
        </button>
      )}
    </fieldset>
  );
}
