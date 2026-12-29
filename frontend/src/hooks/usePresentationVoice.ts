/**
 * Voice half of the AI Presentation Coach: the existing voice session (OpenAI or
 * Gemini) with a Presentation Coach role. The camera half stays in useCamera and
 * useBodyAnalysis; the page starts this once calibration is done and ends both
 * together.
 */
import { useCallback, useLayoutEffect, useMemo, useRef } from "react";
import type { TranscriptLine } from "@/components/voice/TranscriptView";
import { useVoiceSession, type StartParams, type VoiceSessionDeps } from "@/hooks/useVoiceSession";
import { TAKE_QUESTIONS_CUE, VOICE_TOPIC } from "@/components/presentation/modes";
import type { LevelKey, PresentationVoiceOptions } from "@/types/api";

export interface VoiceStartConfig {
  options: PresentationVoiceOptions;
  level: LevelKey;
  durationMin: number;
  noise: StartParams["noise"];
}

export function usePresentationVoice(overrides?: Partial<VoiceSessionDeps>) {
  const voice = useVoiceSession(overrides);
  const { state } = voice;

  /** The practice session id once the backend created it (kept after the session ends, for linking). */
  const sessionIdRef = useRef<number | null>(null);
  const startedRef = useRef(false);
  useLayoutEffect(() => {
    if (state.session) sessionIdRef.current = state.session.id;
  });

  const { start: voiceStart, stop: voiceStop, requestResponse, reset } = voice;

  const start = useCallback(
    async ({ options, level, durationMin, noise }: VoiceStartConfig) => {
      sessionIdRef.current = null;
      startedRef.current = true;
      reset();
      await voiceStart({ topic_key: VOICE_TOPIC[options.mode], level, duration_min: durationMin, presentation: options, noise });
    },
    [voiceStart, reset],
  );

  /** End the voice session (saving the transcript) and return its id for linking. */
  const stop = useCallback(async (): Promise<number | null> => {
    if (!startedRef.current) return null;
    startedRef.current = false;
    await voiceStop();
    return sessionIdRef.current;
  }, [voiceStop]);

  const takeQuestions = useCallback(() => requestResponse(TAKE_QUESTIONS_CUE), [requestResponse]);

  const lines: TranscriptLine[] = useMemo(
    () =>
      state.entries.map((e) => ({ key: e.itemId, role: e.role, text: e.text, pending: !e.final, incomplete: e.final && !e.complete })),
    [state.entries],
  );

  /** The coach's latest finished turn, shown large in the coach panel. */
  const lastCoachLine = useMemo(() => {
    for (let i = state.entries.length - 1; i >= 0; i--) {
      const e = state.entries[i];
      if (e.role === "assistant" && e.text.trim()) return e.text.trim();
    }
    return null;
  }, [state.entries]);

  return {
    state,
    start,
    stop,
    takeQuestions,
    toggleMute: voice.toggleMute,
    togglePause: voice.togglePause,
    lines,
    lastCoachLine,
    /** Current session id (also after it ended). */
    sessionId: () => sessionIdRef.current,
    started: () => startedRef.current,
  };
}
