import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MistakeNotebookPage } from "./MistakeNotebookPage";
import { correction, practiceItem } from "@/test/coachingFixtures";
import { fakeStream } from "@/test/fakes";
import { mockBackend, renderWithProviders } from "@/test/render";

class FakeMediaRecorder {
  static instances: FakeMediaRecorder[] = [];
  static isTypeSupported = (t: string) => t.startsWith("audio/webm");
  state: "inactive" | "recording" = "inactive";
  mimeType = "audio/webm;codecs=opus";
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  stream: MediaStream;
  constructor(stream: MediaStream) {
    this.stream = stream;
    FakeMediaRecorder.instances.push(this);
  }
  start() {
    this.state = "recording";
  }
  stop() {
    this.state = "inactive";
    this.ondataavailable?.({ data: new Blob([new Uint8Array(4000)], { type: this.mimeType }) });
    this.onstop?.();
  }
}

const list = { items: [practiceItem], total: 1, counts: { to_practice: 1, learned: 0 }, categories: [{ key: "verb_form", label: "Verb form", count: 1 }] };

beforeEach(() => {
  FakeMediaRecorder.instances = [];
  vi.stubGlobal("MediaRecorder", FakeMediaRecorder);
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: { getUserMedia: vi.fn(async () => fakeStream().stream) },
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("MistakeNotebookPage", () => {
  it("lists sentences with their correction and counts", async () => {
    mockBackend({ "GET /api/practice/items": list });
    renderWithProviders(<MistakeNotebookPage />, { route: "/mistakes" });
    expect(await screen.findByText("I didn't went to the meeting")).toBeInTheDocument();
    const tab = screen.getByRole("tab", { name: /to practise/i });
    expect(tab).toHaveAttribute("aria-selected", "true");
    expect(tab).toHaveTextContent("1");
    expect(screen.getByText("Not practised yet")).toBeInTheDocument();
  });

  it("records an attempt, uploads the audio and shows the comparison and guidance", async () => {
    const { calls } = mockBackend({
      "GET /api/practice/items": list,
      "POST /api/practice/items/11/attempts": {
        id: 1,
        transcript: "I didn't went to the meeting",
        similarity: 0.83,
        is_correct: false,
        repeated_original_mistake: true,
        feedback: "After 'didn't', say 'go', not 'went'.",
        tokens: [
          { text: "I", status: "match" },
          { text: "didn't", status: "match" },
          { text: "go", status: "missing" },
          { text: "went", status: "extra" },
        ],
        item: { ...correction, attempts: 1 },
      },
    });
    const user = userEvent.setup();
    renderWithProviders(<MistakeNotebookPage />, { route: "/mistakes" });
    await user.click(await screen.findByRole("button", { name: /professional/i }));
    await user.click(screen.getByRole("button", { name: /record yourself/i }));
    expect(await screen.findByRole("button", { name: /stop/i })).toBeInTheDocument();
    await act(async () => FakeMediaRecorder.instances[0].stop());

    const result = await screen.findByTestId("attempt-result");
    expect(result).toHaveTextContent("Same mistake as before");
    expect(result).toHaveTextContent("After 'didn't', say 'go', not 'went'.");
    expect(result).toHaveTextContent("1 word to fix");
    const upload = calls.find((c) => c.key === "POST /api/practice/items/11/attempts")!;
    expect(upload.url).toContain("variant=professional");
    expect(upload.body).toBeInstanceOf(Blob);
    const init = (fetch as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls.find(([u]) => String(u).includes("/attempts"))![1];
    expect((init.headers as Record<string, string>)["Content-Type"]).toBe("audio/webm");
  });

  it("marks a sentence as learned", async () => {
    const { calls } = mockBackend({
      "GET /api/practice/items": list,
      "PUT /api/practice/items/11/status": { ...correction, status: "learned" },
    });
    renderWithProviders(<MistakeNotebookPage />, { route: "/mistakes" });
    await userEvent.click(await screen.findByRole("button", { name: /mark as learned/i }));
    await waitFor(() => expect(calls.find((c) => c.key === "PUT /api/practice/items/11/status")?.body).toEqual({ status: "learned" }));
  });

  it("explains when the microphone is blocked", async () => {
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia: vi.fn(async () => Promise.reject(new DOMException("no", "NotAllowedError"))) },
    });
    mockBackend({ "GET /api/practice/items": list });
    renderWithProviders(<MistakeNotebookPage />, { route: "/mistakes" });
    await userEvent.click(await screen.findByRole("button", { name: /record yourself/i }));
    expect(await screen.findByText(/microphone access is blocked/i)).toBeInTheDocument();
  });

  it("searches and filters by mistake type through the API", async () => {
    const { calls } = mockBackend({ "GET /api/practice/items": list });
    const user = userEvent.setup();
    renderWithProviders(<MistakeNotebookPage />, { route: "/mistakes" });
    await user.click(await screen.findByRole("button", { name: /verb form/i }));
    await waitFor(() => expect(calls.some((c) => c.url.includes("category=verb_form"))).toBe(true));
    await user.type(screen.getByRole("searchbox", { name: /search sentences/i }), "meeting");
    await waitFor(() => expect(calls.some((c) => c.url.includes("q=meeting") && c.url.includes("category=verb_form"))).toBe(true), { timeout: 2000 });
    await user.click(screen.getByRole("tab", { name: /all/i }));
    await waitFor(() => expect(calls.some((c) => c.url.includes("status=all"))).toBe(true));
  });

  it("offers more results when there are more than one page", async () => {
    const { calls } = mockBackend({ "GET /api/practice/items": { ...list, total: 45 } });
    renderWithProviders(<MistakeNotebookPage />, { route: "/mistakes" });
    await userEvent.click(await screen.findByRole("button", { name: /show more/i }));
    await waitFor(() => expect(calls.some((c) => c.url.includes("limit=40"))).toBe(true));
  });

  it("shows an empty state", async () => {
    mockBackend({ "GET /api/practice/items": { items: [], total: 0, counts: { to_practice: 0, learned: 0 }, categories: [] } });
    renderWithProviders(<MistakeNotebookPage />, { route: "/mistakes" });
    expect(await screen.findByText("No sentences to practise")).toBeInTheDocument();
  });
});
