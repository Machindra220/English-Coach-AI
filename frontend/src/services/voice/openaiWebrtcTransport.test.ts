import { describe, expect, it, vi } from "vitest";
import { OpenAIWebRTCTransport, translateServerEvent } from "./openaiWebrtcTransport";
import type { VoiceEvent } from "./types";
import { fakeAudio, fakeStream, sessionStart } from "@/test/fakes";

class FakeDataChannel {
  readyState = "connecting";
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  send(d: string) {
    this.sent.push(d);
  }
  close = vi.fn();
  open() {
    this.readyState = "open";
    this.onopen?.();
  }
}

class FakePC {
  dc = new FakeDataChannel();
  connectionState = "new";
  ontrack: unknown = null;
  onconnectionstatechange: (() => void) | null = null;
  senders: { track: { stop: () => void } }[] = [];
  remote: unknown = null;
  close = vi.fn();
  addTrack(track: { stop: () => void }) {
    this.senders.push({ track });
  }
  getSenders() {
    return this.senders;
  }
  createDataChannel(name: string) {
    expect(name).toBe("oai-events");
    return this.dc;
  }
  async createOffer() {
    return { type: "offer", sdp: "v=0 offer" };
  }
  async setLocalDescription() {}
  async setRemoteDescription(d: unknown) {
    this.remote = d;
    queueMicrotask(() => this.dc.open());
  }
  setState(s: string) {
    this.connectionState = s;
    this.onconnectionstatechange?.();
  }
}

function setup(fetchResponse: Response = new Response("v=0 answer", { status: 201 })) {
  const pc = new FakePC();
  const fetchImpl = vi.fn(async () => fetchResponse);
  const transport = new OpenAIWebRTCTransport({ createPeerConnection: () => pc as unknown as RTCPeerConnection, fetchImpl: fetchImpl as unknown as typeof fetch });
  const events: VoiceEvent[] = [];
  transport.subscribe((e) => events.push(e));
  const { stream, track } = fakeStream();
  return { pc, fetchImpl, transport, events, stream, track };
}

