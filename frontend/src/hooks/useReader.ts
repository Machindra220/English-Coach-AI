import { useCallback, useEffect, useRef, useState } from "react";
import { readAloud } from "@/lib/deviceVoice";
import { sentences } from "@/lib/spokenLesson";
import { ApiError } from "@/services/api/client";

export type ReaderState = "idle" | "loading" | "playing" | "paused";
/** Returns the text as audio in a natural voice. */
export type Speak = (text: string) => Promise<Blob>;

interface Run {
  text: string;
  pieces: string[];
  at: number;
  audio: HTMLAudioElement | null;
  url: string | null;
  stop: (() => void) | null;
  /** The natural voice is still on its way. */
  waiting: boolean;
  /** The learner paused, also while waiting. */
  held: boolean;
  /** Counts up whenever playing starts or stops, so an old callback can't move on. */
  turn: number;
  onEnd: () => void;
}

/**
 * Reads one text at a time, with pause and resume. The voice of the browser reads sentence by sentence, because pausing in
 * the middle of one isn't reliable everywhere. With `speak`, a natural voice is tried first.
 */
export function useReader(speak?: Speak | null) {
  const [state, setState] = useState<ReaderState>("idle");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const run = useRef<Run | null>(null);
  const speakRef = useRef(speak);
  useEffect(() => {
    speakRef.current = speak;
  }, [speak]);

  const halt = (r: Run) => {
    r.turn++;
    r.audio?.pause();
    r.stop?.();
    r.stop = null;
  };

  const stop = useCallback(() => {
    const r = run.current;
    run.current = null;
    if (r) {
      halt(r);
      if (r.url) URL.revokeObjectURL(r.url);
    }
    setState("idle");
  }, []);

  const finish = useCallback(
    (r: Run) => {
      if (run.current !== r) return;
      stop();
      r.onEnd();
    },
    [stop],
  );

  const withBrowser = useCallback(
    function next(r: Run) {
      if (run.current !== r) return;
      if (r.at >= r.pieces.length) return finish(r);
      const turn = ++r.turn;
      const current = () => run.current === r && r.turn === turn;
      r.stop = readAloud(
        r.pieces[r.at],
        {
          start: () => current() && setState("playing"),
          end: () => {
            if (!current()) return;
            r.at++;
            next(r);
          },
          error: (message) => {
            if (!current()) return;
            stop();
            setError(message);
          },
        },
        1,
      ).stop;
    },
    [finish, stop],
  );

  const read = useCallback(
    async (text: string, onEnd: () => void) => {
      stop();
      setError(null);
      const r: Run = { text, pieces: sentences(text), at: 0, audio: null, url: null, stop: null, waiting: false, held: false, turn: 0, onEnd };
      run.current = r;
      setState("loading");
      if (!speakRef.current) return withBrowser(r);
      r.waiting = true;
      try {
        const blob = await speakRef.current(text);
        r.waiting = false;
        if (run.current !== r) return;
        r.url = URL.createObjectURL(blob);
        r.audio = new Audio(r.url);
        r.audio.onended = () => finish(r);
        setNotice(null);
        if (r.held) return;
        await r.audio.play();
        if (run.current === r && !r.held) setState("playing");
      } catch (err) {
        r.waiting = false;
        if (run.current !== r) return;
        r.audio = null;
        setNotice(`${err instanceof ApiError ? err.message : "The natural voice couldn't be played."} Your browser's voice reads instead.`);
        if (!r.held) withBrowser(r);
      }
    },
    [finish, stop, withBrowser],
  );

  const pause = useCallback(() => {
    const r = run.current;
    if (!r) return;
    r.held = true;
    halt(r);
    setState("paused");
  }, []);

  const resume = useCallback(() => {
    const r = run.current;
    if (!r) return;
    r.held = false;
    if (r.waiting) setState("loading");
    else if (r.audio) {
      void r.audio.play().then(() => setState("playing"), () => setError("The browser couldn't continue. Press Repeat."));
    } else withBrowser(r);
  }, [withBrowser]);

  useEffect(() => stop, [stop]);

  return { state, error, notice, read, pause, resume, stop };
}
