import { useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { Menu, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { ThemeToggle } from "@/theme/ThemeToggle";
import { NAV_ITEMS } from "./navigation";

function Brand() {
  return (
    <div className="flex items-center gap-2.5 px-2">
      <img src="/favicon.svg" alt="" className="size-7" />
      <div className="leading-tight">
        <div className="text-sm font-semibold">English Coach AI</div>
        <div className="text-xs text-muted-foreground">Personal speaking trainer</div>
      </div>
    </div>
  );
}

function NavList({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <nav aria-label="Main" className="flex flex-col gap-0.5">
      {NAV_ITEMS.map((item) =>
        item.comingIn ? (
          <div
            key={item.to}
            className="flex cursor-not-allowed items-center gap-2.5 rounded-md px-2.5 py-2 text-sm text-muted-foreground/70"
            aria-disabled="true"
            title={`Coming in ${item.comingIn}`}
          >
            <item.icon className="size-4" />
            <span className="flex-1">{item.label}</span>
            <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">{item.comingIn}</span>
          </div>
        ) : (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === "/"}
            onClick={onNavigate}
            className={({ isActive }) =>
              cn(
                "flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm transition-colors",
                isActive ? "bg-primary-soft font-medium text-primary" : "text-foreground/80 hover:bg-muted hover:text-foreground",
              )
            }
          >
            <item.icon className="size-4" />
            {item.label}
          </NavLink>
        ),
      )}
    </nav>
  );
}

export function AppLayout() {
  const [open, setOpen] = useState(false);
  const location = useLocation();
  const focusMode = location.pathname.startsWith("/practice");

  return (
    <div className="flex h-full">
      <aside className="hidden w-64 shrink-0 flex-col gap-6 border-r border-border bg-surface px-3 py-5 lg:flex">
        <Brand />
        <NavList />
        <div className="mt-auto flex flex-col gap-2">
          <ThemeToggle showLabel className="justify-start" />
          <p className="px-2 text-xs text-muted-foreground">Runs locally on your computer.</p>
        </div>
      </aside>

      {open && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
          <div className="absolute inset-0 bg-black/40" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 left-0 flex w-64 flex-col gap-6 bg-surface px-3 py-5 shadow-xl">
            <div className="flex items-center justify-between">
              <Brand />
              <button className="rounded-md p-1.5 hover:bg-muted" onClick={() => setOpen(false)} aria-label="Close menu">
                <X className="size-4" />
              </button>
            </div>
            <NavList onNavigate={() => setOpen(false)} />
            <ThemeToggle showLabel className="mt-auto justify-start" />
          </div>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center gap-3 border-b border-border bg-surface px-4 lg:hidden">
          <button className="rounded-md p-1.5 hover:bg-muted" onClick={() => setOpen(true)} aria-label="Open menu">
            <Menu className="size-5" />
          </button>
          <span className="flex-1 text-sm font-semibold">English Coach AI</span>
          <ThemeToggle />
        </header>
        <main className={cn("flex-1 overflow-y-auto", focusMode ? "" : "")}>
          <Outlet />
        </main>
      </div>
    </div>
  );
}
