import { useEffect, useRef } from "react";
import { ApiError } from "@/services/api/client";
import { journalApi, type StudyTime } from "@/services/api/journal";

export const TICK_MS = 15_000;
const SEND_EVERY_S = 60;
/** The most the backend accepts at once. */
const MAX_SEND_S = 120;
/** Without a click, key or scroll for this long, the learner is probably away. */
export const IDLE_MS = 3 * 60_000;
const SIGNS = ["pointerdown", "pointermove", "keydown", "wheel", "scroll", "touchstart"] as const;

/** Measures study time: only while this page is visible, has the focus and is being used. */
export function useStudyTimer({ collectionId = null, topicId = null, active = true, busy = false }: {
  collectionId?: number | null;
  topicId?: number | null;
  active?: boolean;
  /** Something is being read aloud or recorded: the learner is busy without touching anything. */
  busy?: boolean;
}) {
  const isBusy = useRef(busy);
  useEffect(() => {
    isBusy.current = busy;
  }, [busy]);
  useEffect(() => {
    if (!active) return;
    let seconds = 0;
    let lastSign = Date.now();
    let from = performance.now();
    const inUse = () => document.visibilityState === "visible" && document.hasFocus() && (isBusy.current || Date.now() - lastSign < IDLE_MS);
    let counting = inUse();

    /** Adds the time since the last look, if the page was in use then. A computer that was asleep doesn't add hours. */
    const look = () => {
      const now = performance.now();
      if (counting) seconds += Math.min(now - from, TICK_MS * 1.5) / 1000;
      from = now;
      counting = inUse();
    };
    const take = (): StudyTime | null => {
      const whole = Math.min(Math.floor(seconds), MAX_SEND_S);
      if (whole < 1) return null;
      seconds -= whole;
      return { seconds: whole, ...(topicId !== null ? { topic_id: topicId } : collectionId !== null ? { collection_id: collectionId } : {}) };
    };
    const tick = () => {
      look();
      if (seconds < SEND_EVERY_S) return;
      const part = take();
      if (!part) return;
      journalApi.addTime(part).catch((err: unknown) => {
        // Not delivered: goes along with the next one. After any other answer it is dropped, so no minute is counted twice.
        if (err instanceof ApiError && err.code === "network_error") seconds = Math.min(seconds + part.seconds, MAX_SEND_S);
      });
    };
    const close = () => {
      look();
      const part = take();
      if (part) journalApi.addTimeOnClose(part);
    };
    const onVisibility = () => (document.visibilityState === "hidden" ? close() : look());
    const onSign = () => {
      lastSign = Date.now();
      if (!counting) look();
    };

    const timer = setInterval(tick, TICK_MS);
    for (const name of SIGNS) window.addEventListener(name, onSign, { passive: true, capture: true });
    window.addEventListener("focus", look);
    window.addEventListener("blur", look);
    window.addEventListener("pagehide", close);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearInterval(timer);
      for (const name of SIGNS) window.removeEventListener(name, onSign, { capture: true });
      window.removeEventListener("focus", look);
      window.removeEventListener("blur", look);
      window.removeEventListener("pagehide", close);
      document.removeEventListener("visibilitychange", onVisibility);
      close();
    };
  }, [collectionId, topicId, active]);
}
