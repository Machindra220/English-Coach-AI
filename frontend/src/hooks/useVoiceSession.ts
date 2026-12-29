/**
 * Voice practice session state machine.
 *
 *   idle -> requesting_mic -> connecting -> live (<-> paused) -> ending -> ended
 *                 \______________\______________\______________-> error
 *
 * Every exit path stops the microphone, closes the WebRTC connection and ends
 * the session on the backend, so no "ghost" sessions or open mics remain.
 */
import { useCallback, useEffect, useLayoutEffect, useReducer, useRef } from "react";
import { api as defaultApi, type Api } from "@/services/api/endpoints";
import { ApiError } from "@/services/api/client";
import { createTransport as defaultCreateTransport } from "@/services/voice/createTransport";
import { audioConstraints, browserReducesNoise, microphoneKind } from "@/lib/microphone";
import { TranscriptSync } from "@/services/voice/transcriptSync";
import { VoiceConnectError, type Role, type VoiceEvent, type VoiceTransport } from "@/services/voice/types";
import type { EndReason, LevelKey, PresentationVoiceOptions, ReconnectParams, SessionDetail, SessionSummary, UserSettings } from "@/types/api";

export type VoiceStatus = "idle" | "requesting_mic" | "connecting" | "live" | "ending" | "ended" | "error";
export type Activity = "listening" | "user_speaking" | "thinking" | "assistant_speaking";

export interface TranscriptEntry {
  itemId: string;
  role: Role;
  text: string;
  final: boolean;
  complete: boolean;
  sequence: number;
}

export interface VoiceError {
  code: string;
  message: string;
}

export interface VoiceSessionState {
  status: VoiceStatus;
  activity: Activity;
  muted: boolean;
  paused: boolean;
  unstable: boolean;
  /** The voice connection was lost and a new one is being made. The microphone and the transcript are kept. */
  reconnecting: boolean;
  session: SessionSummary | null;
  entries: TranscriptEntry[];
  elapsedSeconds: number;
  error: VoiceError | null;
  notice: string | null;
  result: SessionDetail | null;
}

export interface StartParams {
  topic_key: string;
  level: LevelKey;
  duration_min: number;
  /** AI Presentation Coach voice modes (interview, presentation, meeting). */
  presentation?: PresentationVoiceOptions;
  /** Live tutor of the AI Learning Studio. */
  learning?: { voice_session_id: number };
  /** Microphone setting and voice provider, which together decide where noise is reduced (see lib/microphone). */
  noise?: { setting: UserSettings["mic_type"]; provider: string };
}

export interface VoiceSessionDeps {
  api: Pick<Api, "startSession" | "reconnectSession" | "endSession" | "endSessionBeacon" | "addMessages" | "addMessagesBeacon" | "addUsage" | "heartbeat">;
  createTransport: (transport: string) => VoiceTransport;
  getUserMedia: (constraints: MediaStreamConstraints) => Promise<MediaStream>;
  storage: Pick<Storage, "getItem" | "setItem" | "removeItem">;
  createAudioElement: () => HTMLAudioElement;
}

export const ACTIVE_SESSION_KEY = "english-coach.active-session";
const HEARTBEAT_MS = 60_000;
const FLUSH_MS = 5_000;
/** Waits before each attempt to replace a lost connection: about a minute in total, with the time the attempts take. */
const RECONNECT_DELAYS_MS = [0, 2_000, 5_000, 10_000, 20_000];

const initialState: VoiceSessionState = {
  status: "idle",
  activity: "listening",
  muted: false,
  paused: false,
  unstable: false,
  reconnecting: false,
  session: null,
  entries: [],
  elapsedSeconds: 0,
  error: null,
  notice: null,
  result: null,
};

type Action =
  | { type: "reset" }
  | { type: "status"; status: VoiceStatus }
  | { type: "live"; session: SessionSummary }
  | { type: "activity"; activity: Activity }
  | { type: "muted"; muted: boolean }
  | { type: "paused"; paused: boolean }
  | { type: "unstable"; unstable: boolean }
  | { type: "reconnecting"; reconnecting: boolean }
  | { type: "tick" }
  | { type: "upsert"; entry: Omit<TranscriptEntry, "text"> & { text?: string; delta?: string } }
  | { type: "error"; error: VoiceError }
  | { type: "notice"; notice: string | null }
  | { type: "ended"; result: SessionDetail | null; error?: VoiceError | null };

