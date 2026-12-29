import { ApiError } from "@/services/api/client";

/**
 * For actions that are safe to send again: the backend finishes the work even when the connection drops, saves the
 * result, and answers a repeated request from it. Errors that the backend reports itself are not retried.
 */
export const retryLostConnection = {
  retry: (count: number, err: Error) => err instanceof ApiError && err.code === "network_error" && count < 2,
  retryDelay: (count: number) => 2000 * 2 ** count,
};

export function randomId(): string {
  // randomUUID needs HTTPS or localhost.
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}
