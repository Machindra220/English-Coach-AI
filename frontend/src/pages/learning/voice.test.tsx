import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Link, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VoiceConsentCard } from "@/components/settings/VoiceConsentCard";
import { fakeStream } from "@/test/fakes";
import { mockBackend, renderWithProviders, settingsFixture } from "@/test/render";
import type { LearningCollection, LearningTopic, MainLesson } from "@/types/learning";
import type { LearningVoiceSession, Teachback, VoiceMode } from "@/types/voice";
import { ExplainPage } from "./ExplainPage";
import { ListenPage } from "./ListenPage";
import { VoiceLearningPage } from "./VoiceLearningPage";

const NOW = "2026-12-29T10:00:00Z";
const LONG = "A pod is the smallest unit in Kubernetes and it holds one or more containers. ".repeat(4).trim();

const topic: LearningTopic = {
  id: 1, title: "Pods", module: null, objective: "Explain pods.", completion: null, difficulty: "beginner", minutes: 20, prerequisites: [], picked: false, status: "in_progress",
  part: 1, parts: 1, step: 0, is_code: false, section_ids: [11], last_studied_at: null, completed_at: null, source_updated: false, points: [], felt: null, review_due_at: null,
};
const collection: LearningCollection = {
  id: 7, title: "Kubernetes", description: null, search_mode: "hybrid", consent: { provider: "openai", provider_name: "OpenAI", given: true, given_at: NOW },
  sources: [], section_count: 2, question_count: 0, current_section_id: null, current_section_title: null, last_active_at: null, created_at: NOW,
  topic_count: 1, completed_topic_count: 0, current_topic_id: 1, current_topic_title: "Pods",
};
const usage = { model: "gpt-6.1-terra", input_tokens: 1900, output_tokens: 700, estimated_cost_usd: 0.0054 };
const session = (mode: VoiceMode, over: Partial<LearningVoiceSession> = {}): LearningVoiceSession => ({
  id: 3, collection_id: 7, topic_id: 1, topic_title: "Pods", mode, status: "open", part: 1, position: 0, transcript: "", audio_seconds: 0, created_at: NOW, updated_at: NOW, ...over,
});
const teachback = (over: Partial<Teachback> = {}): Teachback => ({
  id: 21, collection_id: 7, topic_id: 1, topic_title: "Pods", number: 1, created_at: NOW, transcript: LONG, audio_seconds: 40, overall: 62,
  scores: { completeness: 50, accuracy: 80, concepts: 60, practical: 40, clarity: 70 },
  points: [
    { text: "A pod holds containers.", result: "explained", note: "", label: "book.pdf, page 12", section_id: 11 },
    { text: "Containers share the network.", result: "missing", note: "Think of how they reach each other.", label: "book.pdf, page 13", section_id: 12 },
  ],
  misconceptions: [{ said: "a pod is a server", why: "Many pods run on one server.", correct: "A pod runs on a node." }], beyond: ["Sidecars are common."], followups: ["When do two containers belong together?"],
  next_step: "Read about networking.", language: { structure: "Clear beginning.", corrections: [{ said: "it hold", better: "it holds", why: "Third person." }], filler_count: 3, repeated_words: 1, words_per_minute: 110 },
  change: null, after_answer: false, answer_shown: false, journal_entry_id: null, usage, ...over,
});
const lesson: MainLesson = {
  variant: "lesson", part: 1, outdated: null, created_at: NOW, usage, citations: [],
  content: {
    introduction: "Pods run containers [S1].", simple: "Like a lunch box.", how_it_works: "", example: "", diagram: null, hands_on: "", mistakes: [],
    questions: [{ question: "What is in a pod?", options: ["Laws", "Containers"], answer: 1, why: "It says so." }], takeaways: ["Pods run containers."],
  },
};
const status = { provider: "openai", provider_name: "OpenAI", consent: true, natural_voice: true };
const base = {
  "GET /api/settings": settingsFixture,
  "GET /api/learning/collections": { items: [collection] },
  "GET /api/learning/collections/7": collection,
  "GET /api/learning/collections/7/plan": { collection_id: 7, origin: "ai", level: "beginner", goal: null, topics: [topic], completed: 0, current_topic_id: 1, uncovered: [] },
  "POST /api/learning/collections/7/session": { id: 5, collection_id: 7, current_section_id: null, last_active_at: NOW, messages: [] },
  "GET /api/learning/voice/status": status,
  "GET /api/learning/voice": { unfinished: [], explanations: [] },
  "GET /api/learning/topics/1/teachbacks": { items: [] },
  "GET /api/learning/topics/1/lessons": { part: 1, parts: 1, lessons: [lesson] },
};
const explain = { ...base, "POST /api/learning/voice/sessions": session("explain"), "PUT /api/learning/voice/sessions/3": session("explain") };
const listen = { ...base, "POST /api/learning/voice/sessions": session("learn"), "PUT /api/learning/voice/sessions/3": session("learn") };

