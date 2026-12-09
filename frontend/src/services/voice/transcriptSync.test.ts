import { describe, expect, it, vi } from "vitest";
import { TranscriptSync } from "./transcriptSync";

const msg = (id: string, text = "hello") => ({ provider_item_id: id, role: "user" as const, text, is_complete: true });

describe("TranscriptSync", () => {
  it("saves queued messages and clears them", async () => {
    const api = { addMessages: vi.fn(async () => ({})), addMessagesBeacon: vi.fn() };
    const sync = new TranscriptSync(1, api);
    sync.enqueue(msg("a"));
    sync.enqueue(msg("b"));
    await sync.flush();
    expect(api.addMessages).toHaveBeenCalledWith(1, [msg("a"), msg("b")]);
    expect(sync.size).toBe(0);
  });

  it("keeps messages after a failed save and retries", async () => {
    const api = { addMessages: vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue({}), addMessagesBeacon: vi.fn() };
    const sync = new TranscriptSync(1, api);
    sync.enqueue(msg("a"));
    await sync.flush();
    expect(sync.size).toBe(1);
    await sync.flush();
    expect(sync.size).toBe(0);
    expect(api.addMessages).toHaveBeenCalledTimes(2);
  });

  it("latest version of an item wins", async () => {
    const api = { addMessages: vi.fn(async () => ({})), addMessagesBeacon: vi.fn() };
    const sync = new TranscriptSync(1, api);
    sync.enqueue(msg("a", "Let"));
    sync.enqueue(msg("a", "Let me check."));
    await sync.flush();
    expect(api.addMessages).toHaveBeenCalledWith(1, [msg("a", "Let me check.")]);
  });

  it("uses the unload-safe path on page close", () => {
    const api = { addMessages: vi.fn(), addMessagesBeacon: vi.fn() };
    const sync = new TranscriptSync(3, api);
    sync.enqueue(msg("a"));
    sync.flushOnUnload();
    expect(api.addMessagesBeacon).toHaveBeenCalledWith(3, [msg("a")]);
    expect(sync.size).toBe(0);
  });
});

describe("TranscriptSync concurrency", () => {
  it("does not send the same message twice when flushes overlap", async () => {
    let resolveFirst!: () => void;
    const api = {
      addMessages: vi.fn().mockImplementationOnce(() => new Promise<void>((r) => (resolveFirst = r))).mockResolvedValue({}),
      addMessagesBeacon: vi.fn(),
    };
    const sync = new TranscriptSync(1, api);
    sync.enqueue(msg("a"));
    const p1 = sync.flush();
    sync.enqueue(msg("b"));
    const p2 = sync.flush();
    const p3 = sync.flush();
    resolveFirst();
    await Promise.all([p1, p2, p3]);
    const sent = api.addMessages.mock.calls.flatMap((c) => (c as unknown as [number, { provider_item_id: string }[]])[1].map((m) => m.provider_item_id));
    expect(sent.sort()).toEqual(["a", "b"]);
  });
});
