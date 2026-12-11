import { describe, expect, it, vi } from "vitest";
import { ApiError, beacon, request, setCsrfToken } from "./client";

describe("request", () => {
  it("turns backend errors into ApiError with code and message", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: { code: "rate_limited", message: "Slow down" } }), { status: 429 })));
    await expect(request("/x")).rejects.toMatchObject({ status: 429, code: "rate_limited", message: "Slow down" });
  });

  it("reports an unreachable backend clearly", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    const err = (await request("/x").catch((e: unknown) => e)) as ApiError;
    expect(err).toBeInstanceOf(ApiError);
    expect(err.code).toBe("network_error");
  });

  it("handles FastAPI validation errors", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ detail: [{ msg: "field required" }] }), { status: 422 })));
    await expect(request("/x")).rejects.toMatchObject({ code: "validation_error", message: "field required" });
  });

  it("sends the CSRF token on changes but not on reads", async () => {
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    setCsrfToken("tok123");
    await request("/x");
    await request("/x", { method: "PUT", body: "{}" });
    beacon("/y", { a: 1 });
    const headers = fetchMock.mock.calls.map((c) => (c as unknown as [string, RequestInit])[1].headers as Record<string, string>);
    expect(headers[0]["X-CSRF-Token"]).toBeUndefined();
    expect(headers[1]["X-CSRF-Token"]).toBe("tok123");
    expect(headers[2]["X-CSRF-Token"]).toBe("tok123");
    setCsrfToken(null);
  });

  it("refreshes a stale CSRF token once and retries", async () => {
    const replies = [
      new Response(JSON.stringify({ error: { code: "csrf_failed", message: "reload" } }), { status: 403 }),
      new Response(JSON.stringify({ id: 1, csrf_token: "fresh" }), { status: 200 }),
      new Response(JSON.stringify({ ok: true }), { status: 200 }),
    ];
    const fetchMock = vi.fn(async () => replies.shift()!);
    vi.stubGlobal("fetch", fetchMock);
    setCsrfToken("stale");
    await expect(request("/x", { method: "POST", body: "{}" })).resolves.toEqual({ ok: true });
    const last = (fetchMock.mock.calls[2] as unknown as [string, RequestInit])[1].headers as Record<string, string>;
    expect(last["X-CSRF-Token"]).toBe("fresh");
    setCsrfToken(null);
  });
});
