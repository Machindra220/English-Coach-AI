import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "@/services/api/client";
import { VoiceConnectError } from "@/services/voice/types";
import { ACTIVE_SESSION_KEY, micErrorFromException, useVoiceSession } from "./useVoiceSession";
import { FakeTransport, fakeApi, fakeAudio, fakeStream, memoryStorage } from "@/test/fakes";

const params = { topic_key: "office", level: "intermediate" as const, duration_min: 1 };

function setup(opts: { getUserMedia?: () => Promise<MediaStream> } = {}) {
  const api = fakeApi();
  const transport = new FakeTransport();
  const storage = memoryStorage();
  const media = fakeStream();
  const getUserMedia = vi.fn(opts.getUserMedia ?? (async () => media.stream));
  const hook = renderHook(() =>
    useVoiceSession({ api, createTransport: () => transport, getUserMedia, storage, createAudioElement: fakeAudio }),
  );
  return { api, transport, storage, media, getUserMedia, hook };
}

describe("useVoiceSession", () => {
  it("goes live, records the transcript in conversation order and ends cleanly", async () => {
    const { api, transport, storage, media, hook } = setup();
    await act(() => hook.result.current.start(params));
    expect(hook.result.current.state.status).toBe("live");
    expect(storage.map.get(ACTIVE_SESSION_KEY)).toBe("7");

    act(() => {
      transport.emit({ type: "item_added", itemId: "a1", role: "assistant" });
      transport.emit({ type: "transcript_final", itemId: "a1", role: "assistant", text: "Hi! How was your day?", complete: true });
      transport.emit({ type: "user_speech_started", itemId: "u1", audioMs: 1200 });
      transport.emit({ type: "user_speech_stopped", itemId: "u1", audioMs: 3700 });
      transport.emit({ type: "item_added", itemId: "u1", role: "user" });
      transport.emit({ type: "item_added", itemId: "a2", role: "assistant" });
      transport.emit({ type: "transcript_final", itemId: "a2", role: "assistant", text: "Sounds busy!", complete: true });
      // The learner's transcript arrives after the coach already replied.
      transport.emit({ type: "transcript_final", itemId: "u1", role: "user", text: "I have many work.", complete: true });
    });
    expect(hook.result.current.state.entries.map((e) => e.itemId)).toEqual(["a1", "u1", "a2"]);

    await act(() => hook.result.current.stop());
    expect(hook.result.current.state.status).toBe("ended");
    expect(transport.disconnect).toHaveBeenCalled();
    expect(media.track.stop).toHaveBeenCalled();
    expect(api.endSession).toHaveBeenCalledWith(7, "user_ended", undefined);
    const saved = api.addMessages.mock.calls.flatMap(
      (c) => (c as unknown as [number, { provider_item_id: string; sequence: number; speech_ms?: number }[]])[1],
    );
    const user = saved.find((m) => m.provider_item_id === "u1");
    expect(user?.sequence).toBe(2);
    // Speaking time measured from the VAD start/stop offsets.
    expect(user?.speech_ms).toBe(2500);
    expect(saved.find((m) => m.provider_item_id === "a1")?.speech_ms).toBeUndefined();
    expect(storage.map.has(ACTIVE_SESSION_KEY)).toBe(false);
    expect(hook.result.current.state.result?.duration_seconds).toBe(42);
  });

  it("passes presentation options to the backend and forwards a response request", async () => {
    const { api, transport, hook } = setup();
    const presentation = { mode: "presentation" as const, presentation_topic: "business_idea" as const };
    await act(() => hook.result.current.start({ ...params, topic_key: "pc_presentation", presentation }));
    expect(api.startSession).toHaveBeenCalledWith(expect.objectContaining({ topic_key: "pc_presentation", presentation }));
    act(() => hook.result.current.requestResponse("cue"));
    expect(transport.requestResponse).toHaveBeenCalledWith("cue");
    act(() => hook.result.current.togglePause());
    act(() => hook.result.current.requestResponse("cue2"));
    expect(transport.requestResponse).toHaveBeenCalledTimes(1);
  });

  it("shows live transcript deltas before the final text", async () => {
    const { transport, hook } = setup();
    await act(() => hook.result.current.start(params));
    act(() => {
      transport.emit({ type: "transcript_delta", itemId: "a1", role: "assistant", delta: "Hello" });
      transport.emit({ type: "transcript_delta", itemId: "a1", role: "assistant", delta: " there" });
    });
    expect(hook.result.current.state.entries[0]).toMatchObject({ text: "Hello there", final: false });
  });

  it("does not create a session when the microphone is blocked", async () => {
    const { api, hook } = setup({
      getUserMedia: async () => {
        throw Object.assign(new Error("denied"), { name: "NotAllowedError" });
      },
    });
    await act(() => hook.result.current.start(params));
    expect(hook.result.current.state.status).toBe("error");
    expect(hook.result.current.state.error?.code).toBe("mic_denied");
    expect(api.startSession).not.toHaveBeenCalled();
  });

  it("releases the microphone when the backend refuses to start (missing key)", async () => {
    const { api, media, hook } = setup();
    api.startSession.mockRejectedValueOnce(new ApiError(400, "api_key_missing", "Add your API key"));
    await act(() => hook.result.current.start(params));
    expect(hook.result.current.state.error).toEqual({ code: "api_key_missing", message: "Add your API key" });
    expect(media.track.stop).toHaveBeenCalled();
  });

  it("ends the backend session and cleans up when the voice connection fails", async () => {
    const { api, transport, media, hook } = setup();
    transport.connectImpl = async () => {
      throw new VoiceConnectError("auth", "OpenAI refused the voice connection");
    };
    await act(() => hook.result.current.start(params));
    expect(hook.result.current.state.status).toBe("error");
    expect(hook.result.current.state.error?.code).toBe("auth");
    expect(api.endSession).toHaveBeenCalledWith(7, "error", "OpenAI refused the voice connection");
    expect(transport.disconnect).toHaveBeenCalled();
    expect(media.track.stop).toHaveBeenCalled();
  });

  it("fatal provider errors end the session; minor ones show a notice", async () => {
    const { api, transport, hook } = setup();
    await act(() => hook.result.current.start(params));
    act(() => transport.emit({ type: "error", code: "transcription_failed", message: "Couldn't transcribe", fatal: false }));
    expect(hook.result.current.state.notice).toBe("Couldn't transcribe");
    expect(hook.result.current.state.status).toBe("live");
    await act(async () => transport.emit({ type: "error", code: "x", message: "Session expired", fatal: true }));
    await waitFor(() => expect(hook.result.current.state.status).toBe("ended"));
    expect(api.endSession).toHaveBeenCalledWith(7, "error", "Session expired");
  });

  it("mute and pause control the mic and interrupt the coach", async () => {
    const { transport, hook } = setup();
    await act(() => hook.result.current.start(params));
    act(() => hook.result.current.toggleMute());
    expect(transport.setMicEnabled).toHaveBeenLastCalledWith(false);
    expect(hook.result.current.state.muted).toBe(true);
    act(() => hook.result.current.toggleMute());
    act(() => hook.result.current.togglePause());
    expect(transport.interruptAssistant).toHaveBeenCalled();
    expect(transport.setMicEnabled).toHaveBeenLastCalledWith(false);
    act(() => hook.result.current.togglePause());
    expect(transport.setMicEnabled).toHaveBeenLastCalledWith(true);
  });

  it("ends automatically at the planned duration, not counting paused time", async () => {
    vi.useFakeTimers();
    try {
      const { api, hook } = setup();
      await act(() => hook.result.current.start(params));
      await act(async () => vi.advanceTimersByTime(30_000));
      act(() => hook.result.current.togglePause());
      await act(async () => vi.advanceTimersByTime(60_000));
      expect(hook.result.current.state.status).toBe("live");
      act(() => hook.result.current.togglePause());
      await act(async () => vi.advanceTimersByTime(31_000));
      expect(api.endSession).toHaveBeenCalledWith(7, "time_limit", undefined);
    } finally {
      vi.useRealTimers();
    }
  });

  it("sends usage to the backend", async () => {
    const { api, transport, hook } = setup();
    await act(() => hook.result.current.start(params));
    act(() =>
      transport.emit({
        type: "usage",
        responseId: "resp_1",
        kind: "response",
        inputTextTokens: 1,
        inputAudioTokens: 2,
        inputCachedTokens: 0,
        outputTextTokens: 3,
        outputAudioTokens: 4,
        audioSeconds: 0,
      }),
    );
    expect(api.addUsage).toHaveBeenCalledWith(7, expect.objectContaining({ provider_response_id: "resp_1", output_audio_tokens: 4 }));
  });

  it("closes a session left open by a page refresh", () => {
    const api = fakeApi();
    const storage = memoryStorage();
    storage.setItem(ACTIVE_SESSION_KEY, "12");
    const hook = renderHook(() =>
      useVoiceSession({ api, createTransport: () => new FakeTransport(), getUserMedia: vi.fn(), storage, createAudioElement: fakeAudio }),
    );
    expect(api.endSessionBeacon).toHaveBeenCalledWith(12, "page_refresh");
    expect(hook.result.current.state.notice).toMatch(/interrupted/);
    expect(storage.map.has(ACTIVE_SESSION_KEY)).toBe(false);
  });

  it("closing the tab saves the transcript and ends the session", async () => {
    const { api, transport, hook } = setup();
    await act(() => hook.result.current.start(params));
    act(() => {
      transport.emit({ type: "transcript_final", itemId: "u1", role: "user", text: "Bye", complete: true });
    });
    api.addMessages.mockImplementation(() => new Promise(() => {})); // pretend the save is still pending
    window.dispatchEvent(new Event("pagehide"));
    expect(api.endSessionBeacon).toHaveBeenCalledWith(7, "page_closed");
    expect(transport.disconnect).toHaveBeenCalled();
  });

  it("leaving the page ends the session", async () => {
    const { api, hook } = setup();
    await act(() => hook.result.current.start(params));
    hook.unmount();
    await waitFor(() => expect(api.endSession).toHaveBeenCalledWith(7, "page_closed", undefined));
  });

  it("cancel while connecting does not leave a session open", async () => {
    const { api, transport, hook } = setup();
    let release!: () => void;
    transport.connectImpl = (o) =>
      new Promise((resolve, reject) => {
        release = resolve;
        o.signal?.addEventListener("abort", () => reject(new VoiceConnectError("aborted", "cancelled")));
      });
    let starting!: Promise<void>;
    act(() => {
      starting = hook.result.current.start(params);
    });
    await waitFor(() => expect(transport.connect).toHaveBeenCalled());
    await act(() => hook.result.current.cancel());
    await act(() => starting);
    release();
    expect(api.endSession).toHaveBeenCalledWith(7, "user_ended", undefined);
    expect(hook.result.current.state.status).toBe("ended");
  });
});

