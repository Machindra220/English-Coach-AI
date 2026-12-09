export function formatDuration(totalSeconds: number | null | undefined): string {
  if (totalSeconds == null) return "–";
  const s = Math.max(0, Math.round(totalSeconds));
  const m = Math.floor(s / 60);
  const rest = s % 60;
  return `${m}:${rest.toString().padStart(2, "0")}`;
}

export function formatMinutes(totalSeconds: number | null | undefined): string {
  if (totalSeconds == null) return "–";
  const m = Math.round(totalSeconds / 60);
  return m < 1 ? "<1 min" : `${m} min`;
}

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

export function formatRelativeDay(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const days = Math.floor((startOfDay(today) - startOfDay(d)) / 86_400_000);
  if (days === 0) return `Today, ${d.toLocaleTimeString(undefined, { timeStyle: "short" })}`;
  if (days === 1) return `Yesterday, ${d.toLocaleTimeString(undefined, { timeStyle: "short" })}`;
  return formatDateTime(iso);
}

function startOfDay(d: Date) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

export function formatUsd(value: number | null | undefined): string {
  if (value == null) return "–";
  if (value > 0 && value < 0.01) return "<$0.01";
  return `$${value.toFixed(2)}`;
}

export const levelLabel = (key: string) => key.charAt(0).toUpperCase() + key.slice(1);
