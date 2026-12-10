/**
 * App-wide light/dark theme.
 *
 * The preference (light | dark | system) is kept in localStorage. index.html applies
 * it before the first paint (no flash); this module keeps it in sync afterwards.
 * Colours themselves are CSS variables in styles/index.css: `.dark` on <html>
 * switches every token at once.
 */
export type ThemePreference = "light" | "dark" | "system";
export type ResolvedTheme = "light" | "dark";

export const THEME_STORAGE_KEY = "english-coach.theme";
const TRANSITION_CLASS = "theme-transition";
const TRANSITION_MS = 250;

type Listener = () => void;

export interface ThemeEnv {
  storage: Pick<Storage, "getItem" | "setItem"> | null;
  matchMedia: ((q: string) => MediaQueryList) | null;
  root: HTMLElement;
}

function defaultEnv(): ThemeEnv {
  let storage: ThemeEnv["storage"] = null;
  try {
    storage = window.localStorage;
  } catch {
    storage = null; // storage blocked (privacy mode): fall back to the system theme
  }
  return { storage, matchMedia: typeof window.matchMedia === "function" ? window.matchMedia.bind(window) : null, root: document.documentElement };
}

export function readPreference(storage: ThemeEnv["storage"]): ThemePreference {
  try {
    const v = storage?.getItem(THEME_STORAGE_KEY);
    return v === "light" || v === "dark" || v === "system" ? v : "system";
  } catch {
    return "system";
  }
}

export function resolveTheme(pref: ThemePreference, systemDark: boolean): ResolvedTheme {
  return pref === "system" ? (systemDark ? "dark" : "light") : pref;
}

/** Sets the class and native control colours on <html>. Animates only when asked (a user switch). */
export function applyTheme(root: HTMLElement, theme: ResolvedTheme, animate = false) {
  const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  if (animate && !reduce) {
    root.classList.add(TRANSITION_CLASS);
    window.setTimeout(() => root.classList.remove(TRANSITION_CLASS), TRANSITION_MS);
  }
  root.classList.toggle("dark", theme === "dark");
  root.style.colorScheme = theme;
}

/** A tiny shared store so every component sees the same theme (useSyncExternalStore). */
export function createThemeStore(env: ThemeEnv = defaultEnv()) {
  const listeners = new Set<Listener>();
  const media = env.matchMedia?.("(prefers-color-scheme: dark)") ?? null;
  let preference = readPreference(env.storage);
  let snapshot = { preference, resolved: resolveTheme(preference, !!media?.matches) };

  const update = (animate: boolean) => {
    snapshot = { preference, resolved: resolveTheme(preference, !!media?.matches) };
    applyTheme(env.root, snapshot.resolved, animate);
    listeners.forEach((l) => l());
  };

  // Follow the system while the preference is "system".
  media?.addEventListener?.("change", () => {
    if (preference === "system") update(true);
  });

  applyTheme(env.root, snapshot.resolved);

  return {
    subscribe(l: Listener) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    get: () => snapshot,
    setPreference(next: ThemePreference) {
      preference = next;
      try {
        env.storage?.setItem(THEME_STORAGE_KEY, next);
      } catch {
        // Not saved (storage blocked); still applied for this visit.
      }
      update(true);
    },
  };
}

export type ThemeStore = ReturnType<typeof createThemeStore>;
