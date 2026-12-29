import { cn } from "@/lib/utils";
import type { Level } from "@/types/learning";

const LEVELS: { key: Level; label: string }[] = [
  { key: "beginner", label: "New to it" },
  { key: "intermediate", label: "Know the basics" },
  { key: "advanced", label: "Experienced" },
];

export function LevelChoice({ value, onChange, disabled }: { value: Level; onChange: (l: Level) => void; disabled?: boolean }) {
  return (
    <fieldset className="flex flex-col gap-1.5 text-sm" disabled={disabled}>
      <legend className="mb-1.5 font-medium">Your level in this subject</legend>
      <div className="flex flex-wrap gap-2">
        {LEVELS.map((l) => (
          <label
            key={l.key}
            className={cn(
              "cursor-pointer rounded-md border px-3 py-1.5 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
              value === l.key ? "border-primary bg-primary-soft font-medium text-primary" : "border-border bg-surface hover:bg-muted",
            )}
          >
            <input type="radio" name="learning-level" className="sr-only" checked={value === l.key} onChange={() => onChange(l.key)} />
            {l.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
