import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ReadingVoiceCard } from "@/components/settings/ReadingVoiceCard";
import { VOICE_KEY, pickVoice } from "@/lib/deviceVoice";
import { mockBackend, renderWithProviders, settingsFixture } from "@/test/render";
import { ListenButton } from "./ListenButton";

const voice = (name: string, lang: string, localService = true) => ({ name, lang, localService, voiceURI: name, default: false }) as SpeechSynthesisVoice;
const ZIRA = voice("Zira", "en-US");
const ONLINE = voice("Online US", "en-US", false);

class Utterance {
  voice: SpeechSynthesisVoice | null = null;
  onstart: (() => void) | null = null;
  onend: (() => void) | null = null;
  onerror: (() => void) | null = null;
  text: string;
  constructor(text: string) {
    this.text = text;
  }
}

let spoken: Utterance[];
const setVoices = (voices: SpeechSynthesisVoice[]) =>
  vi.stubGlobal("speechSynthesis", { getVoices: () => voices, speak: (u: Utterance) => spoken.push(u), cancel: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn() });

beforeEach(() => {
  spoken = [];
  localStorage.clear();
  vi.stubGlobal("SpeechSynthesisUtterance", Utterance);
  setVoices([ONLINE, voice("Hedda", "de-DE"), voice("George", "en-GB"), ZIRA]);
});
afterEach(() => vi.unstubAllGlobals());

const listen = (provider = "openai") => {
  const { calls } = mockBackend({ "GET /api/settings": { ...settingsFixture, preferred_provider: provider } });
  renderWithProviders(<ListenButton text="I have two years of experience." src="/api/x/speech" />);
  return calls;
};

describe("Listen", () => {
  it("reads the sentence with a voice of this computer and can be stopped", async () => {
    listen();
    await userEvent.click(screen.getByRole("button", { name: "Listen" }));
    await waitFor(() => expect(spoken).toHaveLength(1));
    expect(spoken[0]).toMatchObject({ text: "I have two years of experience.", voice: ZIRA });
    act(() => spoken[0].onstart!());
    await userEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(speechSynthesis.cancel).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Listen" })).toBeInTheDocument();
  });

  it("says so when there is no voice that keeps the text here", async () => {
    setVoices([ONLINE]);
    listen();
    await userEvent.click(screen.getByRole("button", { name: "Listen" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/no English voice installed/);
    expect(spoken).toHaveLength(0);
  });

  it("uses the coach's voice with Gemini, and the browser's voice when that fails", async () => {
    const asked: string[] = [];
    vi.stubGlobal(
      "Audio",
      class {
        constructor(src: string) {
          asked.push(src);
        }
        pause() {}
        play = () => Promise.reject(new Error("409"));
      },
    );
    const calls = listen("gemini");
    await waitFor(() => expect(calls).toHaveLength(1));
    await act(async () => {});
    await userEvent.click(screen.getByRole("button", { name: "Listen" }));
    await waitFor(() => expect(spoken).toHaveLength(1));
    expect(asked).toEqual(["/api/x/speech"]);
  });

  it("uses an online voice only when it was chosen", () => {
    const all = [ONLINE, ZIRA];
    expect(pickVoice(all, "")).toBe(ZIRA);
    expect(pickVoice(all, "Online US")).toBe(ONLINE);
    expect(pickVoice([ONLINE], "")).toBeNull();
  });
});

describe("Reading voice setting", () => {
  it("lists English voices, says where the text goes and remembers the choice", async () => {
    renderWithProviders(<ReadingVoiceCard />);
    expect(screen.getByText(/Uses Zira. The text stays on this computer/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("combobox", { name: "Voice" }));
    expect(screen.queryByRole("option", { name: /Hedda/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("option", { name: "Online US (online)" }));
    expect(localStorage.getItem(VOICE_KEY)).toBe("Online US");
    expect(screen.getByText(/sent to the maker of your browser/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Test" }));
    await waitFor(() => expect(spoken[0].voice).toBe(ONLINE));
  });
});
