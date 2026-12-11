import indexHtml from "../../index.html?raw";
import themeInit from "../../public/theme-init.js?raw";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createThemeStore, resolveTheme, THEME_STORAGE_KEY, type ThemeEnv } from "./theme";
import { ThemeToggle } from "./ThemeToggle";
import { resetThemeStoreForTests } from "./useTheme";

function fakeMedia(dark: boolean) {
  const listeners = new Set<() => void>();
  const mql = {
    matches: dark,
    addEventListener: (_: string, l: () => void) => listeners.add(l),
    removeEventListener: (_: string, l: () => void) => listeners.delete(l),
  };
  return {
    mql,
    set(v: boolean) {
      mql.matches = v;
      listeners.forEach((l) => l());
    },
    matchMedia: (() => mql) as unknown as (q: string) => MediaQueryList,
  };
}

function env(saved: string | null, systemDark: boolean) {
  const map = new Map<string, string>(saved ? [[THEME_STORAGE_KEY, saved]] : []);
  const media = fakeMedia(systemDark);
  const root = document.createElement("html");
  const e: ThemeEnv = { storage: { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v) }, matchMedia: media.matchMedia, root };
  return { e, map, media, root };
}

afterEach(() => {
  document.documentElement.className = "";
  localStorage.clear();
  resetThemeStoreForTests();
  vi.unstubAllGlobals();
});

describe("theme", () => {
  it("follows the system on the first visit", () => {
    const { e, root } = env(null, true);
    const store = createThemeStore(e);
    expect(store.get()).toEqual({ preference: "system", resolved: "dark" });
    expect(root.classList.contains("dark")).toBe(true);
    expect(root.style.colorScheme).toBe("dark");
  });

  it("a saved choice wins over the system and is persisted", () => {
    const { e, map, root } = env("light", true);
    const store = createThemeStore(e);
    expect(store.get().resolved).toBe("light");
    store.setPreference("dark");
    expect(map.get(THEME_STORAGE_KEY)).toBe("dark");
    expect(root.classList.contains("dark")).toBe(true);
  });

  it("tracks system changes only while set to system", () => {
    const { e, media, root } = env(null, false);
    const store = createThemeStore(e);
    media.set(true);
    expect(root.classList.contains("dark")).toBe(true);
    store.setPreference("light");
    media.set(false);
    media.set(true);
    expect(root.classList.contains("dark")).toBe(false);
  });

  it("ignores unknown stored values and blocked storage", () => {
    expect(createThemeStore({ ...env("purple", false).e }).get().preference).toBe("system");
    const blocked: ThemeEnv = {
      storage: { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } },
      matchMedia: null,
      root: document.createElement("html"),
    };
    const store = createThemeStore(blocked);
    expect(() => store.setPreference("dark")).not.toThrow();
    expect(store.get().resolved).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
  });

  it("index.html applies the saved theme before the app loads (no flash)", () => {
    // A classic (blocking) script in <head>, loaded from a file so the page policy needs no inline scripts.
    expect(indexHtml).toMatch(/<head>[\s\S]*<script src="\/theme-init.js"><\/script>[\s\S]*<\/head>/);
    expect(indexHtml).not.toMatch(/<script>/);
    const script = themeInit;
    localStorage.setItem(THEME_STORAGE_KEY, "dark");
    new Function(script)();
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    localStorage.setItem(THEME_STORAGE_KEY, "light");
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    new Function(script)();
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    localStorage.removeItem(THEME_STORAGE_KEY);
    new Function(script)();
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });

  it("the toggle switches theme and saves it", async () => {
    render(<ThemeToggle showLabel />);
    const btn = screen.getByRole("button", { name: "Switch to dark theme" });
    await userEvent.click(btn);
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
    expect(screen.getByRole("button", { name: "Switch to light theme" })).toBeInTheDocument();
    await act(async () => {});
  });
});
