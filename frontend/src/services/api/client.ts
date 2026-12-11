/** Minimal typed fetch wrapper for the backend API (proxied at /api). */

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

const BASE = "/api";
const TIMEOUT_MS = 30_000;

/** Fired on window when the backend says the login is missing or has ended (HTTP 401). */
export const AUTH_EXPIRED_EVENT = "english-coach:auth-expired";

/**
 * CSRF token for the current sign-in. The backend returns it from /auth/me and the sign-in calls;
 * it is kept only in memory (never in localStorage) and sent on every change (POST/PUT/DELETE).
 */
let csrfToken: string | null = null;
export function setCsrfToken(token: string | null) {
  csrfToken = token;
}

function withCsrf(method: string | undefined, headers: HeadersInit | undefined): Record<string, string> {
  const out: Record<string, string> = { ...(headers as Record<string, string> | undefined) };
  if (csrfToken && method && method.toUpperCase() !== "GET") out["X-CSRF-Token"] = csrfToken;
  return out;
}

function notifyAuthExpired(path: string, code: string) {
  // Sign-in calls report wrong passwords with 401 too; those aren't an ended session.
  if (path.startsWith("/auth/") || code !== "not_authenticated") return;
  window.dispatchEvent(new Event(AUTH_EXPIRED_EVENT));
}

export async function request<T>(path: string, init: RequestInit = {}, timeoutMs = TIMEOUT_MS): Promise<T> {
  try {
    return await send<T>(path, init, timeoutMs);
  } catch (err) {
    // The token can be stale after the session was replaced in another tab: refresh it once and retry.
    if (err instanceof ApiError && err.code === "csrf_failed" && !path.startsWith("/auth/me")) {
      const me = await send<{ csrf_token?: string }>("/auth/me", {}, timeoutMs).catch(() => null);
      if (me?.csrf_token) {
        setCsrfToken(me.csrf_token);
        return send<T>(path, init, timeoutMs);
      }
    }
    throw err;
  }
}

async function send<T>(path: string, init: RequestInit, timeoutMs: number): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response: Response;
  try {
    response = await fetch(`${BASE}${path}`, {
      ...init,
      // Send the HttpOnly session cookie (same-origin only; it is never readable by this code).
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", ...withCsrf(init.method, init.headers) },
      signal: init.signal ?? controller.signal,
    });
  } catch (err) {
    if ((err as Error).name === "AbortError") {
      throw new ApiError(0, "timeout", "The server took too long to respond. Please try again.");
    }
    throw new ApiError(0, "network_error", "Can't reach the English Coach server. Is the backend running?");
  } finally {
    clearTimeout(timer);
  }

  if (response.status === 204) return undefined as T;
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const err = body?.error;
    if (response.status === 401) notifyAuthExpired(path, err?.code ?? "");
    if (err?.code) throw new ApiError(response.status, err.code, err.message);
    if (Array.isArray(body?.detail)) {
      const first = body.detail[0];
      throw new ApiError(response.status, "validation_error", first?.msg ?? "Invalid request.");
    }
    throw new ApiError(response.status, "http_error", `Request failed (${response.status}).`);
  }
  return body as T;
}

/** POST a raw binary body (e.g. a MediaRecorder blob). Transcription + feedback can take a while. */
export function upload<T>(path: string, body: Blob): Promise<T> {
  const type = (body.type || "audio/webm").split(";")[0];
  return request<T>(path, { method: "POST", body, headers: { "Content-Type": type } }, 60_000);
}

/** Fire-and-forget POST that survives page unload (used when the tab closes or refreshes). */
export function beacon(path: string, payload: unknown): void {
  // fetch with keepalive (supported by current browsers) can carry the CSRF header, unlike sendBeacon.
  void fetch(`${BASE}${path}`, {
    method: "POST",
    body: JSON.stringify(payload),
    keepalive: true,
    credentials: "same-origin",
    headers: withCsrf("POST", { "Content-Type": "application/json" }),
  }).catch(() => {});
}
