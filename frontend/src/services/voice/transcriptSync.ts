/**
 * Buffers finalized transcript messages and saves them to the backend in small
 * batches. Failed saves stay queued and are retried on the next flush, so a
 * short network blip doesn't lose the transcript.
 */
import type { MessageIn } from "@/types/api";

export interface TranscriptSyncApi {
  addMessages(sessionId: number, messages: MessageIn[]): Promise<unknown>;
  addMessagesBeacon(sessionId: number, messages: MessageIn[]): void;
}

export class TranscriptSync {
  private pending = new Map<string, MessageIn>();
  private inFlight: Promise<void> | null = null;
  private readonly sessionId: number;
  private readonly api: TranscriptSyncApi;

  constructor(sessionId: number, api: TranscriptSyncApi) {
    this.sessionId = sessionId;
    this.api = api;
  }

  /** Queue (or replace) a message. Later versions of the same item win. */
  enqueue(message: MessageIn) {
    this.pending.set(message.provider_item_id, message);
  }

  get size() {
    return this.pending.size;
  }

  async flush(): Promise<void> {
    // Serialize saves so concurrent callers never send the same batch twice.
    while (this.inFlight) await this.inFlight;
    if (this.pending.size === 0) return;
    const batch = [...this.pending.values()].slice(0, 100);
    const snapshot = new Map(batch.map((m) => [m.provider_item_id, m]));
    this.inFlight = (async () => {
      try {
        await this.api.addMessages(this.sessionId, batch);
        for (const [id, m] of snapshot) {
          // Only clear entries that weren't replaced while the request was in flight.
          if (this.pending.get(id) === m) this.pending.delete(id);
        }
      } catch {
        /* keep queued; retried on next flush */
      }
    })();
    try {
      await this.inFlight;
    } finally {
      this.inFlight = null;
    }
  }

  /** Best-effort save during page unload. */
  flushOnUnload() {
    if (this.pending.size === 0) return;
    this.api.addMessagesBeacon(this.sessionId, [...this.pending.values()].slice(0, 100));
    this.pending.clear();
  }
}
