import { Suspense, useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { ChevronsUpDown, LogOut, Menu, UserCog, X } from "lucide-react";
import { useAuth } from "@/auth/useAuth";
import { ConnectionNotice } from "@/components/ConnectionNotice";
import { Loading } from "@/components/QueryState";
import { PageErrorBoundary } from "@/lib/lazyPage";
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

/** Who is signed in. Opens a small menu with Account settings and Log out. */
function AccountMenu({ onNavigate }: { onNavigate?: () => void }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    rootRef.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!user) return null;

  const onLogout = async () => {
    setBusy(true);
    try {
      await logout();
    } finally {
      navigate("/login", { replace: true });
    }
  };
  const onMenuKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>("[role=menuitem]"));
    const i = items.indexOf(document.activeElement as HTMLElement);
    items[(i + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length]?.focus();
  };
  const itemClass = "flex w-full items-center gap-2 rounded px-2.5 py-2 text-left text-sm hover:bg-muted focus-visible:bg-muted focus-visible:outline-none";

  return (
    <div ref={rootRef} className="relative">
      {open && (
        <div
          id={menuId}
          role="menu"
          aria-label="Account"
          onKeyDown={onMenuKey}
          className="absolute inset-x-0 bottom-full z-50 mb-2 rounded-md border border-border bg-surface p-1 shadow-lg"
        >
          <div className="border-b border-border px-2.5 pb-2 pt-1.5">
            <div className="truncate text-sm font-medium">{user.name}</div>
            <div className="truncate text-xs text-muted-foreground">{user.email}</div>
          </div>
          <div className="pt-1">
            <button
              type="button"
              role="menuitem"
              className={itemClass}
              onClick={() => {
                setOpen(false);
                onNavigate?.();
                navigate("/account");
              }}
            >
              <UserCog className="size-4 text-muted-foreground" />
              Account settings
            </button>
            <button type="button" role="menuitem" className={itemClass} onClick={onLogout} disabled={busy}>
              <LogOut className="size-4 text-muted-foreground" />
              {busy ? "Logging out…" : "Log out"}
            </button>
          </div>
        </div>
      )}
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={`Account menu for ${user.name}`}
        className="flex w-full items-center gap-2 rounded-md border border-border px-2.5 py-2 text-left hover:bg-muted"
      >
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary-soft text-xs font-semibold text-primary" aria-hidden>
          {initials(user.name || user.email)}
        </span>
        <span className="min-w-0 flex-1 leading-tight">
          <span className="block truncate text-sm font-medium">{user.name}</span>
          <span className="block truncate text-xs text-muted-foreground">{user.email}</span>
        </span>
        <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      </button>
    </div>
  );
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase() || "?";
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
          <AccountMenu />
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
            <div className="mt-auto flex flex-col gap-2">
              <ThemeToggle showLabel className="justify-start" />
              <AccountMenu onNavigate={() => setOpen(false)} />
            </div>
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
        <ConnectionNotice />
        <main className={cn("flex-1 overflow-y-auto", focusMode ? "" : "")}>
          <PageErrorBoundary key={location.pathname}>
            <Suspense
              fallback={
                <div className="px-6">
                  <Loading />
                </div>
              }
            >
              <Outlet />
            </Suspense>
          </PageErrorBoundary>
        </main>
      </div>
    </div>
  );
}
