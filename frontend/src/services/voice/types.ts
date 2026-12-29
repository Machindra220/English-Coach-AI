/**
 * Provider-independent voice transport contract.
 *
 * The UI and session logic only consume these normalized events, so adding a
 * provider (e.g. Gemini Live in Phase 4) means writing one new transport.
 */
import type { RealtimeConnection } from "@/types/api";

export type Role = "user" | "assistant";

export type VoiceEvent =
  | { type: "connected" }
  | { type: "connection_unstable" }
  | { type: "connection_restored" }
  | { type: "disconnected"; reason: "closed" | "failed" }
  /** itemId/audioMs come from the provider's VAD (when available) and let us measure speaking time per turn. */
  | { type: "user_speech_started"; itemId?: string; audioMs?: number }
  | { type: "user_speech_stopped"; itemId?: string; audioMs?: number }
  | { type: "assistant_speech_started" }
  | { type: "assistant_speech_stopped" }
  | { type: "item_added"; itemId: string; role: Role }
  | { type: "transcript_delta"; itemId: string; role: Role; delta: string }
  | { type: "transcript_final"; itemId: string; role: Role; text: string; complete: boolean }
  | {
      type: "usage";
      responseId: string;
      kind: "response" | "transcription";
      inputTextTokens: number;
      inputAudioTokens: number;
      inputCachedTokens: number;
      outputTextTokens: number;
      outputAudioTokens: number;
      audioSeconds: number;
    }
  | { type: "error"; code: string; message: string; fatal: boolean };

export interface ConnectOptions {
  connection: RealtimeConnection;
  micStream: MediaStream;
  audioElement: HTMLAudioElement;
  signal?: AbortSignal;
  /** Set when a lost connection is replaced: how many times so far. The coach then continues instead of greeting. */
  resumed?: number;
}

export interface VoiceTransport {
  connect(options: ConnectOptions): Promise<void>;
  /** Enable or disable the outgoing microphone track without renegotiating. */
  setMicEnabled(enabled: boolean): void;
  /** Stop the assistant mid-reply (used by Pause). */
  interruptAssistant(): void;
  /**
   * Ask the coach to speak now, with a short cue it should act on (AI Presentation Coach:
   * "Take questions" after the learner finishes presenting). Optional for transports.
   */
  requestResponse?(cue: string): void;
  /** Close everything. Safe to call more than once. keepMic: the microphone is used again by the next connection. */
  disconnect(options?: { keepMic?: boolean }): void;
  subscribe(listener: (event: VoiceEvent) => void): () => void;
}

export class VoiceConnectError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "VoiceConnectError";
    this.code = code;
  }
}