function reducer(state: VoiceSessionState, action: Action): VoiceSessionState {
  switch (action.type) {
    case "reset":
      return { ...initialState, notice: state.notice };
    case "status":
      return { ...state, status: action.status };
    case "live":
      return { ...state, status: "live", session: action.session, activity: "listening", elapsedSeconds: 0 };
    case "activity":
      return { ...state, activity: action.activity };
    case "muted":
      return { ...state, muted: action.muted };
    case "paused":
      return { ...state, paused: action.paused, activity: action.paused ? "listening" : state.activity };
    case "unstable":
      return { ...state, unstable: action.unstable };
    case "reconnecting":
      return { ...state, reconnecting: action.reconnecting, unstable: action.reconnecting, activity: "listening" };
    case "tick":
      return state.status === "live" && !state.paused && !state.reconnecting ? { ...state, elapsedSeconds: state.elapsedSeconds + 1 } : state;
    case "upsert": {
      const { entry } = action;
      const idx = state.entries.findIndex((e) => e.itemId === entry.itemId);
      const prev = idx >= 0 ? state.entries[idx] : null;
      if (prev?.final && !entry.final) return state; // ignore late deltas
      const text = entry.text ?? (prev?.text ?? "") + (entry.delta ?? "");
      if (!text.trim() && !prev) return state;
      const next: TranscriptEntry = {
        itemId: entry.itemId,
        role: entry.role,
        text,
        final: entry.final,
        complete: entry.complete,
        sequence: entry.sequence,
      };
      const entries = idx >= 0 ? state.entries.map((e, i) => (i === idx ? next : e)) : [...state.entries, next];
      entries.sort((a, b) => a.sequence - b.sequence);
      return { ...state, entries };
    }
    case "error":
      return { ...state, status: "error", error: action.error };
    case "notice":
      return { ...state, notice: action.notice };
    case "ended":
      return {
        ...state,
        status: "ended",
        result: action.result,
        error: action.error ?? state.error,
        unstable: false,
        reconnecting: false,
        paused: false,
        activity: "listening",
      };
  }
}

function defaultDeps(): VoiceSessionDeps {
  return {
    api: defaultApi,
    createTransport: defaultCreateTransport,
    getUserMedia: (c) => navigator.mediaDevices.getUserMedia(c),
    storage: window.sessionStorage,
    createAudioElement: () => {
      const el = new Audio();
      el.autoplay = true;
      return el;
    },
  };
}

export function micErrorFromException(err: unknown): VoiceError {
  const name = (err as { name?: string })?.name;
  if (name === "NotAllowedError" || name === "SecurityError") {
    return {
      code: "mic_denied",
      message: "Microphone access was blocked. Allow microphone access for this site in your browser settings, then try again.",
    };
  }
  if (name === "NotFoundError" || name === "OverconstrainedError") {
    return { code: "mic_missing", message: "No microphone was found. Connect a microphone and try again." };
  }
  if (name === "NotReadableError" || name === "AbortError") {
    return { code: "mic_busy", message: "Your microphone is being used by another app. Close it and try again." };
  }
  return { code: "mic_error", message: "Could not start the microphone." };
}

