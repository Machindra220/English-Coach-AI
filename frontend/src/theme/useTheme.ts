import { useCallback, useSyncExternalStore } from "react";
import { createThemeStore, type ThemePreference, type ThemeStore } from "./theme";

let store: ThemeStore | null = null;
function getStore() {
  store ??= createThemeStore();
  return store;
}

/** For tests: start again with a fresh store (reads localStorage/matchMedia again). */
export function resetThemeStoreForTests() {
  store = null;
}

export function useTheme() {
  const s = getStore();
  const snap = useSyncExternalStore(s.subscribe, s.get, s.get);
  const setPreference = useCallback((p: ThemePreference) => getStore().setPreference(p), []);
  const toggle = useCallback(() => getStore().setPreference(getStore().get().resolved === "dark" ? "light" : "dark"), []);
  return { preference: snap.preference, theme: snap.resolved, setPreference, toggle };
}
