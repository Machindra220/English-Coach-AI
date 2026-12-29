/** What the browser knows about the internet connection, and what the app does with it on slow lines. */
import { useSyncExternalStore } from "react";

interface NetworkInformation extends EventTarget {
  effectiveType?: string;
  downlink?: number;
  saveData?: boolean;
}

const info = (): NetworkInformation | undefined => (navigator as Navigator & { connection?: NetworkInformation }).connection;

export type ConnectionState = "ok" | "slow" | "offline";

/** Firefox and Safari don't report the speed; there the connection counts as "ok" until it is offline. */
export function connectionState(): ConnectionState {
  if (typeof navigator === "undefined") return "ok";
  if (navigator.onLine === false) return "offline";
  const c = info();
  return c && (c.saveData || ["slow-2g", "2g", "3g"].includes(c.effectiveType ?? "")) ? "slow" : "ok";
}

export const isSlow = () => connectionState() !== "ok";

/** Waits this many times longer before giving up, or before asking again, on a slow connection. */
export const patience = () => (isSlow() ? 3 : 1);

function subscribe(onChange: () => void) {
  const c = info();
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  c?.addEventListener?.("change", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
    c?.removeEventListener?.("change", onChange);
  };
}

export const useConnection = () => useSyncExternalStore(subscribe, connectionState);