describe("OpenAIWebRTCTransport", () => {
  it("connects with the ephemeral key and asks the coach to speak first", async () => {
    const { pc, fetchImpl, transport, events, stream } = setup();
    await transport.connect({ connection: sessionStart.connection, micStream: stream, audioElement: fakeAudio() });

    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.openai.com/v1/realtime/calls");
    expect(init.body).toBe("v=0 offer");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer ek_test");
    expect((init.headers as Record<string, string>)["Content-Type"]).toBe("application/sdp");
    expect(pc.remote).toEqual({ type: "answer", sdp: "v=0 answer" });
    expect(events).toContainEqual({ type: "connected" });
    expect(JSON.parse(pc.dc.sent[0])).toEqual({ type: "response.create" });
  });

  it("maps an expired/invalid key to an auth error", async () => {
    const { transport, stream } = setup(new Response("unauthorized", { status: 401 }));
    await expect(transport.connect({ connection: sessionStart.connection, micStream: stream, audioElement: fakeAudio() })).rejects.toMatchObject({ code: "auth" });
  });

  it("maps rate limits", async () => {
    const { transport, stream } = setup(new Response("", { status: 429 }));
    await expect(transport.connect({ connection: sessionStart.connection, micStream: stream, audioElement: fakeAudio() })).rejects.toMatchObject({ code: "rate_limited" });
  });

  it("reports a network failure", async () => {
    const pc = new FakePC();
    const transport = new OpenAIWebRTCTransport({
      createPeerConnection: () => pc as unknown as RTCPeerConnection,
      fetchImpl: (async () => {
        throw new TypeError("Failed to fetch");
      }) as unknown as typeof fetch,
    });
    await expect(transport.connect({ connection: sessionStart.connection, micStream: fakeStream().stream, audioElement: fakeAudio() })).rejects.toMatchObject({ code: "network_error" });
  });

  it("disconnect stops the microphone and closes the peer connection (idempotent)", async () => {
    const { pc, transport, stream, track } = setup();
    await transport.connect({ connection: sessionStart.connection, micStream: stream, audioElement: fakeAudio() });
    transport.disconnect();
    transport.disconnect();
    expect(track.stop).toHaveBeenCalled();
    expect(pc.close).toHaveBeenCalledTimes(1);
    expect(pc.dc.close).toHaveBeenCalledTimes(1);
  });

  it("mute toggles the mic track without renegotiation", async () => {
    const { transport, stream, track } = setup();
    await transport.connect({ connection: sessionStart.connection, micStream: stream, audioElement: fakeAudio() });
    transport.setMicEnabled(false);
    expect(track.enabled).toBe(false);
    transport.setMicEnabled(true);
    expect(track.enabled).toBe(true);
  });

  it("interrupt cancels an active response and clears buffered audio", async () => {
    const { pc, transport, stream } = setup();
    await transport.connect({ connection: sessionStart.connection, micStream: stream, audioElement: fakeAudio() });
    transport.onServerMessage(JSON.stringify({ type: "response.created" }));
    transport.interruptAssistant();
    const types = pc.dc.sent.map((s) => JSON.parse(s).type);
    expect(types).toContain("response.cancel");
    expect(types).toContain("output_audio_buffer.clear");
  });

  it("requestResponse adds a system cue and asks for a reply, but not while the coach is speaking", async () => {
    const { pc, transport, stream } = setup();
    await transport.connect({ connection: sessionStart.connection, micStream: stream, audioElement: fakeAudio() });
    pc.dc.sent.length = 0;
    transport.requestResponse("Ask your questions now.");
    const sent = pc.dc.sent.map((s) => JSON.parse(s));
    expect(sent.map((e) => e.type)).toEqual(["conversation.item.create", "response.create"]);
    expect(sent[0].item).toMatchObject({ role: "system", content: [{ type: "input_text", text: "Ask your questions now." }] });

    pc.dc.sent.length = 0;
    transport.onServerMessage(JSON.stringify({ type: "output_audio_buffer.started" }));
    transport.requestResponse("again");
    expect(pc.dc.sent).toEqual([]);
  });

  it("emits disconnected when the connection fails, and waits out brief drops", async () => {
    vi.useFakeTimers();
    try {
      const { pc, transport, events, stream } = setup();
      const p = transport.connect({ connection: sessionStart.connection, micStream: stream, audioElement: fakeAudio() });
      await vi.runAllTimersAsync();
      await p;
      pc.setState("disconnected");
      expect(events.at(-1)).toEqual({ type: "connection_unstable" });
      pc.setState("connected");
      expect(events.at(-1)).toEqual({ type: "connection_restored" });
      pc.setState("disconnected");
      vi.advanceTimersByTime(10_001);
      expect(events.at(-1)).toEqual({ type: "disconnected", reason: "failed" });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("translateServerEvent", () => {
  it("maps speaking indicators", () => {
    expect(translateServerEvent({ type: "input_audio_buffer.speech_started" })).toEqual([{ type: "user_speech_started" }]);
    expect(translateServerEvent({ type: "input_audio_buffer.speech_stopped", item_id: "item_9", audio_end_ms: 5300 })).toStrictEqual([
      { type: "user_speech_stopped", itemId: "item_9", audioMs: 5300 },
    ]);
    expect(translateServerEvent({ type: "output_audio_buffer.started" })).toEqual([{ type: "assistant_speech_started" }]);
    expect(translateServerEvent({ type: "output_audio_buffer.stopped" })).toEqual([{ type: "assistant_speech_stopped" }]);
  });

  it("maps user and assistant transcripts", () => {
    expect(
      translateServerEvent({ type: "conversation.item.input_audio_transcription.completed", item_id: "u1", transcript: "I am going office" }),
    ).toEqual([{ type: "transcript_final", itemId: "u1", role: "user", text: "I am going office", complete: true }]);
    expect(translateServerEvent({ type: "response.output_audio_transcript.delta", item_id: "a1", delta: "Hi" })).toEqual([
      { type: "transcript_delta", itemId: "a1", role: "assistant", delta: "Hi" },
    ]);
  });

  it("keeps the order of conversation items", () => {
    expect(translateServerEvent({ type: "conversation.item.added", item: { id: "u1", type: "message", role: "user" } })).toEqual([
      { type: "item_added", itemId: "u1", role: "user" },
    ]);
    expect(translateServerEvent({ type: "conversation.item.added", item: { id: "f", type: "function_call" } })).toEqual([]);
  });

  it("saves interrupted replies as incomplete and reports usage", () => {
    const out = translateServerEvent({
      type: "response.done",
      response: {
        id: "resp_1",
        status: "cancelled",
        output: [{ id: "a2", type: "message", role: "assistant", content: [{ type: "output_audio", transcript: "Well, I think" }] }],
        usage: {
          input_token_details: { text_tokens: 10, audio_tokens: 20, cached_tokens: 5 },
          output_token_details: { text_tokens: 3, audio_tokens: 30 },
        },
      },
    });
    expect(out[0]).toEqual({ type: "transcript_final", itemId: "a2", role: "assistant", text: "Well, I think", complete: false });
    expect(out[1]).toMatchObject({ type: "usage", responseId: "resp_1", inputAudioTokens: 20, outputAudioTokens: 30, inputCachedTokens: 5 });
  });

  it("ignores harmless cancel errors and flags session errors as fatal", () => {
    expect(translateServerEvent({ type: "error", error: { code: "response_cancel_not_active" } })).toEqual([]);
    const [e] = translateServerEvent({ type: "error", error: { type: "invalid_request_error", message: "Session expired" } });
    expect(e).toMatchObject({ type: "error", fatal: true });
  });

  it("reports transcription failures without ending the session", () => {
    const [e] = translateServerEvent({ type: "conversation.item.input_audio_transcription.failed", item_id: "u" });
    expect(e).toMatchObject({ type: "error", fatal: false, code: "transcription_failed" });
  });
});
