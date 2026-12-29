/** Minimal typed fetch wrapper for the backend API (proxied at /api). */
import { connectionState, patience } from "@/lib/connection";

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
  // The backend counts study days in the learner's own time zone.
  const out: Record<string, string> = { "X-Time-Offset": String(new Date().getTimezoneOffset()), ...(headers as Record<string, string> | undefined) };
  if (csrfToken && method && method.toUpperCase() !== "GET") out["X-CSRF-Token"] = csrfToken;
  return out;
}

function notifyAuthExpired(path: string, code: string) {
  // Sign-in calls report wrong passwords with 401 too; those aren't an ended session.
  if (path.startsWith("/auth/") || code !== "not_authenticated") return;
  window.dispatchEvent(new Event(AUTH_EXPIRED_EVENT));
}

export async function request<T>(path: string, init: RequestInit = {}, timeoutMs = TIMEOUT_MS): Promise<T> {
  return withFreshToken(path, timeoutMs, () => send<T>(path, init, timeoutMs));
}

async function withFreshToken<T>(path: string, timeoutMs: number, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    // The token can be stale after the session was replaced in another tab: refresh it once and retry.
    if (err instanceof ApiError && err.code === "csrf_failed" && !path.startsWith("/auth/me")) {
      const me = await send<{ csrf_token?: string }>("/auth/me", {}, timeoutMs).catch(() => null);
      if (me?.csrf_token) {
        setCsrfToken(me.csrf_token);
        return run();
      }
    }
    throw err;
  }
}

/** For answers that are a file, such as spoken text. */
export function requestBlob(path: string, init: RequestInit = {}, timeoutMs = TIMEOUT_MS): Promise<Blob> {
  return withFreshToken(path, timeoutMs, () => send<Blob>(path, init, timeoutMs, true));
}

async function send<T>(path: string, init: RequestInit, timeoutMs: number, blob = false): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs * patience());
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
    throw new ApiError(
      0,
      "network_error",
      connectionState() === "offline"
        ? "You're offline. Nothing is lost: try again when the connection is back."
        : "Can't reach the English Coach server. Check your connection and that the backend is running.",
    );
  } finally {
    clearTimeout(timer);
  }

  if (response.status === 204) return undefined as T;
  if (blob && response.ok) return (await response.blob()) as T;
  const body = await response.json().catch(() => null);
  if (!response.ok) throw errorFrom(path, response.status, body);
  return body as T;
}

function errorFrom(path: string, status: number, body: { error?: { code?: string; message?: string }; detail?: unknown } | null): ApiError {
  const err = body?.error;
  if (status === 401) notifyAuthExpired(path, err?.code ?? "");
  if (err?.code) return new ApiError(status, err.code, err.message ?? "");
  if (Array.isArray(body?.detail)) {
    const first = body.detail[0] as { msg?: string } | undefined;
    return new ApiError(status, "validation_error", first?.msg ?? "Invalid request.");
  }
  return new ApiError(status, "http_error", `Request failed (${status}).`);
}

/** The slowest upload we wait for: about 64 kbit/s. */
const SLOWEST_BYTES_PER_MS = 8;

/** POST a raw binary body (e.g. a MediaRecorder blob). Transcription + feedback can take a while. */
export function upload<T>(path: string, body: Blob): Promise<T> {
  const type = (body.type || "audio/webm").split(";")[0];
  return request<T>(path, { method: "POST", body, headers: { "Content-Type": type } }, 60_000 + body.size / SLOWEST_BYTES_PER_MS);
}

/** POST a file as the raw body and report how much was sent (fetch can't report upload progress). */
export function uploadFile<T>(path: string, file: Blob, onProgress?: (percent: number) => void): Promise<T> {
  const run = () =>
    new Promise<T>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("POST", `${BASE}${path}`);
      const headers = withCsrf("POST", { "Content-Type": "application/octet-stream" });
      for (const [name, value] of Object.entries(headers)) xhr.setRequestHeader(name, value);
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) onProgress?.(Math.round((e.loaded / e.total) * 100));
      };
      xhr.onload = () => {
        let body = null;
        try {
          body = JSON.parse(xhr.responseText);
        } catch {
          // Not JSON, e.g. an error page from a proxy.
        }
        if (xhr.status >= 200 && xhr.status < 300) resolve(body as T);
        else reject(errorFrom(path, xhr.status, body));
      };
      xhr.onerror = () => reject(new ApiError(0, "network_error", "The upload was interrupted. Check that the backend is running and try again."));
      xhr.send(file);
    });
  return withFreshToken(path, TIMEOUT_MS, run);
}

/** Fire-and-forget request that survives page unload (used when the tab closes or refreshes). */
export function beacon(path: string, payload: unknown, method: "POST" | "PUT" = "POST"): void {
  // fetch with keepalive (supported by current browsers) can carry the CSRF header, unlike sendBeacon.
  void fetch(`${BASE}${path}`, {
    method,
    body: JSON.stringify(payload),
    keepalive: true,
    credentials: "same-origin",
    headers: withCsrf(method, { "Content-Type": "application/json" }),
  }).catch(() => {});
}
