import { Suspense } from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConnectionNotice } from "@/components/ConnectionNotice";
import { ApiError, request } from "@/services/api/client";
import { tuneOpus } from "@/services/voice/openaiWebrtcTransport";
import { connectionState, patience } from "./connection";
import { PageErrorBoundary, lazyPage, loadWithRetry } from "./lazyPage";
import { microphoneKind } from "./microphone";
import { retryLostConnection } from "./retry";
import { fakeStream } from "@/test/fakes";

function network(online: boolean, effectiveType?: string) {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(online);
  Object.defineProperty(navigator, "connection", { value: effectiveType ? { effectiveType } : undefined, configurable: true });
}
afterEach(() => {
  Object.defineProperty(navigator, "connection", { value: undefined, configurable: true });
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("connection", () => {
  it("knows slow and offline, and waits longer then", () => {
    network(true, "4g");
    expect([connectionState(), patience()]).toEqual(["ok", 1]);
    network(true, "2g");
    expect([connectionState(), patience()]).toEqual(["slow", 3]);
    network(false);
    expect(connectionState()).toBe("offline");
  });

  it("shows a notice while offline and removes it afterwards; the slow notice can be hidden", async () => {
    network(true);
    render(<ConnectionNotice />);
    expect(screen.queryByRole("status")).toBeNull();
    network(false);
    act(() => void window.dispatchEvent(new Event("offline")));
    expect(screen.getByRole("status")).toHaveTextContent(/No internet connection/);
    network(true, "3g");
    act(() => void window.dispatchEvent(new Event("online")));
    expect(screen.getByRole("status")).toHaveTextContent(/slow/);
    await userEvent.click(screen.getByRole("button", { name: "Hide this notice" }));
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("gives slow requests more time and explains being offline", async () => {
    vi.useFakeTimers();
    network(true, "2g");
    vi.stubGlobal("fetch", (_url: string, init: RequestInit) => new Promise((_ok, fail) => init.signal!.addEventListener("abort", () => fail(new DOMException("x", "AbortError")))));
    const result = request("/catalog").catch((e: ApiError) => e.code);
    let done = false;
    void result.then(() => (done = true));
    await vi.advanceTimersByTimeAsync(80_000);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(11_000);
    expect(await result).toBe("timeout");

    network(false);
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("Failed to fetch");
    });
    await expect(request("/catalog")).rejects.toThrow(/You're offline/);
  });

  it("repeats only requests that were lost on the way", () => {
    const { retry } = retryLostConnection;
    expect(retry(0, new ApiError(0, "network_error", ""))).toBe(true);
    expect(retry(2, new ApiError(0, "network_error", ""))).toBe(false);
    expect(retry(0, new ApiError(0, "timeout", ""))).toBe(false);
    expect(retry(0, new ApiError(503, "provider_unavailable", ""))).toBe(false);
  });
});

describe("pages that are loaded when opened", () => {
  it("tries again after a failed download", async () => {
    const load = vi.fn().mockRejectedValueOnce(new TypeError("net")).mockResolvedValue("page");
    expect(await loadWithRetry(load, [1, 1])).toBe("page");
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("offers a reload when the page can't be downloaded", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 500 });
    const Page = lazyPage<"X">(() => Promise.reject(new TypeError("net")), "X");
    render(
      <PageErrorBoundary>
        <Suspense fallback="wait">
          <Page />
        </Suspense>
      </PageErrorBoundary>,
    );
    await waitFor(() => expect(screen.getByRole("button", { name: "Reload" })).toBeInTheDocument(), { timeout: 5000 });
  });
});

describe("voice data", () => {
  const sdp = "v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111 0\r\na=rtpmap:111 opus/48000/2\r\na=fmtp:111 minptime=10;useinbandfec=0\r\na=rtpmap:0 PCMU/8000\r\n";

  it("caps the Opus bitrate and turns on error correction, once", () => {
    const out = tuneOpus(sdp, 20_000);
    expect(out).toContain("a=fmtp:111 minptime=10;maxaveragebitrate=20000;useinbandfec=1\r\n");
    expect(tuneOpus(out, 20_000)).toBe(out);
    expect(out.replace(/a=fmtp.*\r\n/, "")).toBe(sdp.replace(/a=fmtp.*\r\n/, ""));
  });

  it("adds the settings when there are none, and leaves other codecs alone", () => {
    expect(tuneOpus("a=rtpmap:96 opus/48000/2\r\na=x\r\n", 32_000)).toBe("a=rtpmap:96 opus/48000/2\r\na=fmtp:96 maxaveragebitrate=32000;useinbandfec=1\r\na=x\r\n");
    expect(tuneOpus("a=rtpmap:0 PCMU/8000\r\n", 32_000)).toBe("a=rtpmap:0 PCMU/8000\r\n");
  });
});

describe("microphoneKind", () => {
  it.each([
    ["Headset Microphone (Realtek(R) Audio)", "headset"],
    ["Headset (WH-1000XM4 Hands-Free AG Audio)", "headset"],
    ["AirPods Pro", "headset"],
    ["Galaxy Buds2", "headset"],
    ["Microphone Array (Intel Smart Sound)", "laptop"],
    ["MacBook Pro Microphone (Built-in)", "laptop"],
    ["", undefined],
  ])("%s: %s", (label, kind) => {
    const { track, stream } = fakeStream();
    track.label = label;
    expect(microphoneKind(stream)).toBe(kind);
  });
});
