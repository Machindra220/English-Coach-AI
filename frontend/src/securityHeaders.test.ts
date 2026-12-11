import { describe, expect, it } from "vitest";
import { contentSecurityPolicy, extraConnectFromEnv, securityHeaders } from "../securityHeaders";

describe("page security headers", () => {
  it("production policy allows the app, MediaPipe and both voice providers, and nothing inline", () => {
    const csp = contentSecurityPolicy({ dev: false });
    expect(csp).toContain("default-src 'self'");
    expect(csp).toMatch(/script-src 'self' 'wasm-unsafe-eval' blob:(;|$)/);
    expect(csp).not.toMatch(/script-src[^;]*'unsafe-inline'/);
    expect(csp).not.toContain("'unsafe-eval'");
    expect(csp).toMatch(/connect-src 'self' https:\/\/api\.openai\.com wss:\/\/generativelanguage\.googleapis\.com(;|$)/);
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
  });

  it("dev policy adds only what the Vite dev server needs", () => {
    const csp = contentSecurityPolicy({ dev: true, extraConnect: ["ws://127.0.0.1:9100"] });
    expect(csp).toMatch(/script-src[^;]*'unsafe-inline'/);
    expect(csp).toMatch(/connect-src[^;]*ws:[^;]*ws:\/\/127\.0\.0\.1:9100/);
  });

  it("limits camera and microphone to this site", () => {
    const h = securityHeaders({ dev: false });
    expect(h["Permissions-Policy"]).toContain("camera=(self)");
    expect(h["Permissions-Policy"]).toContain("microphone=(self)");
    expect(h["X-Frame-Options"]).toBe("DENY");
  });

  it("ignores malformed extra connect entries", () => {
    expect(extraConnectFromEnv("ws://localhost:9 bad; https://x.example 'self'")).toEqual(["ws://localhost:9", "https://x.example"]);
  });
});
