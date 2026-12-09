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

export async function request<T>(path: string, init: RequestInit = {}, timeoutMs = TIMEOUT_MS): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response: Response;
  try {
    response = await fetch(`${BASE}${path}`, {
      ...init,
      headers: { "Content-Type": "application/json", ...(init.headers ?? {}) },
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
  const data = JSON.stringify(payload);
  try {
    void fetch(`${BASE}${path}`, {
      method: "POST",
      body: data,
      keepalive: true,
      headers: { "Content-Type": "application/json" },
    }).catch(() => {});
  } catch {
    // keepalive unsupported: fall back to sendBeacon (the backend accepts text/plain here).
    navigator.sendBeacon?.(`${BASE}${path}`, new Blob([data], { type: "text/plain" }));
  }
}
