import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockBackend, renderWithProviders, settingsFixture } from "@/test/render";
import { face, pose } from "@/test/visionFixtures";
import { VisionAssetsMissingError } from "@/services/vision/visionEngine";
import { FakeTransport, fakeApi, fakeAudio, fakeStream, memoryStorage } from "@/test/fakes";
import { providerStatus } from "@/test/render";
import { PresentationCoachPage } from "./PresentationCoachPage";

function fakeCamera() {
  const track = { kind: "video", stopped: false, onended: null as null | (() => void), stop: vi.fn() };
  track.stop.mockImplementation(() => {
    track.stopped = true;
  });
  const stream = { getTracks: () => [track], getVideoTracks: () => [track] } as unknown as MediaStream;
  return { track, stream };
}

function stubCamera(impl: () => Promise<MediaStream>) {
  Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia: vi.fn(impl) }, configurable: true });
}

/** Stand-in for the MediaPipe engine in UI tests: returns a fixed upright pose. */
function fakeEngine() {
  const engine = {
    delegate: "GPU" as const,
    handsRunning: true,
    handsPaused: false,
    close: vi.fn(),
    latest: () => ({ pose: null, face: null, hands: null }),
    process: vi.fn((_v: HTMLVideoElement, now: number) => ({ t: now, width: 1280, height: 720, face: face(), pose: pose(), hands: [], brightness: 120 })),
  };
  return { engine, create: vi.fn(async () => engine) };
}

const routes = (extra: Record<string, unknown> = {}) =>
  mockBackend({
    "GET /api/settings": settingsFixture,
    "PUT /api/settings": (init) => ({ body: { ...settingsFixture, ...JSON.parse(String(init?.body)) } }),
    "GET /api/presentation/sessions": { items: [], total: 0 },
    "POST /api/presentation/sessions": (init) => ({ status: 201, body: { id: 1, created_at: "2026-12-10T08:00:00Z", ...JSON.parse(String(init?.body)) } }),
    ...extra,
  });

beforeEach(() => {
  Object.defineProperty(HTMLMediaElement.prototype, "play", { value: vi.fn(() => Promise.resolve()), configurable: true });
});
afterEach(() => {
  Object.defineProperty(navigator, "mediaDevices", { value: undefined, configurable: true });
  vi.useRealTimers();
});

