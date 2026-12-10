import { Moon, Sun } from "lucide-react";
import { cn } from "@/lib/utils";
import { useTheme } from "./useTheme";

/** Sun/moon button: shows the theme you'd switch to. */
export function ThemeToggle({ className, showLabel = false }: { className?: string; showLabel?: boolean }) {
  const { theme, toggle } = useTheme();
  const toDark = theme === "light";
  const label = toDark ? "Switch to dark theme" : "Switch to light theme";
  const Icon = toDark ? Moon : Sun;
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={label}
      title={label}
      className={cn(
        "inline-flex items-center gap-2 rounded-md px-2.5 py-2 text-sm text-foreground/80 transition-colors hover:bg-muted hover:text-foreground",
        className,
      )}
    >
      <Icon className="size-4" />
      {showLabel && <span>{toDark ? "Dark theme" : "Light theme"}</span>}
    </button>
  );
}