const open = (route: string) =>
  renderWithProviders(
    <Routes>
      <Route path="learning/voice" element={<VoiceLearningPage />} />
      <Route path="learning/voice/:id/:topicId/explain" element={<ExplainPage />} />
      <Route path="learning/voice/:id/:topicId/listen" element={<ListenPage />} />
      <Route path="learning/:id" element={<p>The topic</p>} />
    </Routes>,
    { route },
  );
const EXPLAIN = "/learning/voice/7/1/explain";
const LISTEN = "/learning/voice/7/1/listen";

class FakeRecorder {
  static isTypeSupported = () => true;
  state = "inactive";
  mimeType = "audio/webm";
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  start() {
    this.state = "recording";
  }
  stop() {
    this.state = "inactive";
    this.ondataavailable?.({ data: new Blob([new Uint8Array(4000)], { type: this.mimeType }) });
    this.onstop?.();
  }
}
interface Utterance {
  text: string;
  onstart?: () => void;
  onend?: () => void;
}
let queue: Utterance[] = [];
let said: string[] = [];
/** The browser finishes the current sentence. */
const spoken = async () => {
  await waitFor(() => expect(queue.length).toBeGreaterThan(0));
  act(() => queue.shift()!.onend?.());
};
const setVisible = (value: "visible" | "hidden") => {
  Object.defineProperty(document, "visibilityState", { configurable: true, value });
  act(() => void document.dispatchEvent(new Event("visibilitychange")));
};

beforeEach(() => {
  queue = [];
  said = [];
  localStorage.clear();
  vi.stubGlobal("MediaRecorder", FakeRecorder);
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: vi.fn(async () => fakeStream().stream) } });
  vi.stubGlobal("SpeechSynthesisUtterance", class { text: string; constructor(text: string) { this.text = text; } });
  vi.stubGlobal("speechSynthesis", {
    getVoices: () => [{ name: "Local", voiceURI: "local", lang: "en-US", localService: true }], addEventListener: vi.fn(), removeEventListener: vi.fn(),
    speak: (u: Utterance) => {
      said.push(u.text);
      queue.push(u);
      u.onstart?.();
    },
    cancel: () => void (queue = []),
  });
});
afterEach(() => {
  setVisible("visible");
  vi.unstubAllGlobals();
});

