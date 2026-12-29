import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockBackend } from "@/test/render";
import { IDLE_MS, TICK_MS, useStudyTimer } from "./useStudyTimer";

const KEY = "POST /api/learning/activity/time";
let visible = true;
let focused = true;
let status = 204;
let calls: ReturnType<typeof mockBackend>["calls"];
const sent = () => calls.filter((c) => c.key === KEY).map((c) => c.body as { seconds: number; topic_id?: number });
const total = () => sent().reduce((n, b) => n + b.seconds, 0);
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const sign = () => window.dispatchEvent(new Event("pointerdown"));

beforeEach(() => {
  vi.useFakeTimers();
  visible = focused = true;
  status = 204;
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => (visible ? "visible" : "hidden"));
  vi.spyOn(document, "hasFocus").mockImplementation(() => focused);
  calls = mockBackend({ [KEY]: () => ({ status }) }).calls;
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("useStudyTimer", () => {
  it("sends the time once a minute for the open topic, and the rest at the end", async () => {
    const { unmount } = renderHook(() => useStudyTimer({ collectionId: 7, topicId: 1 }));
    await pass(70_000);
    expect(sent()).toEqual([{ seconds: 60, topic_id: 1 }]);
    unmount();
    expect(sent()).toEqual([{ seconds: 60, topic_id: 1 }, { seconds: 10, topic_id: 1 }]);
  });

  it("stops while the page is hidden or another window has the focus", async () => {
    renderHook(() => useStudyTimer({}));
    await pass(30_000);
    visible = false;
    document.dispatchEvent(new Event("visibilitychange"));
    expect(sent()).toEqual([{ seconds: 30 }]);
    await pass(600_000);
    visible = true;
    focused = false;
    document.dispatchEvent(new Event("visibilitychange"));
    await pass(600_000);
    expect(total()).toBe(30);
  });

  it("stops soon after the learner has left", async () => {
    const { unmount } = renderHook(() => useStudyTimer({}));
    await pass(3_600_000);
    sign();
    await pass(TICK_MS);
    unmount();
    expect(total()).toBeGreaterThanOrEqual(IDLE_MS / 1000);
    expect(total()).toBeLessThanOrEqual((IDLE_MS + 2 * TICK_MS) / 1000);
  });

  it("counts nothing when it isn't active, and splits the time between topics", async () => {
    const { rerender, unmount } = renderHook((p: { topicId: number; active: boolean }) => useStudyTimer(p), { initialProps: { topicId: 1, active: false } });
    await pass(50_000);
    rerender({ topicId: 1, active: true });
    await pass(20_000);
    rerender({ topicId: 2, active: true });
    await pass(25_000);
    unmount();
    expect(sent()).toEqual([{ seconds: 20, topic_id: 1 }, { seconds: 25, topic_id: 2 }]);
  });

  it("doesn't count a minute twice after a server error", async () => {
    status = 500;
    const { unmount } = renderHook(() => useStudyTimer({}));
    await pass(60_000);
    status = 204;
    await pass(60_000);
    unmount();
    expect(total()).toBe(120);
  });
});
