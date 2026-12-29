import { NavLink } from "react-router-dom";
import { cn } from "@/lib/utils";

const TABS = [
  { to: "/learning/overview", label: "Overview" },
  { to: "/learning", label: "My Learning" },
  { to: "/learning/voice", label: "Voice Learning" },
  { to: "/learning/journal", label: "Journal" },
  { to: "/learning/analytics", label: "Analytics" },
  { to: "/learning/goals", label: "Goals" },
];

/** The main areas of the Learning Studio. */
export function StudioTabs() {
  return (
    <nav aria-label="Learning Studio" className="mb-5 max-w-full overflow-x-auto">
      <ul className="inline-flex rounded-lg border border-border bg-surface p-1">
        {TABS.map((t) => (
          <li key={t.to}>
            <NavLink
              to={t.to}
              end
              className={({ isActive }) =>
                cn("block whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium transition-colors", isActive ? "bg-primary-soft text-primary" : "text-muted-foreground hover:text-foreground")
              }
            >
              {t.label}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
