/**
 * Reads English text aloud with a voice of this computer or browser. Costs nothing and needs no AI provider.
 *
 * Some browsers also offer online voices, which send the text to the maker of the browser. Those are only used when the
 * learner picks one in Settings.
 */
import { useSyncExternalStore } from "react";

export const VOICE_KEY = "english-coach.reading-voice";
export const TEST_SENTENCE = "Hello! This is how I read your sentences aloud.";

const synth = (): SpeechSynthesis | null =>
  typeof window !== "undefined" && "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined" ? window.speechSynthesis : null;

export function savedVoice(): string {
  try {
    return localStorage.getItem(VOICE_KEY) ?? "";
  } catch {
    return "";
  }
}

/** An empty id means automatic. */
export function saveVoice(id: string): void {
  try {
    if (id) localStorage.setItem(VOICE_KEY, id);
    else localStorage.removeItem(VOICE_KEY);
  } catch {
    /* private mode: the choice lasts until the page is closed */
  }
}

const region = (v: SpeechSynthesisVoice) => v.lang.replace("_", "-").toLowerCase();

/** American and British first, because these are what the lessons use. */
function rank(v: SpeechSynthesisVoice): number {
  const place = region(v) === "en-us" ? 0 : region(v) === "en-gb" ? 1 : 2;
  return place + (/natural|premium|enhanced/i.test(v.name) ? 0 : 0.5);
}

/** English voices, those of this computer first. */
export function englishVoices(all: SpeechSynthesisVoice[]): SpeechSynthesisVoice[] {
  return all.filter((v) => /^en\b/.test(region(v))).sort((a, b) => Number(b.localService) - Number(a.localService) || rank(a) - rank(b));
}

/** The chosen voice, or the best one that keeps the text on this computer. */
export function pickVoice(all: SpeechSynthesisVoice[], chosen = savedVoice()): SpeechSynthesisVoice | null {
  const english = englishVoices(all);
  return english.find((v) => v.voiceURI === chosen) ?? english.find((v) => v.localService) ?? null;
}

/** Browsers load the list in the background: Chrome often answers with an empty list first. */
function loadVoices(timeoutMs = 1500): Promise<SpeechSynthesisVoice[]> {
  const s = synth();
  if (!s) return Promise.resolve([]);
  const now = s.getVoices();
  if (now.length) return Promise.resolve(now);
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      s.removeEventListener("voiceschanged", done);
      resolve(s.getVoices());
    };
    const timer = setTimeout(done, timeoutMs);
    s.addEventListener("voiceschanged", done);
  });
}

export const NO_VOICE = "This browser has no English voice installed. See “Reading voice” in Settings.";

export interface Reading {
  stop: () => void;
}

/** Only one text is read at a time: a new one stops the one before. */
let current: { stop: () => void } | null = null;

export function readAloud(text: string, on: { start?: () => void; end: () => void; error: (message: string) => void }, rate = 0.95): Reading {
  current?.stop();
  let over = false;
  const finish = (then: () => void) => {
    if (over) return;
    over = true;
    if (current === reading) current = null;
    then();
  };
  const reading = {
    stop: () =>
      finish(() => {
        synth()?.cancel();
        on.end();
      }),
  };
  current = reading;
  void loadVoices().then((voices) => {
    if (over) return;
    const s = synth();
    const voice = pickVoice(voices);
    if (!s || !voice) return finish(() => on.error(NO_VOICE));
    const u = new SpeechSynthesisUtterance(text);
    u.voice = voice;
    u.lang = voice.lang;
    u.rate = rate; // normally a little slower than normal, to repeat along
    u.onstart = () => !over && on.start?.();
    u.onend = () => finish(on.end);
    u.onerror = () => finish(() => on.error("The voice of this browser couldn't read the text. Try another one in Settings."));
    s.cancel(); // clears a queue that got stuck, which Chrome sometimes has
    s.speak(u);
  });
  return reading;
}

const NONE: SpeechSynthesisVoice[] = [];
let snapshot = NONE;

/** The voices of this browser, also when they arrive late. */
export function useVoices(): SpeechSynthesisVoice[] {
  return useSyncExternalStore(
    (changed) => {
      const s = synth();
      s?.addEventListener("voiceschanged", changed);
      return () => s?.removeEventListener("voiceschanged", changed);
    },
    () => {
      const all = synth()?.getVoices() ?? NONE;
      if (all.length !== snapshot.length || all.some((v, i) => v.voiceURI !== snapshot[i].voiceURI)) snapshot = all;
      return snapshot;
    },
  );
}
