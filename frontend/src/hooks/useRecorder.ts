import { useCallback, useEffect, useRef, useState } from "react";
import { audioConstraints } from "@/lib/microphone";
import { toWav } from "@/lib/wav";

export type RecorderState = "idle" | "requesting" | "recording" | "error";

const PREFERRED_TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"];

/** Plenty for speech recognition. */
const SPEECH_BITRATE = 32_000;

function pickMimeType(): string | undefined {
  if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") return undefined;
  return PREFERRED_TYPES.find((t) => MediaRecorder.isTypeSupported(t));
}

/** Louder than the background of a quiet room, for the root mean square of the signal (0 to 1). */
const SPEECH_LEVEL = 0.015;

function levelOf(stream: MediaStream, ref: { current: AudioContext | null }): (() => number) | null {
  if (typeof AudioContext === "undefined") return null;
  try {
    const ctx = new AudioContext();
    ref.current = ctx;
    const analyser = ctx.createAnalyser();
    ctx.createMediaStreamSource(stream).connect(analyser);
    const data = new Float32Array(analyser.fftSize);
    return () => {
      analyser.getFloatTimeDomainData(data);
      return Math.sqrt(data.reduce((sum, x) => sum + x * x, 0) / data.length);
    };
  } catch {
    return null; // recording works without it
  }
}

/**
 * Records one short clip from the microphone and hands back the Blob.
 * The clip only lives in memory: it is uploaded for transcription and then dropped.
 */
export function useRecorder({
  maxMs = 20_000,
  provider,
  onComplete,
  onLeave,
  meter = false,
}: {
  maxMs?: number;
  /** The AI provider that transcribes the clip. Decides the audio format. */
  provider?: string;
  onComplete: (audio: Blob, seconds: number) => void;
  /** Gets what was recorded when the page is left while recording. Without it the recording is dropped. */
  onLeave?: (audio: Blob, seconds: number) => void;
  /** Notices whether something is said. Used for long recordings. */
  meter?: boolean;
}) {
  const [state, setState] = useState<RecorderState>("idle");
  const [error, setError] = useState<string | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [speaking, setSpeaking] = useState(false);
  /** Nothing was heard since the recording started. */
  const [silent, setSilent] = useState(true);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timersRef = useRef<{ stop?: ReturnType<typeof setTimeout>; tick?: ReturnType<typeof setInterval> }>({});
  const onCompleteRef = useRef(onComplete);
  const onLeaveRef = useRef(onLeave);
  const cancelledRef = useRef(false);
  const leftRef = useRef(false);

  useEffect(() => {
    onCompleteRef.current = onComplete;
    onLeaveRef.current = onLeave;
  }, [onComplete, onLeave]);

  const meterRef = useRef<AudioContext | null>(null);

  const cleanup = useCallback(() => {
    void meterRef.current?.close().catch(() => {});
    meterRef.current = null;
    clearTimeout(timersRef.current.stop);
    clearInterval(timersRef.current.tick);
    timersRef.current = {};
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    recorderRef.current = null;
  }, []);

  const stop = useCallback(() => {
    const rec = recorderRef.current;
    if (rec && rec.state !== "inactive") rec.stop();
  }, []);

  const cancel = useCallback(() => {
    cancelledRef.current = true;
    stop();
  }, [stop]);

  const start = useCallback(async () => {
    if (recorderRef.current) return;
    setError(null);
    if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setState("error");
      setError("This browser can't record audio. Try a recent Chrome, Edge or Firefox.");
      return;
    }
    setState("requesting");
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints(true) });
    } catch (err) {
      const name = (err as DOMException)?.name;
      setState("error");
      setError(
        name === "NotAllowedError" || name === "SecurityError"
          ? "Microphone access is blocked. Allow it in your browser's site settings and try again."
          : name === "NotFoundError"
            ? "No microphone was found."
            : "Couldn't start the microphone.",
      );
      return;
    }
    streamRef.current = stream;
    const mimeType = pickMimeType();
    const rec = new MediaRecorder(stream, { ...(mimeType && { mimeType }), audioBitsPerSecond: SPEECH_BITRATE });
    const chunks: Blob[] = [];
    let startedAt = Date.now();
    cancelledRef.current = false;
    leftRef.current = false;
    rec.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data);
    };
    rec.onstop = () => {
      const type = rec.mimeType || mimeType || "audio/webm";
      const seconds = Math.max(0.1, (Date.now() - startedAt) / 1000);
      cleanup();
      setState("idle");
      setSpeaking(false);
      setElapsedMs(0);
      if (cancelledRef.current) return;
      const deliver = leftRef.current ? onLeaveRef : onCompleteRef;
      const clip = new Blob(chunks, { type });
      // OpenAI reads the compressed clip, which is about a tenth of the size. Gemini can't read webm, so it gets WAV.
      if (provider === "openai") deliver.current?.(clip, seconds);
      else void toWav(clip).then((wav) => deliver.current?.(wav, seconds));
    };
    recorderRef.current = rec;
    rec.start();
    startedAt = Date.now();
    setSilent(true);
    const loudness = meter ? levelOf(stream, meterRef) : null;
    setElapsedMs(0);
    setState("recording");
    timersRef.current.tick = setInterval(() => {
      setElapsedMs(Date.now() - startedAt);
      if (loudness) {
        const loud = loudness() > SPEECH_LEVEL;
        setSpeaking(loud);
        if (loud) setSilent(false);
      }
    }, 200);
    timersRef.current.stop = setTimeout(() => stop(), maxMs);
  }, [cleanup, maxMs, meter, provider, stop]);

  useEffect(
    () => () => {
      if (onLeaveRef.current) leftRef.current = true;
      else cancelledRef.current = true;
      const rec = recorderRef.current;
      if (rec && rec.state !== "inactive") rec.stop();
      cleanup();
    },
    [cleanup],
  );

  return { state, error, elapsedMs, maxMs, speaking, silent: meter && silent, start, stop, cancel };
}