describe("PresentationCoachPage", () => {
  it("shows the setup, privacy note and saves the coach choice", async () => {
    const { calls } = routes();
    renderWithProviders(<PresentationCoachPage />);
    expect(await screen.findByRole("button", { name: /start camera/i })).toBeInTheDocument();
    expect(screen.getByText(/No video or images are recorded/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: "Male" }));
    await waitFor(() => expect(calls.some((c) => c.key === "PUT /api/settings")).toBe(true));
    expect(calls.find((c) => c.key === "PUT /api/settings")?.body).toEqual({ presentation_coach: "male" });
    expect(screen.getByRole("img", { name: /Male coach/ })).toBeInTheDocument();
  });

  it("has an illustrated body language guide", async () => {
    routes();
    renderWithProviders(<PresentationCoachPage />);
    await userEvent.click(await screen.findByRole("tab", { name: "Body language guide" }));
    expect(screen.getByRole("img", { name: "Recommended: Upright and relaxed" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Avoid: Looking down" })).toBeInTheDocument();
  });

  it("explains a blocked camera and closes the models", async () => {
    routes();
    stubCamera(async () => {
      throw Object.assign(new Error("denied"), { name: "NotAllowedError" });
    });
    const { engine, create } = fakeEngine();
    renderWithProviders(<PresentationCoachPage analysisOptions={{ createEngine: create }} />);
    await userEvent.click(await screen.findByRole("button", { name: /start camera/i }));
    expect(await screen.findByText("Camera permission was blocked")).toBeInTheDocument();
    await waitFor(() => expect(engine.close).toHaveBeenCalled());
  });

  it("tells you how to install missing model files and releases the camera", async () => {
    routes();
    const cam = fakeCamera();
    stubCamera(async () => cam.stream);
    const create = vi.fn(async () => {
      throw new VisionAssetsMissingError(["models/pose_landmarker_lite.task"]);
    });
    renderWithProviders(<PresentationCoachPage analysisOptions={{ createEngine: create }} />);
    await userEvent.click(await screen.findByRole("button", { name: /start camera/i }));
    expect(await screen.findByText("npm run vision:setup")).toBeInTheDocument();
    expect(cam.track.stopped).toBe(true);
  });

  it("runs a session, then saves a numbers-only summary and stops the camera", { timeout: 20_000 }, async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "setInterval", "clearTimeout", "clearInterval", "requestAnimationFrame", "cancelAnimationFrame", "performance", "Date"] });
    const { calls } = routes();
    const cam = fakeCamera();
    stubCamera(async () => cam.stream);
    const { engine, create } = fakeEngine();
    renderWithProviders(<PresentationCoachPage analysisOptions={{ createEngine: create }} />);
    const tick = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
    await tick(50);
    fireEvent.click(screen.getByRole("button", { name: /start camera/i }));
    await tick(200);
    expect(screen.getByText("Getting your neutral position")).toBeInTheDocument();
    expect(screen.getByText("Camera on")).toBeInTheDocument();
    await tick(5500);
    expect(screen.queryByText("Getting your neutral position")).not.toBeInTheDocument();
    await tick(30_000);
    expect(screen.getByLabelText("Elapsed time")).toHaveTextContent("0:30 / 5:00");
    fireEvent.click(screen.getByRole("button", { name: /end practice/i }));
    await tick(100);

    expect(screen.getByText("Practice report")).toBeInTheDocument();
    expect(cam.track.stopped).toBe(true);
    expect(engine.close).toHaveBeenCalled();
    expect(calls.some((c) => c.key === "POST /api/presentation/sessions")).toBe(true);
    const body = calls.find((c) => c.key === "POST /api/presentation/sessions")!.body as Record<string, unknown> & { metrics: { head: { facing_camera_pct: number } } };
    expect(body.end_reason).toBe("user_ended");
    expect(body.mode).toBe("camera_only");
    expect(body.practice_session_id).toBeUndefined();
    expect(body.scenario).toBe("self_introduction");
    expect(body.coach).toBe("female");
    expect(body.analysed_sec as number).toBeGreaterThan(25);
    expect(body.metrics.head.facing_camera_pct).toBe(100);
    expect(JSON.stringify(body)).not.toMatch(/data:image|landmark|base64/);
    await tick(100);
    expect(screen.getByText("Saved to Past sessions.")).toBeInTheDocument();
  });

  it("offers only camera-only practice without an API key", async () => {
    routes({ "GET /api/providers": providerStatus("not_configured") });
    renderWithProviders(<PresentationCoachPage />);
    await userEvent.click(await screen.findByRole("button", { name: /Interview practice/ }));
    expect(await screen.findByText(/Add your OpenAI API key/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /start camera and coach/i })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: /Free practice \(camera only\)/ }));
    expect(screen.getByRole("button", { name: /^start camera$/i })).toBeInTheDocument();
  });

  it("runs camera and voice together, takes questions, ends both and links the summary", { timeout: 20_000 }, async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "setInterval", "clearTimeout", "clearInterval", "requestAnimationFrame", "cancelAnimationFrame", "performance", "Date"] });
    const { calls } = routes({
      "GET /api/providers": providerStatus("valid"),
      "GET /api/presentation/sessions/1": {
        id: 1, created_at: "2026-12-10T08:00:00Z", mode: "presentation", practice_session_id: 7, plan_status: "pending", plan: null, report_status: "pending",
      },
    });
    const cam = fakeCamera();
    stubCamera(async () => cam.stream);
    const { create } = fakeEngine();
    const api = fakeApi();
    const transport = new FakeTransport();
    const mic = fakeStream();
    renderWithProviders(
      <PresentationCoachPage
        analysisOptions={{ createEngine: create }}
        voiceOptions={{ api, createTransport: () => transport, getUserMedia: vi.fn(async () => mic.stream), storage: memoryStorage(), createAudioElement: fakeAudio }}
      />,
    );
    const tick = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
    await tick(50);
    fireEvent.click(screen.getByRole("button", { name: /Presentation practice/ }));
    fireEvent.change(screen.getByLabelText("What will you present?"), { target: { value: "technical_project" } });
    fireEvent.click(screen.getByRole("button", { name: /start camera and coach/i }));
    await tick(200);
    // The coach waits for calibration.
    expect(api.startSession).not.toHaveBeenCalled();
    await tick(5500);
    expect(api.startSession).toHaveBeenCalledWith(
      expect.objectContaining({ topic_key: "pc_presentation", presentation: expect.objectContaining({ mode: "presentation", presentation_topic: "technical_project" }) }),
    );
    expect(screen.getByText("Mic on")).toBeInTheDocument();

    act(() => {
      transport.emit({ type: "transcript_final", itemId: "a1", role: "assistant", text: "Please begin whenever you're ready.", complete: true });
    });
    expect(screen.getByLabelText("Coach's last question")).toHaveTextContent("Please begin whenever you're ready.");
    fireEvent.click(screen.getByRole("button", { name: /take questions/i }));
    expect(transport.requestResponse).toHaveBeenCalledWith(expect.stringMatching(/finished presenting/));

    await tick(20_000);
    fireEvent.click(screen.getByRole("button", { name: /end practice/i }));
    await tick(200);
    expect(cam.track.stopped).toBe(true);
    expect(mic.track.stop).toHaveBeenCalled();
    expect(api.endSession).toHaveBeenCalledWith(7, "user_ended", undefined);
    const body = calls.find((c) => c.key === "POST /api/presentation/sessions")!.body as Record<string, unknown>;
    expect(body).toMatchObject({ mode: "presentation", practice_session_id: 7, scenario: "technical_explanation", planned_duration_sec: 8 * 60 });
    await tick(200);
    expect(screen.getByText(/Writing your improvement plan/)).toBeInTheDocument();
  });

  it("stops the camera and explains when the microphone is blocked", { timeout: 20_000 }, async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "setInterval", "clearTimeout", "clearInterval", "requestAnimationFrame", "cancelAnimationFrame", "performance", "Date"] });
    routes({ "GET /api/providers": providerStatus("valid") });
    const cam = fakeCamera();
    stubCamera(async () => cam.stream);
    const { create } = fakeEngine();
    const api = fakeApi();
    renderWithProviders(
      <PresentationCoachPage
        analysisOptions={{ createEngine: create }}
        voiceOptions={{
          api,
          createTransport: () => new FakeTransport(),
          getUserMedia: vi.fn(async () => {
            throw Object.assign(new Error("denied"), { name: "NotAllowedError" });
          }),
          storage: memoryStorage(),
          createAudioElement: fakeAudio,
        }}
      />,
    );
    const tick = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
    await tick(50);
    fireEvent.click(screen.getByRole("button", { name: /start camera and coach/i }));
    await tick(200);
    await tick(5800);
    await tick(100);
    expect(screen.getByText("Couldn't start the voice coach")).toBeInTheDocument();
    expect(screen.getByText(/Microphone access was blocked/)).toBeInTheDocument();
    expect(cam.track.stopped).toBe(true);
    expect(api.startSession).not.toHaveBeenCalled();
  });
});
