import { useCallback, useEffect, useRef, useState } from "react";
import { toWav } from "@/lib/wav";

export type RecorderState = "idle" | "requesting" | "recording" | "error";

const PREFERRED_TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"];

function pickMimeType(): string | undefined {
  if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") return undefined;
  return PREFERRED_TYPES.find((t) => MediaRecorder.isTypeSupported(t));
}

/**
 * Records one short clip from the microphone and hands back the Blob.
 * The clip only lives in memory: it is uploaded for transcription and then dropped.
 */
export function useRecorder({ maxMs = 20_000, onComplete }: { maxMs?: number; onComplete: (audio: Blob) => void }) {
  const [state, setState] = useState<RecorderState>("idle");
  const [error, setError] = useState<string | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timersRef = useRef<{ stop?: ReturnType<typeof setTimeout>; tick?: ReturnType<typeof setInterval> }>({});
  const onCompleteRef = useRef(onComplete);
  const cancelledRef = useRef(false);

  useEffect(() => {
    onCompleteRef.current = onComplete;
  }, [onComplete]);

  const cleanup = useCallback(() => {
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
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: true } });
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
    const rec = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    const chunks: Blob[] = [];
    cancelledRef.current = false;
    rec.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data);
    };
    rec.onstop = () => {
      const type = rec.mimeType || mimeType || "audio/webm";
      cleanup();
      setState("idle");
      setElapsedMs(0);
      if (cancelledRef.current) return;
      const clip = new Blob(chunks, { type });
      // WAV works with every provider (Gemini can't read webm).
      void toWav(clip).then((wav) => onCompleteRef.current(wav));
    };
    recorderRef.current = rec;
    rec.start();
    const startedAt = Date.now();
    setElapsedMs(0);
    setState("recording");
    timersRef.current.tick = setInterval(() => setElapsedMs(Date.now() - startedAt), 200);
    timersRef.current.stop = setTimeout(() => stop(), maxMs);
  }, [cleanup, maxMs, stop]);

  useEffect(
    () => () => {
      cancelledRef.current = true;
      const rec = recorderRef.current;
      if (rec && rec.state !== "inactive") rec.stop();
      cleanup();
    },
    [cleanup],
  );

  return { state, error, elapsedMs, maxMs, start, stop, cancel };
}
