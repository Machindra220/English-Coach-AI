import { vi } from "vitest";
import type { VoiceEvent, VoiceTransport, ConnectOptions } from "@/services/voice/types";
import type { SessionDetail, SessionStart } from "@/types/api";

export class FakeTrack {
  enabled = true;
  stopped = false;
  kind = "audio";
  label = "";
  stop = vi.fn(() => {
    this.stopped = true;
  });
}

export function fakeStream(track = new FakeTrack()) {
  return {
    track,
    stream: {
      getTracks: () => [track],
      getAudioTracks: () => [track],
    } as unknown as MediaStream,
  };
}

export class FakeTransport implements VoiceTransport {
  listeners = new Set<(e: VoiceEvent) => void>();
  connectImpl: (o: ConnectOptions) => Promise<void> = async () => {};
  connect = vi.fn((o: ConnectOptions) => this.connectImpl(o));
  setMicEnabled = vi.fn();
  interruptAssistant = vi.fn();
  requestResponse = vi.fn();
  disconnect = vi.fn();
  subscribe(l: (e: VoiceEvent) => void) {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }
  emit(e: VoiceEvent) {
    for (const l of this.listeners) l(e);
  }
}

export const sessionSummary = {
  id: 7,
  provider: "openai",
  model: "gpt-realtime-2.1-mini",
  voice: "marin",
  mode: "realtime",
  topic_key: "office",
  topic_title: "Office Communication",
  level: "intermediate" as const,
  planned_duration_min: 1,
  status: "active" as const,
  started_at: new Date().toISOString(),
  ended_at: null,
  duration_seconds: null,
  end_reason: null,
  message_count: 0,
  user_message_count: 0,
  report_status: null,
  overall_score: null,
};

export const sessionStart: SessionStart = {
  session: sessionSummary,
  connection: {
    provider: "openai",
    transport: "openai-webrtc",
    client_secret: "ek_test",
    expires_at: new Date(Date.now() + 600_000).toISOString(),
    connect_url: "https://api.openai.com/v1/realtime/calls",
    model: "gpt-realtime-2.1-mini",
  },
};

export const endedDetail: SessionDetail = {
  ...sessionSummary,
  status: "completed",
  ended_at: new Date().toISOString(),
  duration_seconds: 42,
  end_reason: "user_ended",
  user_message_count: 1,
  messages: [],
  usage: { responses: 0, input_tokens: 0, output_tokens: 0, estimated_cost_usd: null, cost_complete: false, price_table_version: "x" },
  error_message: null,
};

export function fakeApi() {
  return {
    startSession: vi.fn(async () => sessionStart),
    reconnectSession: vi.fn(async () => sessionStart.connection),
    endSession: vi.fn(async () => endedDetail),
    endSessionBeacon: vi.fn(),
    addMessages: vi.fn(async () => ({ saved: 1 })),
    addMessagesBeacon: vi.fn(),
    addUsage: vi.fn(async () => undefined),
    heartbeat: vi.fn(async () => undefined),
  };
}

export function memoryStorage() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    map: m,
  };
}

export function fakeAudio() {
  return { volume: 1, srcObject: null, pause: vi.fn(), play: vi.fn(async () => {}) } as unknown as HTMLAudioElement;
}
