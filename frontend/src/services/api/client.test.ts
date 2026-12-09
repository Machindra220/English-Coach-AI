import { describe, expect, it, vi } from "vitest";
import { ApiError, request } from "./client";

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
});
