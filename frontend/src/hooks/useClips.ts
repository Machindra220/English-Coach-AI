import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { randomId } from "@/lib/retry";
import { ApiError } from "@/services/api/client";
import { voiceApi } from "@/services/api/voice";
import type { Clip } from "@/types/voice";

interface Waiting {
  id: string;
  audio: Blob;
  seconds: number;
}

const RETRIES = 2;

/**
 * Sends recordings to be written down, one after another. A recording that couldn't be sent stays in memory
 * and can be sent again; the server recognises it and never writes the same one down twice.
 * With `keep` it survives leaving the page inside the app. It is never stored, and signing out drops it.
 */
export function useClips(sessionId: number, onText: (clip: Clip) => void, { keep = false } = {}) {
  const qc = useQueryClient();
  const [sending, setSending] = useState(false);
  const [failed, setFailedState] = useState<Waiting | null>(() => (keep ? (qc.getQueryData<Waiting>(["unsent-clip", sessionId]) ?? null) : null));
  const setFailed = (clip: Waiting | null) => {
    setFailedState(clip);
    if (!keep) return;
    const key = ["unsent-clip", sessionId];
    if (!clip) return qc.removeQueries({ queryKey: key });
    qc.setQueryDefaults(["unsent-clip"], { gcTime: Infinity });
    qc.setQueryData(key, clip);
  };
  const [error, setError] = useState<ApiError | Error | null>(null);
  const done = useRef(onText);
  useEffect(() => {
    done.current = onText;
  });

  // Leaving the page would lose the recording.
  const unsent = sending || failed !== null;
  useEffect(() => {
    if (!unsent) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsent]);

  const send = async (clip: Waiting) => {
    setSending(true);
    setFailed(null);
    setError(null);
    for (let n = 0; ; n++) {
      try {
        done.current(await voiceApi.addClip(sessionId, clip.id, clip.audio, clip.seconds));
        break;
      } catch (err) {
        const code = err instanceof ApiError ? err.code : "";
        if (code === "network_error" && n < RETRIES) {
          await new Promise((r) => setTimeout(r, 2000 * 2 ** n));
          continue;
        }
        setError(err as Error);
        // Silence, or too long: sending it again wouldn't help.
        if (!["empty_recording", "audio_too_large", "unsupported_audio"].includes(code)) setFailed(clip);
        break;
      }
    }
    setSending(false);
  };

  return {
    sending, error, failed: failed !== null,
    add: (audio: Blob, seconds: number) => void send({ id: randomId(), audio, seconds }),
    /** Remembers a recording without sending it. */
    remember: (audio: Blob, seconds: number) => setFailed({ id: randomId(), audio, seconds }),
    again: () => failed && void send(failed),
    drop: () => {
      setFailed(null);
      setError(null);
    },
  };
}
