import { afterEach, describe, expect, it, vi } from "vitest";
import { GeminiLiveTransport, mapCloseError, type LiveSocket } from "./geminiLiveTransport";
import type { LiveAudioIO } from "./audioIO";
import type { VoiceEvent } from "../types";
import { fakeAudio, fakeStream, sessionStart } from "@/test/fakes";
import { Resampler, base64ToBytes, bytesToBase64, encodeWav, floatToPcm16, pcm16ToFloat } from "./pcm";

class FakeSocket implements LiveSocket {
  readyState = 0;
  bufferedAmount = 0;
  sent: Record<string, unknown>[] = [];
  onopen: ((ev: Event) => void) | null = null;
  onmessage: ((ev: MessageEvent) => void) | null = null;
  onclose: ((ev: CloseEvent) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  closed: number | undefined;
  url: string;
  constructor(url: string) {
    this.url = url;
  }
  send(d: string) {
    this.sent.push(JSON.parse(d));
  }
  close(code?: number) {
    this.closed = code ?? 1000;
    this.readyState = 3;
  }
  open() {
    this.readyState = 1;
    this.onopen?.(new Event("open"));
  }
  receive(msg: unknown) {
    this.onmessage?.({ data: JSON.stringify(msg) } as MessageEvent);
  }
  serverClose(code: number, reason = "") {
    this.readyState = 3;
    this.onclose?.({ code, reason } as CloseEvent);
  }
}

class FakeAudioIO implements LiveAudioIO {
  played: string[] = [];
  chunk: ((b: string) => void) | null = null;
  playing = false;
  drained: (() => void) | null = null;
  stopped = 0;
  closed = false;
  pause: (() => void) | null = null;
  replies = 0;
  endReply() {
    this.replies += 1;
  }
  async startCapture(_s: MediaStream, onChunk: (b: string) => void, onPause: () => void) {
    this.chunk = onChunk;
    this.pause = onPause;
  }
  play(b: string) {
    this.played.push(b);
    this.playing = true;
  }
  stopPlayback() {
    this.stopped += 1;
    this.playing = false;
  }
  isPlaying() {
    return this.playing;
  }
  onDrained(cb: () => void) {
    this.drained = cb;
  }
  finish() {
    this.playing = false;
    this.drained?.();
  }
  close() {
    this.closed = true;
  }
}

const setup = { model: "models/gemini-4-live", generationConfig: { responseModalities: ["AUDIO"] } };
const connection = {
  ...sessionStart.connection,
  provider: "gemini",
  transport: "gemini-live-ws",
  client_secret: "auth_tokens/abc",
  connect_url: "wss://example.test/ws/BidiGenerateContentConstrained",
  setup,
};

async function flush() {
  await new Promise((r) => setTimeout(r, 0));
}

async function connected(now = () => 0, resumed = 0) {
  const sockets: FakeSocket[] = [];
  const audio = new FakeAudioIO();
  const t = new GeminiLiveTransport({
    createSocket: (url) => {
      const s = new FakeSocket(url);
      sockets.push(s);
      queueMicrotask(() => s.open());
      return s;
    },
    createAudio: () => audio,
    now,
  });
  const events: VoiceEvent[] = [];
  t.subscribe((e) => events.push(e));
  const p = t.connect({ connection, micStream: fakeStream() as unknown as MediaStream, audioElement: fakeAudio(), resumed });
  await flush();
  sockets[0].receive({ setupComplete: {} });
  await p;
  await flush();
  return { t, sockets, audio, events, socket: sockets[0] };
}

const text = (events: VoiceEvent[]) =>
  events.filter((e) => e.type === "transcript_final").map((e) => (e.type === "transcript_final" ? `${e.role}:${e.text}:${e.complete}` : ""));

afterEach(() => vi.useRealTimers());

describe("GeminiLiveTransport", () => {
  it("connects with the ephemeral token, sends the locked setup first, then asks the coach to start", async () => {
    const { socket, events } = await connected();
    expect(socket.url).toBe("wss://example.test/ws/BidiGenerateContentConstrained?access_token=auth_tokens%2Fabc");
    expect(socket.sent[0]).toEqual({ setup });
    expect(socket.sent[1]).toMatchObject({ realtimeInput: { text: expect.stringContaining("Greet") } });
    expect(events[0]).toEqual({ type: "connected" });
  });

  it("streams microphone audio as 16 kHz PCM and stops while the mic is off", async () => {
    const { socket, audio, t } = await connected();
    audio.chunk!("AAAA");
    expect(socket.sent.at(-1)).toEqual({ realtimeInput: { audio: { data: "AAAA", mimeType: "audio/pcm;rate=16000" } } });
    t.setMicEnabled(false);
    expect(socket.sent.at(-1)).toEqual({ realtimeInput: { audioStreamEnd: true } });
    const n = socket.sent.length;
    audio.chunk!("BBBB");
    expect(socket.sent.length).toBe(n);
  });

  it("skips microphone audio while the line is too slow, so the conversation doesn't fall behind", async () => {
    const { socket, audio, events } = await connected();
    socket.bufferedAmount = 200_000;
    const n = socket.sent.length;
    audio.chunk!("AAAA");
    audio.chunk!("BBBB");
    expect(socket.sent.length).toBe(n);
    socket.bufferedAmount = 0;
    audio.chunk!("CCCC");
    expect(socket.sent.at(-1)).toMatchObject({ realtimeInput: { audio: { data: "CCCC" } } });
    expect(events.map((e) => e.type)).toEqual(["connected", "connection_unstable", "connection_restored"]);
  });

  it("tells the coach the audio paused when the learner is silent, but not while the mic is off", async () => {
    const { socket, audio, t } = await connected();
    audio.pause!();
    expect(socket.sent.at(-1)).toEqual({ realtimeInput: { audioStreamEnd: true } });
    t.setMicEnabled(false);
    const n = socket.sent.length;
    audio.pause!();
    expect(socket.sent.length).toBe(n);
  });

  it("continues instead of greeting again after a reconnect, with ids that don't repeat", async () => {
    const { socket, events } = await connected(undefined, 2);
    expect(socket.sent[1]).toMatchObject({ realtimeInput: { text: expect.stringContaining("Continue") } });
    socket.receive({ serverContent: { outputTranscription: { text: "Where were we?" } } });
    socket.receive({ serverContent: { turnComplete: true } });
    const final = events.find((e) => e.type === "transcript_final");
    expect(final).toMatchObject({ itemId: expect.stringMatching(/^gemini-r2-a-/) });
  });

  it("turns transcripts into ordered user and coach turns, and reports usage once per turn", async () => {
    const { socket, audio, events } = await connected();
    vi.useFakeTimers();
    // Coach opens.
    socket.receive({ serverContent: { modelTurn: { parts: [{ inlineData: { data: "PCM1", mimeType: "audio/pcm;rate=24000" } }] } } });
    socket.receive({ serverContent: { outputTranscription: { text: "Hi! How was " } } });
    socket.receive({ serverContent: { outputTranscription: { text: "your weekend?" } } });
    socket.receive({ serverContent: { turnComplete: true }, usageMetadata: { promptTokenCount: 120, responseTokenCount: 300, responseTokensDetails: [{ modality: "AUDIO", tokenCount: 280 }] } });
    expect(audio.played).toEqual(["PCM1"]);
    audio.finish();
    // Learner answers.
    socket.receive({ serverContent: { inputTranscription: { text: "I go to " } } });
    socket.receive({ serverContent: { inputTranscription: { text: "the beach." } } });
    socket.receive({ serverContent: { outputTranscription: { text: "You went to the beach? Lovely." } } });
    socket.receive({ serverContent: { inputTranscription: { text: " Yesterday." } } }); // late, same turn
    socket.receive({ serverContent: { turnComplete: true } });
    socket.receive({ usageMetadata: { promptTokenCount: 900, promptTokensDetails: [{ modality: "AUDIO", tokenCount: 600 }, { modality: "TEXT", tokenCount: 300 }], responseTokenCount: 50 } });
    vi.advanceTimersByTime(1500);

    expect(text(events)).toEqual([
      "assistant:Hi! How was your weekend?:true",
      "assistant:You went to the beach? Lovely.:true",
      "user:I go to the beach. Yesterday.:true",
    ]);
    // The learner's turn was added before the coach's reply, so it keeps its place in the transcript.
    const added = events.filter((e) => e.type === "item_added").map((e) => (e.type === "item_added" ? e.role : ""));
    expect(added).toEqual(["assistant", "user", "assistant"]);
    const usage = events.filter((e) => e.type === "usage");
    expect(usage).toEqual([
      expect.objectContaining({ responseId: "gemini-turn-1", inputTextTokens: 120, inputAudioTokens: 0, outputAudioTokens: 280, outputTextTokens: 20 }),
      expect.objectContaining({ responseId: "gemini-turn-2", inputAudioTokens: 600, inputTextTokens: 300, outputTextTokens: 50 }),
    ]);
    expect(events.map((e) => e.type)).toContain("assistant_speech_stopped");
  });

  it("stops playback when the learner interrupts and keeps the partial reply as interrupted", async () => {
    const { socket, audio, events } = await connected();
    socket.receive({ serverContent: { modelTurn: { parts: [{ inlineData: { data: "PCM" } }] }, outputTranscription: { text: "Let me explain the" } } });
    socket.receive({ serverContent: { interrupted: true } });
    expect(audio.stopped).toBe(1);
    expect(text(events)).toEqual(["assistant:Let me explain the:false"]);
    expect(events.filter((e) => e.type === "assistant_speech_stopped")).toHaveLength(1);
  });

  it("pause drops the rest of the coach's audio for this turn", async () => {
    const { socket, audio, t } = await connected();
    socket.receive({ serverContent: { modelTurn: { parts: [{ inlineData: { data: "A" } }] } } });
    t.interruptAssistant();
    socket.receive({ serverContent: { modelTurn: { parts: [{ inlineData: { data: "B" } }] } } });
    expect(audio.played).toEqual(["A"]);
    socket.receive({ serverContent: { turnComplete: true } });
    socket.receive({ serverContent: { modelTurn: { parts: [{ inlineData: { data: "C" } }] } } });
    expect(audio.played).toEqual(["A", "C"]);
  });

  it("resumes on a new connection when Google sends goAway", async () => {
    const { sockets, events } = await connected();
    sockets[0].receive({ sessionResumptionUpdate: { newHandle: "h1", resumable: true } });
    sockets[0].receive({ goAway: { timeLeft: "10s" } });
    await flush();
    expect(sockets).toHaveLength(2);
    expect(sockets[1].sent[0]).toEqual({ setup: { ...setup, sessionResumption: { handle: "h1" } } });
    sockets[1].receive({ setupComplete: {} });
    await flush();
    expect(events.map((e) => e.type)).toEqual(expect.arrayContaining(["connection_unstable", "connection_restored"]));
    expect(events.map((e) => e.type)).not.toContain("disconnected");
  });

  it("reports a lost connection when it can't resume", async () => {
    const { socket, events } = await connected();
    socket.serverClose(1011, "Internal error");
    expect(events.at(-1)).toEqual({ type: "disconnected", reason: "failed" });
    expect(events.find((e) => e.type === "error")).toMatchObject({ code: "provider_unavailable" });
  });

  it("fails to connect with a clear error when the token is refused", async () => {
    const t = new GeminiLiveTransport({
      createSocket: (url) => {
        const s = new FakeSocket(url);
        queueMicrotask(() => s.serverClose(1008, "Invalid token"));
        return s;
      },
      createAudio: () => new FakeAudioIO(),
    });
    await expect(t.connect({ connection, micStream: fakeStream() as unknown as MediaStream, audioElement: fakeAudio() })).rejects.toMatchObject({ code: "auth" });
  });

  it("flushes the turn in progress and closes everything on disconnect", async () => {
    const { socket, audio, events, t } = await connected();
    socket.receive({ serverContent: { inputTranscription: { text: "One more thing" } } });
    t.disconnect();
    expect(text(events)).toEqual(["user:One more thing:true"]);
    expect(socket.closed).toBe(1000);
    expect(audio.closed).toBe(true);
  });

  it("maps close codes", () => {
    expect(mapCloseError(1008, "").code).toBe("auth");
    expect(mapCloseError(1011, "").code).toBe("provider_unavailable");
    expect(mapCloseError(1007, "Quota exceeded").code).toBe("rate_limited");
  });
});

describe("pcm helpers", () => {
  it("round-trips PCM16 and base64", () => {
    const samples = Float32Array.from([0, 0.5, -0.5, 1, -1]);
    const bytes = floatToPcm16(samples);
    const back = pcm16ToFloat(base64ToBytes(bytesToBase64(bytes)));
    back.forEach((v, i) => expect(v).toBeCloseTo(samples[i], 3));
  });

  it("resamples 48 kHz to 16 kHz without losing samples across chunks", () => {
    const r = new Resampler(48000, 16000);
    let total = 0;
    for (let i = 0; i < 10; i++) total += r.process(new Float32Array(480).fill(0.25)).length;
    expect(total).toBeGreaterThanOrEqual(1599);
    expect(total).toBeLessThanOrEqual(1600);
  });

  it("encodes a valid WAV header", async () => {
    const blob = encodeWav(new Float32Array(1600), 16000);
    const buf = new Uint8Array(await blob.arrayBuffer());
    expect(String.fromCharCode(...buf.slice(0, 4))).toBe("RIFF");
    expect(buf.length).toBe(44 + 3200);
    expect(blob.type).toBe("audio/wav");
  });
});
