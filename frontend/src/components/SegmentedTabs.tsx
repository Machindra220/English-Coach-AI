import { cn } from "@/lib/utils";

export function SegmentedTabs<K extends string>({
  tabs,
  value,
  onChange,
  counts,
  label,
}: {
  tabs: { key: K; label: string }[];
  value: K;
  onChange: (k: K) => void;
  counts?: Partial<Record<K, number>>;
  label: string;
}) {
  return (
    <div className="inline-flex rounded-lg border border-border bg-surface p-1" role="tablist" aria-label={label}>
      {tabs.map((t) => (
        <button
          key={t.key}
          type="button"
          role="tab"
          aria-selected={value === t.key}
          onClick={() => onChange(t.key)}
          className={cn(
            "rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
            value === t.key ? "bg-primary-soft text-primary" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {t.label}
          {counts?.[t.key] !== undefined && <span className="ml-1.5 tabular-nums opacity-80">{counts[t.key]}</span>}
        </button>
      ))}
    </div>
  );
}