describe("Explain it back", () => {
  it("records, lets the learner correct the text and checks it once", async () => {
    const { calls } = mockBackend({
      ...explain,
      "POST /api/learning/voice/sessions/3/clips": { text: LONG, transcript: LONG, audio_seconds: 40 },
      "POST /api/learning/voice/sessions/3/check": teachback(),
    });
    open(EXPLAIN);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Start recording" }));
    expect(await screen.findByText("Microphone on")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Recording");
    await user.click(screen.getByRole("button", { name: "Stop recording" }));
    const box = await screen.findByDisplayValue(LONG);
    expect(calls.some((c) => c.key.endsWith("/check"))).toBe(false);
    await user.type(box, " Extra.");
    await user.click(screen.getByRole("button", { name: "Check my explanation" }));
    expect(await screen.findByText("62%")).toBeInTheDocument();
    const check = calls.filter((c) => c.key.endsWith("/check"));
    expect(check.map((c) => c.body)).toEqual([{ transcript: `${LONG} Extra.` }]);
  });

  it("asks before the first recording, but lets the learner type", async () => {
    const { calls } = mockBackend({ ...explain, "GET /api/learning/voice/status": { ...status, consent: false }, "PUT /api/learning/voice/consent": status });
    open(EXPLAIN);
    const start = await screen.findByRole("button", { name: "Start recording" });
    expect(start).toBeDisabled();
    expect(screen.getByLabelText("Your explanation")).toBeEnabled();
    await userEvent.click(screen.getByRole("button", { name: "I agree, turn on recording" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Start recording" })).toBeEnabled());
    expect(calls.find((c) => c.key === "PUT /api/learning/voice/consent")?.body).toEqual({ allow: true });
  });

  it("keeps a recording that couldn't be sent and sends the same one again", async () => {
    let n = 0;
    const { calls } = mockBackend({
      ...explain,
      "POST /api/learning/voice/sessions/3/clips": () =>
        n++ === 0 ? { status: 502, body: { error: { code: "provider_error", message: "OpenAI is busy." } } } : { body: { text: "A pod.", transcript: "A pod.", audio_seconds: 2 } },
    });
    open(EXPLAIN);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Start recording" }));
    await user.click(await screen.findByRole("button", { name: "Stop recording" }));
    expect(await screen.findByText(/OpenAI is busy/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Start recording" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Send it again" }));
    expect(await screen.findByDisplayValue("A pod.")).toBeInTheDocument();
    const ids = calls.filter((c) => c.key.endsWith("/clips")).map((c) => new URL(c.url, "http://x").searchParams.get("clip_id"));
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBe(ids[1]);
  });

  it("keeps a recording when the learner leaves the page while speaking, without sending it", async () => {
    const { calls } = mockBackend({ ...explain, "POST /api/learning/voice/sessions/3/clips": { text: "A pod.", transcript: "A pod.", audio_seconds: 2 } });
    renderWithProviders(
      <>
        <Link to="/away">Away</Link>
        <Link to={EXPLAIN}>Back</Link>
        <Routes>
          <Route path="learning/voice/:id/:topicId/explain" element={<ExplainPage />} />
          <Route path="away" element={null} />
        </Routes>
      </>,
      { route: EXPLAIN },
    );
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Start recording" }));
    await screen.findByRole("button", { name: "Stop recording" });
    await user.click(screen.getByRole("link", { name: "Away" }));
    await user.click(screen.getByRole("link", { name: "Back" }));
    expect(await screen.findByText("A recording is waiting")).toBeInTheDocument();
    expect(calls.some((c) => c.key.endsWith("/clips"))).toBe(false);
    await user.click(screen.getByRole("button", { name: "Write it down" }));
    expect(await screen.findByDisplayValue("A pod.")).toBeInTheDocument();
    expect(screen.queryByText("A recording is waiting")).not.toBeInTheDocument();
  });

  it("stops recording when the page is hidden, and explains a blocked microphone", async () => {
    mockBackend({ ...explain, "POST /api/learning/voice/sessions/3/clips": { text: "A pod.", transcript: "A pod.", audio_seconds: 2 } });
    open(EXPLAIN);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Start recording" }));
    await screen.findByRole("button", { name: "Stop recording" });
    setVisible("hidden");
    expect(await screen.findByDisplayValue("A pod.")).toBeInTheDocument();
    Object.assign(navigator.mediaDevices, { getUserMedia: vi.fn(async () => Promise.reject(new DOMException("no", "NotAllowedError"))) });
    await user.click(screen.getByRole("button", { name: "Record more" }));
    expect(await screen.findByText(/Microphone access is blocked/)).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("There is a problem");
  });

  it("asks for more instead of a score when the text is too short", async () => {
    mockBackend({
      ...explain, "POST /api/learning/voice/sessions": session("explain", { transcript: "It is a pod." }),
      "POST /api/learning/voice/sessions/3/check": () => ({ status: 422, body: { error: { code: "tell_me_more", message: "Say a little more." } } }),
    });
    open(EXPLAIN);
    expect(await screen.findByText(/4 words. At least 40/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Check my explanation" }));
    expect(await screen.findByText("Tell me more")).toBeInTheDocument();
    expect(screen.queryByText("What you understand")).toBeNull();
  });

  it("says how much to shorten when the text is too long", async () => {
    mockBackend({ ...explain, "POST /api/learning/voice/sessions": session("explain", { transcript: "word ".repeat(1700).trim() }) });
    open(EXPLAIN);
    expect(await screen.findByText(/499 characters too long/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Check my explanation" })).toBeDisabled();
  });

  it("shows hints before the missing ideas, and English apart from the result", async () => {
    const { calls } = mockBackend({
      ...explain, "POST /api/learning/voice/sessions": (init) => ({ body: session("explain", String(init?.body).includes("true") ? { id: 4 } : { transcript: LONG }) }),
      "POST /api/learning/voice/sessions/3/check": teachback(),
      "POST /api/learning/teachbacks/21/answer": { explanation: "A pod holds containers that share a network.", example: "", points: [] },
      "PUT /api/learning/topics/1": { ...topic, status: "completed" },
    });
    open(EXPLAIN);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Check my explanation" }));
    expect(await screen.findByText("A pod holds containers.")).toBeInTheDocument();
    expect(screen.queryByText("Containers share the network.")).toBeNull();
    expect(screen.getByText(/Hint: Think of how/)).toBeInTheDocument();
    expect(screen.getByText("General knowledge of the AI, not from your material.")).toBeInTheDocument();
    expect(within(screen.getByRole("group", { name: "Your English" })).getByText(/3 filler words/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Read again: book.pdf, page 13" })).toHaveAttribute("href", "/learning/7?section=12");
    await user.click(screen.getByRole("button", { name: "Show a complete explanation" }));
    expect(await screen.findByText("A pod holds containers that share a network.")).toBeInTheDocument();
    expect(screen.getByText("Containers share the network.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "I understand this topic" }));
    await waitFor(() => expect(calls.find((c) => c.key === "PUT /api/learning/topics/1")?.body).toEqual({ status: "completed" }));
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByLabelText("Your explanation")).toHaveValue("");
    expect(calls.filter((c) => c.key === "POST /api/learning/voice/sessions").at(-1)?.body).toEqual({ topic_id: 1, mode: "explain", fresh: true });
  });

  it("keeps an unclear result open without a score", async () => {
    mockBackend({
      ...explain, "POST /api/learning/voice/sessions": session("explain", { transcript: LONG }),
      "POST /api/learning/voice/sessions/3/check": teachback({ number: null, overall: null, scores: null, next_step: "Say how pods talk to each other." }),
    });
    open(EXPLAIN);
    await userEvent.click(await screen.findByRole("button", { name: "Check my explanation" }));
    expect(await screen.findByText(/Say how pods talk to each other/)).toBeInTheDocument();
    expect(screen.getByLabelText("Your explanation")).toHaveValue(LONG);
    expect(screen.queryByRole("button", { name: "Save to Learning Journal" })).toBeNull();
  });
});

describe("Learn by voice", () => {
  it("reads section after section, waits for the answer and finishes, without AI", async () => {
    const { calls } = mockBackend({ ...listen, "POST /api/learning/voice/sessions/3/clips": { text: "I think it's B", transcript: "", audio_seconds: 2 } });
    open(LISTEN);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Start" }));
    await spoken();
    await spoken();
    expect(said).toEqual(["What it is and why it matters.", "Pods run containers.", "In simple words."]);
    await user.click(await screen.findByRole("button", { name: "Pause" }));
    expect(screen.getByRole("status")).toHaveTextContent("Paused");
    await user.click(screen.getByRole("button", { name: "Resume" }));
    await waitFor(() => expect(said).toHaveLength(4)); // a sentence that was cut off is read again
    await user.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(said.at(-1)).toBe("A question for you."));
    for (let i = 0; i < 5; i++) await spoken();
    expect(await screen.findByRole("status")).toHaveTextContent("Waiting for your answer");
    await user.click(screen.getByRole("button", { name: /Laws/ }));
    expect(screen.getByText("Not quite. Try another answer.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Say your answer" }));
    await user.click(await screen.findByRole("button", { name: "Stop recording" }));
    await waitFor(() => expect(said.at(-1)).toBe("Correct."));
    for (let i = 0; i < 4; i++) await spoken();
    expect(await screen.findByText("You listened to the whole lesson")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Now let me explain it" })).toHaveAttribute("href", EXPLAIN);
    const saved = calls.filter((c) => c.key === "PUT /api/learning/voice/sessions/3").map((c) => c.body);
    expect(saved).toEqual([{ part: 1, position: 0 }, { part: 1, position: 1 }, { part: 1, position: 2 }, { part: 1, position: 3 }, { status: "completed" }]);
    expect(calls.some((c) => /speech|\/ask|POST .*lessons/.test(c.key))).toBe(false);
  });

  it("goes on where the learner stopped, pauses when hidden and saves on Stop", async () => {
    const { calls } = mockBackend({ ...listen, "POST /api/learning/voice/sessions": session("learn", { position: 1 }) });
    open(LISTEN);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Go on: In simple words" }));
    await waitFor(() => expect(said).toEqual(["In simple words."]));
    setVisible("hidden");
    expect(screen.getByRole("button", { name: "Resume" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Stop" }));
    await waitFor(() => expect(calls.at(-1)?.body).toEqual({ part: 1, position: 1, status: "ended" }));
  });

  it("explains more simply and answers a question, then returns to the lesson", async () => {
    const { calls } = mockBackend({
      ...listen,
      "POST /api/learning/topics/1/lessons": { variant: "simple", part: 1, outdated: null, created_at: NOW, usage, citations: [], content: { text: "A box.", diagram: null } },
      "POST /api/learning/sessions/5/ask": {
        question: { id: 1, role: "user", content: "Why?", citations: [], coverage: null, general_knowledge: null, passages_sent: null, usage: null, created_at: NOW },
        answer: { id: 2, role: "assistant", content: "Because.", citations: [], coverage: "partial", general_knowledge: "In general, yes.", passages_sent: 2, usage: null, created_at: NOW },
      },
    });
    open(LISTEN);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Start" }));
    await user.click(screen.getByRole("button", { name: "Explain more simply" }));
    expect(await screen.findByRole("group", { name: "In simpler words" })).toHaveTextContent("A box.");
    expect(calls.find((c) => c.key === "POST /api/learning/topics/1/lessons")?.body).toEqual({ part: 1, variant: "simple" });
    await user.click(screen.getByRole("button", { name: "Ask a question" }));
    await user.type(screen.getByLabelText("Your question"), "Why?");
    await user.click(screen.getByRole("button", { name: "Ask" }));
    expect(await screen.findByText("Not from your material (general knowledge)")).toBeInTheDocument();
    expect(calls.find((c) => c.key.endsWith("/ask"))?.body).toMatchObject({ question: "Why?", topic_id: 1, deep: false });
    await user.click(screen.getByRole("button", { name: "Back to the lesson" }));
    await waitFor(() => expect(said.at(-1)).toBe("What it is and why it matters."));
  });

  it("doesn't start the natural voice behind the learner's back", async () => {
    let answer: (r: { body: unknown }) => void = () => {};
    const { fetchMock } = mockBackend(listen);
    const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
    URL.createObjectURL = vi.fn(() => "blob:x");
    URL.revokeObjectURL = vi.fn();
    const normal = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation((url, init) =>
      String(url).endsWith("/speech") ? new Promise<Response>((r) => (answer = () => r(new Response("RIFF", { headers: { "Content-Type": "audio/wav" } })))) : normal(url, init),
    );
    open(LISTEN);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("checkbox", { name: /natural voice/ }));
    await user.click(screen.getByRole("button", { name: "Start" }));
    await waitFor(() => expect(fetchMock.mock.calls.some(([u]) => String(u).endsWith("/speech"))).toBe(true));
    setVisible("hidden");
    await act(async () => answer({ body: null }));
    expect(play).not.toHaveBeenCalled();
    setVisible("visible");
    await user.click(screen.getByRole("button", { name: "Resume" }));
    await waitFor(() => expect(play).toHaveBeenCalledTimes(1));
    expect(said).toEqual([]);
    vi.restoreAllMocks();
  });

  it("falls back to the browser's voice when the natural one fails", async () => {
    mockBackend({ ...listen, "POST /api/learning/voice/speech": () => ({ status: 409, body: { error: { code: "voice_changed_text", message: "The natural voice changed the text." } } }) });
    open(LISTEN);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("checkbox", { name: /natural voice/ }));
    await user.click(screen.getByRole("button", { name: "Start" }));
    expect(await screen.findByText(/changed the text. Your browser's voice reads instead/)).toBeInTheDocument();
    expect(said).toEqual(["What it is and why it matters."]);
  });
});

describe("Voice Learning", () => {
  it("offers both ways, unfinished sessions and the last results", async () => {
    mockBackend({
      ...base,
      "GET /api/learning/voice": { unfinished: [session("explain", { transcript: "A pod" })], explanations: [{ id: 21, collection_id: 7, topic_id: 1, topic_title: "Pods", number: 2, overall: 74, created_at: NOW }] },
    });
    open("/learning/voice");
    expect(await screen.findByRole("link", { name: "Go on" })).toHaveAttribute("href", EXPLAIN);
    expect(screen.getByText("74%")).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: /Let me explain/ })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: /Teach me/ })).toBeInTheDocument();
  });

  it("lets the learner take back the permission in Settings", async () => {
    const { calls } = mockBackend({ ...base, "PUT /api/learning/voice/consent": { ...status, consent: false } });
    renderWithProviders(<VoiceConsentCard />);
    await userEvent.click(await screen.findByRole("button", { name: "Don't allow recordings any more" }));
    expect(await screen.findByText(/Recordings are switched off/)).toBeInTheDocument();
    expect(calls.at(-1)?.body).toEqual({ allow: false });
  });
});