describe("micErrorFromException", () => {
  it.each([
    ["NotAllowedError", "mic_denied"],
    ["NotFoundError", "mic_missing"],
    ["NotReadableError", "mic_busy"],
    ["Weird", "mic_error"],
  ])("%s -> %s", (name, code) => {
    expect(micErrorFromException({ name }).code).toBe(code);
  });
});

describe("automatic noise reduction", () => {
  const audio = (fn: ReturnType<typeof vi.fn>) => (fn.mock.calls[0] as unknown as [MediaStreamConstraints])[0].audio;

  it("leaves it to OpenAI and says which microphone is connected", async () => {
    const { api, getUserMedia, media, hook } = setup();
    media.track.label = "Headset (WH-1000XM4 Hands-Free)";
    await act(() => hook.result.current.start({ ...params, noise: { setting: "auto", provider: "openai" } }));
    expect(audio(getUserMedia)).toMatchObject({ echoCancellation: true, noiseSuppression: false, autoGainControl: true });
    expect(api.startSession).toHaveBeenCalledWith({ ...params, microphone: "headset" });
  });

  it.each([
    ["auto", "gemini", true],
    ["headset", "gemini", false],
    ["off", "openai", true],
    ["laptop", "openai", false],
  ] as const)("%s with %s: browser stage %s", async (setting, provider, expected) => {
    const { getUserMedia, hook } = setup();
    await act(() => hook.result.current.start({ ...params, noise: { setting, provider } }));
    expect(audio(getUserMedia)).toMatchObject({ noiseSuppression: expected });
  });
});