export function useVoiceSession(overrides?: Partial<VoiceSessionDeps>) {
  const depsRef = useRef<VoiceSessionDeps>({ ...defaultDeps(), ...overrides });
  const [state, dispatch] = useReducer(reducer, initialState);

  const stateRef = useRef(state);
  useLayoutEffect(() => {
    stateRef.current = state;
  });
  const transportRef = useRef<VoiceTransport | null>(null);
  const micRef = useRef<MediaStream | null>(null);
  const syncRef = useRef<TranscriptSync | null>(null);
  const sessionIdRef = useRef<number | null>(null);
  const endingRef = useRef(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const seqRef = useRef({ next: 1, byItem: new Map<string, number>() });
  /** Per user item: VAD start offset and measured speaking duration (ms). Used for speaking-rate metrics. */
  const speechRef = useRef({ start: new Map<string, number>(), duration: new Map<string, number>() });
  const unsubscribeRef = useRef<(() => void) | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const reconnectingRef = useRef(false);
  /** How often this session's connection was replaced. */
  const connectionsRef = useRef(0);
  const paramsRef = useRef<ReconnectParams>({});
  const reconnectRef = useRef<() => Promise<void>>(async () => {});
  const handleEventRef = useRef<(ev: VoiceEvent) => void>(() => {});

  const sequenceFor = (itemId: string) => {
    const s = seqRef.current;
    let seq = s.byItem.get(itemId);
    if (seq === undefined) {
      seq = s.next++;
      s.byItem.set(itemId, seq);
    }
    return seq;
  };

  const releaseMedia = useCallback(() => {
    unsubscribeRef.current?.();
    unsubscribeRef.current = null;
    transportRef.current?.disconnect();
    transportRef.current = null;
    micRef.current?.getTracks().forEach((t) => t.stop());
    micRef.current = null;
  }, []);

  const end = useCallback(
    async (reason: EndReason, error?: VoiceError) => {
      const sessionId = sessionIdRef.current;
      if (endingRef.current) return;
      endingRef.current = true;
      abortRef.current?.abort();
      dispatch({ type: "status", status: "ending" });
      releaseMedia();
      let result: SessionDetail | null = null;
      if (sessionId !== null) {
        await syncRef.current?.flush();
        try {
          result = await depsRef.current.api.endSession(sessionId, reason, error?.message);
        } catch {
          // The backend will mark it interrupted on its own if this fails.
        }
        depsRef.current.storage.removeItem(ACTIVE_SESSION_KEY);
      }
      sessionIdRef.current = null;
      dispatch({ type: "ended", result, error: error ?? null });
    },
    [releaseMedia],
  );

  const handleEvent = useCallback(
    (ev: VoiceEvent) => {
      const deps = depsRef.current;
      switch (ev.type) {
        case "user_speech_started":
          if (ev.itemId && ev.audioMs !== undefined) speechRef.current.start.set(ev.itemId, ev.audioMs);
          dispatch({ type: "activity", activity: "user_speaking" });
          break;
        case "user_speech_stopped": {
          const startMs = ev.itemId ? speechRef.current.start.get(ev.itemId) : undefined;
          if (ev.itemId && startMs !== undefined && ev.audioMs !== undefined && ev.audioMs > startMs) {
            speechRef.current.duration.set(ev.itemId, Math.round(ev.audioMs - startMs));
          }
          dispatch({ type: "activity", activity: "thinking" });
          break;
        }
        case "assistant_speech_started":
          dispatch({ type: "activity", activity: "assistant_speaking" });
          break;
        case "assistant_speech_stopped":
          dispatch({ type: "activity", activity: "listening" });
          break;
        case "item_added":
          sequenceFor(ev.itemId);
          break;
        case "transcript_delta":
          dispatch({
            type: "upsert",
            entry: { itemId: ev.itemId, role: ev.role, delta: ev.delta, final: false, complete: false, sequence: sequenceFor(ev.itemId) },
          });
          break;
        case "transcript_final": {
          const sequence = sequenceFor(ev.itemId);
          dispatch({
            type: "upsert",
            entry: { itemId: ev.itemId, role: ev.role, text: ev.text, final: true, complete: ev.complete, sequence },
          });
          if (ev.text.trim()) {
            const speechMs = ev.role === "user" ? speechRef.current.duration.get(ev.itemId) : undefined;
            syncRef.current?.enqueue({
              provider_item_id: ev.itemId,
              role: ev.role,
              text: ev.text,
              is_complete: ev.complete,
              sequence,
              spoken_at: new Date().toISOString(),
              ...(speechMs !== undefined ? { speech_ms: speechMs } : {}),
            });
            void syncRef.current?.flush();
          }
          break;
        }
        case "usage": {
          const id = sessionIdRef.current;
          if (id === null) break;
          void deps.api
            .addUsage(id, {
              provider_response_id: ev.responseId,
              kind: ev.kind,
              input_text_tokens: ev.inputTextTokens,
              input_audio_tokens: ev.inputAudioTokens,
              input_cached_tokens: ev.inputCachedTokens,
              output_text_tokens: ev.outputTextTokens,
              output_audio_tokens: ev.outputAudioTokens,
              audio_seconds: ev.audioSeconds,
            })
            .catch(() => {});
          break;
        }
        case "connection_unstable":
          dispatch({ type: "unstable", unstable: true });
          break;
        case "connection_restored":
          dispatch({ type: "unstable", unstable: false });
          break;
        case "disconnected":
          if (stateRef.current.status === "live" && !endingRef.current) {
            void reconnectRef.current();
          }
          break;
        case "error":
          if (ev.fatal) {
            void end("error", { code: ev.code, message: ev.message });
          } else {
            dispatch({ type: "notice", notice: ev.message });
          }
          break;
        case "connected":
          break;
      }
    },
    [end],
  );

  /** Replaces a lost voice connection, a few times, before giving up. Everything said so far stays. */
  const reconnect = useCallback(async () => {
    const stream = micRef.current;
    const sessionId = sessionIdRef.current;
    if (stateRef.current.status !== "live" || reconnectingRef.current || !stream || sessionId === null) return;
    reconnectingRef.current = true;
    dispatch({ type: "reconnecting", reconnecting: true });
    const deps = depsRef.current;
    // Ended by the learner, or already another session.
    const over = () => endingRef.current || sessionIdRef.current !== sessionId;
    unsubscribeRef.current?.();
    unsubscribeRef.current = null;
    transportRef.current?.disconnect({ keepMic: true });
    transportRef.current = null;
    try {
      for (const delay of RECONNECT_DELAYS_MS) {
        await new Promise((r) => setTimeout(r, delay));
        if (over()) return;
        try {
          await syncRef.current?.flush(); // the coach continues from what is saved
          const connection = await deps.api.reconnectSession(sessionId, paramsRef.current);
          if (over()) return;
          const transport = deps.createTransport(connection.transport);
          transportRef.current = transport;
          unsubscribeRef.current = transport.subscribe(handleEventRef.current);
          abortRef.current = new AbortController();
          connectionsRef.current += 1;
          await transport.connect({
            connection,
            micStream: stream,
            audioElement: audioRef.current!,
            signal: abortRef.current.signal,
            resumed: connectionsRef.current,
          });
          if (over()) return;
          const { muted, paused } = stateRef.current;
          transport.setMicEnabled(!muted && !paused);
          if (paused) transport.interruptAssistant();
          reconnectingRef.current = false;
          dispatch({ type: "reconnecting", reconnecting: false });
          dispatch({ type: "notice", notice: null }); // "temporarily unavailable" is no longer true
          return;
        } catch (err) {
          if (over()) return;
          unsubscribeRef.current?.();
          unsubscribeRef.current = null;
          transportRef.current?.disconnect({ keepMic: true });
          transportRef.current = null;
          // The backend gave a clear no (session over, key problem): trying again won't help.
          if (err instanceof ApiError && err.status >= 400 && err.status < 500 && err.status !== 429) break;
        }
      }
      await end("connection_lost", {
        code: "connection_lost",
        message: "The voice connection was lost and couldn't be restored. Everything said so far has been saved.",
      });
    } finally {
      if (!over()) reconnectingRef.current = false;
    }
  }, [end]);
  useLayoutEffect(() => {
    reconnectRef.current = reconnect;
    handleEventRef.current = handleEvent;
  });

  const start = useCallback(
    async ({ noise, ...params }: StartParams) => {
      const current = stateRef.current.status;
      if (current !== "idle" && current !== "ended" && current !== "error") return;
      const deps = depsRef.current;
      endingRef.current = false;
      seqRef.current = { next: 1, byItem: new Map() };
      speechRef.current = { start: new Map(), duration: new Map() };
      connectionsRef.current = 0;
      reconnectingRef.current = false;
      dispatch({ type: "reset" });
      dispatch({ type: "notice", notice: null });
      dispatch({ type: "status", status: "requesting_mic" });

      if (typeof navigator !== "undefined" && !navigator.mediaDevices?.getUserMedia && !("getUserMedia" in (overrides ?? {}))) {
        dispatch({
          type: "error",
          error: {
            code: "insecure_context",
            message: "Microphone access needs a secure page. Open the app at http://localhost:5173 (or via HTTPS).",
          },
        });
        return;
      }

      let stream: MediaStream;
      try {
        stream = await deps.getUserMedia({ audio: audioConstraints(noise ? browserReducesNoise(noise.setting, noise.provider) : false) });
      } catch (err) {
        dispatch({ type: "error", error: micErrorFromException(err) });
        return;
      }
      micRef.current = stream;
      dispatch({ type: "status", status: "connecting" });

      let started;
      try {
        const microphone = microphoneKind(stream);
        paramsRef.current = { ...(params.presentation && { presentation: params.presentation }), ...(params.learning && { learning: params.learning }), ...(microphone && { microphone }) };
        started = await deps.api.startSession({ ...params, ...(microphone && { microphone }) });
      } catch (err) {
        releaseMedia();
        const e = err instanceof ApiError ? err : null;
        dispatch({ type: "error", error: { code: e?.code ?? "start_failed", message: e?.message ?? "Could not start the session." } });
        return;
      }

      const sessionId = started.session.id;
      if (endingRef.current) {
        // Cancelled while the session was being created.
        void deps.api.endSession(sessionId, "user_ended").catch(() => {});
        return;
      }
      sessionIdRef.current = sessionId;
      deps.storage.setItem(ACTIVE_SESSION_KEY, String(sessionId));
      syncRef.current = new TranscriptSync(sessionId, deps.api);
      audioRef.current ??= deps.createAudioElement();

      try {
        const transport = deps.createTransport(started.connection.transport);
        transportRef.current = transport;
        unsubscribeRef.current = transport.subscribe(handleEvent);
        abortRef.current = new AbortController();
        await transport.connect({
          connection: started.connection,
          micStream: stream,
          audioElement: audioRef.current,
          signal: abortRef.current.signal,
        });
      } catch (err) {
        if (endingRef.current) return; // user cancelled while connecting
        const error =
          err instanceof VoiceConnectError
            ? { code: err.code, message: err.message }
            : { code: "connect_failed", message: "Could not connect to the voice service." };
        await end("error", error);
        dispatch({ type: "error", error });
        return;
      }
      if (endingRef.current) return;
      dispatch({ type: "live", session: started.session });
    },
    [end, handleEvent, overrides, releaseMedia],
  );

  const toggleMute = useCallback(() => {
    const muted = !stateRef.current.muted;
    if (!stateRef.current.paused) transportRef.current?.setMicEnabled(!muted);
    dispatch({ type: "muted", muted });
  }, []);

  const togglePause = useCallback(() => {
    const paused = !stateRef.current.paused;
    if (paused) {
      transportRef.current?.setMicEnabled(false);
      transportRef.current?.interruptAssistant();
    } else {
      transportRef.current?.setMicEnabled(!stateRef.current.muted);
    }
    dispatch({ type: "paused", paused });
  }, []);

  const setVolume = useCallback((volume: number) => {
    if (audioRef.current) audioRef.current.volume = Math.min(1, Math.max(0, volume));
  }, []);

  /** Ask the coach to speak now (Presentation Coach "Take questions"). */
  const requestResponse = useCallback((cue: string) => {
    if (stateRef.current.status !== "live" || stateRef.current.paused || stateRef.current.reconnecting) return;
    transportRef.current?.requestResponse?.(cue);
  }, []);

  const stop = useCallback(() => end("user_ended"), [end]);
  const cancel = useCallback(() => end("user_ended"), [end]);
  const dismissNotice = useCallback(() => dispatch({ type: "notice", notice: null }), []);
  const reset = useCallback(() => {
    if (stateRef.current.status === "ended" || stateRef.current.status === "error") dispatch({ type: "reset" });
  }, []);

  // Timer (excludes paused time).
  useEffect(() => {
    if (state.status !== "live") return;
    const t = setInterval(() => dispatch({ type: "tick" }), 1000);
    return () => clearInterval(t);
  }, [state.status]);

  // Auto-end at the planned duration.
  useEffect(() => {
    if (state.status === "live" && state.session && state.elapsedSeconds >= state.session.planned_duration_min * 60) {
      void end("time_limit");
    }
  }, [state.status, state.session, state.elapsedSeconds, end]);

  // Heartbeat + periodic retry of unsaved transcript.
  useEffect(() => {
    if (state.status !== "live") return;
    const hb = setInterval(() => {
      const id = sessionIdRef.current;
      if (id !== null) void depsRef.current.api.heartbeat(id).catch(() => {});
    }, HEARTBEAT_MS);
    const fl = setInterval(() => void syncRef.current?.flush(), FLUSH_MS);
    return () => {
      clearInterval(hb);
      clearInterval(fl);
    };
  }, [state.status]);

  // Recover from a refresh/crash: end any session left active by a previous page load.
  useEffect(() => {
    const deps = depsRef.current;
    const leftover = deps.storage.getItem(ACTIVE_SESSION_KEY);
    if (leftover && sessionIdRef.current === null) {
      deps.storage.removeItem(ACTIVE_SESSION_KEY);
      const id = Number(leftover);
      if (Number.isFinite(id)) {
        deps.api.endSessionBeacon(id, "page_refresh");
        dispatch({
          type: "notice",
          notice: "Your previous practice session was interrupted when the page reloaded. What was said up to that point is saved in Practice History.",
        });
      }
    }
  }, []);

  // Tab closed or navigated away from the site: save what we can and close the connection.
  useEffect(() => {
    const onPageHide = () => {
      const id = sessionIdRef.current;
      if (id === null) return;
      syncRef.current?.flushOnUnload();
      depsRef.current.api.endSessionBeacon(id, "page_closed");
      releaseMedia();
    };
    window.addEventListener("pagehide", onPageHide);
    return () => window.removeEventListener("pagehide", onPageHide);
  }, [releaseMedia]);

  // Leaving the practice page inside the app ends the session cleanly.
  useEffect(() => {
    return () => {
      if (sessionIdRef.current !== null && !endingRef.current) void end("page_closed");
    };
  }, [end]);

  return { state, start, stop, cancel, toggleMute, togglePause, setVolume, dismissNotice, reset, requestResponse };
}
