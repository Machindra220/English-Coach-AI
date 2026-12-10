import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useCamera } from "./useCamera";

class FakeVideoTrack {
  kind = "video";
  stopped = false;
  onended: (() => void) | null = null;
  stop = vi.fn(() => {
    this.stopped = true;
  });
}

function fakeCamera() {
  const track = new FakeVideoTrack();
  const stream = { getTracks: () => [track], getVideoTracks: () => [track] } as unknown as MediaStream;
  return { track, stream };
}

function stubGetUserMedia(impl: () => Promise<MediaStream>) {
  const fn = vi.fn(impl);
  Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia: fn }, configurable: true });
  return fn;
}

afterEach(() => {
  Object.defineProperty(navigator, "mediaDevices", { value: undefined, configurable: true });
});

describe("useCamera", () => {
  it("asks for video only and stops every track on stop()", async () => {
    const cam = fakeCamera();
    const gum = stubGetUserMedia(async () => cam.stream);
    const { result } = renderHook(() => useCamera());
    await act(() => result.current.start());
    expect(gum).toHaveBeenCalledWith(expect.objectContaining({ audio: false, video: expect.any(Object) }));
    expect(result.current.status).toBe("live");
    act(() => result.current.stop());
    expect(cam.track.stop).toHaveBeenCalled();
    expect(result.current.status).toBe("stopped");
    expect(result.current.stream).toBeNull();
  });

  it("stops the camera when the component unmounts", async () => {
    const cam = fakeCamera();
    stubGetUserMedia(async () => cam.stream);
    const { result, unmount } = renderHook(() => useCamera());
    await act(() => result.current.start());
    unmount();
    expect(cam.track.stopped).toBe(true);
  });

  it.each([
    ["NotAllowedError", "denied"],
    ["NotFoundError", "no_camera"],
    ["NotReadableError", "busy"],
    ["TypeError", "error"],
  ])("maps %s to %s", async (name, status) => {
    stubGetUserMedia(async () => {
      throw Object.assign(new Error(name), { name });
    });
    const { result } = renderHook(() => useCamera());
    await act(() => result.current.start());
    expect(result.current.status).toBe(status);
  });

  it("reports an unsupported browser", async () => {
    const { result } = renderHook(() => useCamera());
    await act(() => result.current.start());
    expect(result.current.status).toBe("unsupported");
  });

  it("releases a camera granted after the user already stopped", async () => {
    const cam = fakeCamera();
    let resolve!: (s: MediaStream) => void;
    stubGetUserMedia(() => new Promise((r) => (resolve = r)));
    const { result } = renderHook(() => useCamera());
    let pending!: Promise<MediaStream | null>;
    act(() => {
      pending = result.current.start();
    });
    act(() => result.current.stop());
    await act(async () => {
      resolve(cam.stream);
      await pending;
    });
    expect(cam.track.stopped).toBe(true);
    expect(result.current.status).toBe("stopped");
  });

  it("notices when the camera disconnects", async () => {
    const cam = fakeCamera();
    stubGetUserMedia(async () => cam.stream);
    const { result } = renderHook(() => useCamera());
    await act(() => result.current.start());
    act(() => cam.track.onended?.());
    expect(result.current.status).toBe("ended");
    expect(cam.track.stopped).toBe(true);
  });
});