describe("a lost voice connection", () => {
  const drop = (t: FakeTransport) => act(async () => t.emit({ type: "disconnected", reason: "failed" }));

  it("is replaced while the microphone, the transcript and the mute button stay as they are", async () => {
    const { api, transport, media, hook } = setup();
    await act(() => hook.result.current.start({ ...params, noise: { setting: "auto", provider: "openai" } }));
    act(() => transport.emit({ type: "transcript_final", itemId: "u1", role: "user", text: "Before the drop.", complete: true }));
    act(() => hook.result.current.toggleMute());
    act(() => transport.emit({ type: "error", code: "provider_unavailable", message: "Temporarily unavailable.", fatal: false }));
    expect(hook.result.current.state.notice).not.toBeNull();
    await drop(transport);
    await waitFor(() => expect(transport.connect).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(hook.result.current.state.reconnecting).toBe(false));
    expect(hook.result.current.state).toMatchObject({ status: "live", unstable: false, muted: true, notice: null });
    expect(hook.result.current.state.entries).toHaveLength(1);
    expect(transport.disconnect).toHaveBeenCalledWith({ keepMic: true });
    expect(transport.connect.mock.calls[1][0].resumed).toBe(1);
    expect(transport.setMicEnabled).toHaveBeenLastCalledWith(false);
    expect(media.track.stop).not.toHaveBeenCalled();
    expect(api.reconnectSession).toHaveBeenCalledWith(7, {});
    expect(api.endSession).not.toHaveBeenCalled();
  });

  it("is tried several times before the session is saved and ended", async () => {
    vi.useFakeTimers();
    try {
      const { api, transport, hook } = setup();
      await act(() => hook.result.current.start(params));
      api.reconnectSession.mockRejectedValue(new ApiError(0, "network_error", "offline"));
      await drop(transport);
      expect(hook.result.current.state).toMatchObject({ status: "live", reconnecting: true });
      const before = hook.result.current.state.elapsedSeconds;
      await act(async () => vi.advanceTimersByTimeAsync(8_000));
      expect(api.reconnectSession).toHaveBeenCalledTimes(3);
      expect(hook.result.current.state.elapsedSeconds).toBe(before); // waiting doesn't use up practice time
      await act(async () => vi.advanceTimersByTimeAsync(31_000));
      expect(api.reconnectSession).toHaveBeenCalledTimes(5);
      expect(api.endSession).toHaveBeenCalledWith(7, "connection_lost", expect.any(String));
      expect(hook.result.current.state).toMatchObject({ status: "ended", error: { code: "connection_lost" } });
    } finally {
      vi.useRealTimers();
    }
  });

  it("is not tried again when the backend refuses, or after the learner ended the session", async () => {
    vi.useFakeTimers();
    try {
      const { api, transport, hook } = setup();
      await act(() => hook.result.current.start(params));
      api.reconnectSession.mockRejectedValue(new ApiError(0, "network_error", "offline"));
      await drop(transport);
      await act(async () => vi.advanceTimersByTimeAsync(100));
      await act(() => hook.result.current.stop());
      await act(async () => vi.advanceTimersByTimeAsync(60_000));
      expect(api.reconnectSession).toHaveBeenCalledTimes(1);

      const second = setup();
      await act(() => second.hook.result.current.start(params));
      second.api.reconnectSession.mockRejectedValue(new ApiError(409, "session_ended", "over"));
      await drop(second.transport);
      await act(async () => vi.advanceTimersByTimeAsync(100));
      expect(second.api.reconnectSession).toHaveBeenCalledTimes(1);
      expect(second.hook.result.current.state.status).toBe("ended");
    } finally {
      vi.useRealTimers();
    }
  });
});
