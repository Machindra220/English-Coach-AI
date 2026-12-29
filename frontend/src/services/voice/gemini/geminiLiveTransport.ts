/**
 * Google Gemini Live over WebSocket.
 *
 * The browser connects straight to Google with a single-use ephemeral token
 * minted by our backend. The token is locked to the exact setup (model, voice,
 * coach instructions), so the browser can't change them and never sees the key.
 *
 * Gemini sends transcripts of both sides but no explicit "turn item" ids, so
 * this transport groups them into turns and gives each one a stable id.
 */
import { VoiceConnectError, type ConnectOptions, type Role, type VoiceEvent, type VoiceTransport } from "../types";
import { WebAudioLiveIO, type LiveAudioIO } from "./audioIO";

type Listener = (event: VoiceEvent) => void;

export interface LiveSocket {
  readyState: number;
  /** Bytes that are waiting to be sent. */
  bufferedAmount?: number;
  binaryType?: string;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  onopen: ((ev: Event) => void) | null;
  onmessage: ((ev: MessageEvent) => void) | null;
  onclose: ((ev: CloseEvent) => void) | null;
  onerror: ((ev: Event) => void) | null;
}

interface Deps {
  createSocket?: (url: string) => LiveSocket;
  createAudio?: () => LiveAudioIO;
  now?: () => number;
}

interface ModalityCount {
  modality?: string;
  tokenCount?: number;
}

interface UsageMetadata {
  promptTokenCount?: number;
  cachedContentTokenCount?: number;
  responseTokenCount?: number;
  thoughtsTokenCount?: number;
  promptTokensDetails?: ModalityCount[];
  responseTokensDetails?: ModalityCount[];
}

interface ServerMessage {
  setupComplete?: unknown;
  serverContent?: {
    modelTurn?: { parts?: { inlineData?: { data?: string; mimeType?: string }; text?: string; thought?: boolean }[] };
    inputTranscription?: { text?: string };
    outputTranscription?: { text?: string };
    turnComplete?: boolean;
    generationComplete?: boolean;
    interrupted?: boolean;
  };
  usageMetadata?: UsageMetadata;
  goAway?: { timeLeft?: string };
  sessionResumptionUpdate?: { newHandle?: string; resumable?: boolean };
  error?: { message?: string };
}

const OPEN = 1;
const SETUP_TIMEOUT_MS = 15_000;
/** Input transcripts can arrive a little after the coach starts replying. */
const LATE_TRANSCRIPT_MS = 1_200;
/** About 3 and 0.4 seconds of audio at 16 kHz in base64. */
const CONGESTED_BYTES = 128_000;
const CLEAR_BYTES = 16_000;
const CONTINUE = "(The connection is back. Continue the conversation as your instructions say.)";
const KICKOFF = "(The learner has joined the call. Greet them and start the conversation as your instructions say.)";

interface Turn {
  id: string;
  text: string;
}

export class GeminiLiveTransport implements VoiceTransport {
  private socket: LiveSocket | null = null;
  private audio: LiveAudioIO | null = null;
  private listeners = new Set<Listener>();
  private closed = false;
  private live = false;
  private micEnabled = true;
  private setup: Record<string, unknown> = {};
  private url = "";
  private resumeHandle: string | null = null;
  private reconnecting = false;
  private congested = false;
  private idPrefix = "gemini";

  private counter = 0;
  private turnIndex = 0;
  private user: Turn | null = null;
  private userAnswered = false;
  private assistant: Turn | null = null;
  private assistantStartedAt = 0;
  private speaking = false;
  private dropAudioUntilTurnEnd = false;
  private usage: UsageMetadata | null = null;
  private usageSent = new Set<number>();
  private userFinalTimer: ReturnType<typeof setTimeout> | null = null;

  private readonly createSocket: (url: string) => LiveSocket;
  private readonly createAudio: () => LiveAudioIO;
  private readonly now: () => number;

  constructor(deps: Deps = {}) {
    this.createSocket = deps.createSocket ?? ((url) => new WebSocket(url) as unknown as LiveSocket);
    this.createAudio = deps.createAudio ?? (() => new WebAudioLiveIO());
    this.now = deps.now ?? (() => Date.now());
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(event: VoiceEvent) {
    for (const l of this.listeners) l(event);
  }

  async connect({ connection, micStream, signal, resumed = 0 }: ConnectOptions): Promise<void> {
    if (!connection.setup) throw new VoiceConnectError("connect_failed", "The server did not send the Gemini session setup.");
    this.setup = connection.setup;
    // Ids must stay unique within the session, also after a reconnect.
    this.idPrefix = resumed ? `gemini-r${resumed}` : "gemini";
    const sep = connection.connect_url.includes("?") ? "&" : "?";
    this.url = `${connection.connect_url}${sep}access_token=${encodeURIComponent(connection.client_secret)}`;

    const audio = this.createAudio();
    this.audio = audio;
    audio.onDrained(() => this.onPlaybackDrained());

    await this.open(signal);
    if (this.closed) throw new VoiceConnectError("aborted", "Connection was cancelled.");

    try {
      await audio.startCapture(micStream, (chunk) => this.sendAudio(chunk), () => this.pauseAudio());
    } catch (err) {
      throw new VoiceConnectError("audio_unsupported", (err as Error).message || "Could not start the microphone audio.");
    }
    this.live = true;
    this.emit({ type: "connected" });
    // The coach opens the conversation.
    this.send({ realtimeInput: { text: resumed ? CONTINUE : KICKOFF } });
  }

  /** Opens a socket and waits for setupComplete. Also used to resume after goAway. */
  private open(signal?: AbortSignal, handle?: string): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      let settled = false;
      const socket = this.createSocket(this.url);
      // Binary frames as ArrayBuffer can be decoded synchronously, which keeps messages in order.
      socket.binaryType = "arraybuffer";
      this.socket = socket;
      const fail = (err: VoiceConnectError) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        socket.onclose = null;
        try {
          socket.close();
        } catch {
          /* ignore */
        }
        reject(err);
      };
      const timer = setTimeout(() => fail(new VoiceConnectError("connect_timeout", "Timed out connecting to Gemini.")), SETUP_TIMEOUT_MS);
      signal?.addEventListener("abort", () => fail(new VoiceConnectError("aborted", "Connection was cancelled.")), { once: true });

      socket.onopen = () => {
        const setup = handle ? { ...this.setup, sessionResumption: { handle } } : this.setup;
        socket.send(JSON.stringify({ setup }));
      };
      socket.onerror = () => {
        /* onclose follows with the details */
      };
      socket.onclose = (ev) => {
        if (!settled) {
          fail(mapCloseError(ev.code, ev.reason));
          return;
        }
        this.onSocketClosed(socket, ev);
      };
      socket.onmessage = (ev) => {
        const msg = readMessage(ev.data);
        if (!msg) return;
        if (!settled && msg.setupComplete !== undefined) {
          settled = true;
          clearTimeout(timer);
          resolve();
          return;
        }
        this.onServerMessage(msg);
      };
    });
  }

  setMicEnabled(enabled: boolean) {
    if (this.micEnabled === enabled) return;
    this.micEnabled = enabled;
    // Tell Gemini the audio stream paused so it doesn't wait for more speech.
    if (!enabled) this.send({ realtimeInput: { audioStreamEnd: true } });
  }

  requestResponse(cue: string) {
    this.send({ realtimeInput: { text: cue } });
  }

  interruptAssistant() {
    this.audio?.stopPlayback();
    if (this.assistant) this.dropAudioUntilTurnEnd = true;
    if (this.speaking) {
      this.speaking = false;
      this.emit({ type: "assistant_speech_stopped" });
    }
  }

  disconnect(_options?: { keepMic?: boolean }) {
    // The microphone belongs to the caller.
    if (this.closed) return;
    this.closed = true;
    this.live = false;
    if (this.userFinalTimer) clearTimeout(this.userFinalTimer);
    this.flushUsage(true);
    this.finishUser();
    this.finishAssistant(false);
    const s = this.socket;
    if (s) {
      s.onclose = null;
      s.onmessage = null;
      try {
        s.close(1000, "session ended");
      } catch {
        /* ignore */
      }
    }
    this.audio?.close();
    this.socket = null;
    this.audio = null;
  }

  private send(msg: Record<string, unknown>) {
    if (this.socket?.readyState === OPEN) this.socket.send(JSON.stringify(msg));
  }

  private sendAudio(base64: string) {
    if (!this.micEnabled || !this.live || this.reconnecting) return;
    // On a line that is too slow, audio piles up here and the coach would answer later and later.
    const waiting = this.socket?.bufferedAmount ?? 0;
    if (waiting > CONGESTED_BYTES && !this.congested) {
      this.congested = true;
      this.emit({ type: "connection_unstable" });
    } else if (waiting < CLEAR_BYTES && this.congested) {
      this.congested = false;
      this.emit({ type: "connection_restored" });
    }
    if (this.congested) return;
    this.send({ realtimeInput: { audio: { data: base64, mimeType: "audio/pcm;rate=16000" } } });
  }

  private pauseAudio() {
    if (this.micEnabled && this.live && !this.reconnecting) this.send({ realtimeInput: { audioStreamEnd: true } });
  }

  private onSocketClosed(socket: LiveSocket, ev: CloseEvent) {
    if (this.closed || socket !== this.socket) return;
    if (this.resumeHandle && !this.reconnecting) {
      void this.resume();
      return;
    }
    if (this.reconnecting) return;
    if (ev.code !== 1000) {
      const err = mapCloseError(ev.code, ev.reason);
      this.emit({ type: "error", code: err.code, message: err.message, fatal: false });
    }
    this.emit({ type: "disconnected", reason: ev.code === 1000 ? "closed" : "failed" });
  }

  /** Reconnects with the latest resumption handle (Google closes Live connections after ~10 minutes). */
  private async resume() {
    const handle = this.resumeHandle;
    if (!handle || this.closed) return;
    this.reconnecting = true;
    this.emit({ type: "connection_unstable" });
    const old = this.socket;
    if (old) {
      old.onclose = null;
      old.onmessage = null;
      try {
        old.close(1000, "resuming");
      } catch {
        /* ignore */
      }
    }
    try {
      await this.open(undefined, handle);
      this.reconnecting = false;
      if (this.closed) return;
      this.emit({ type: "connection_restored" });
    } catch {
      this.reconnecting = false;
      if (this.closed) return;
      this.emit({ type: "disconnected", reason: "failed" });
    }
  }

  /** Exposed for tests: handles one parsed server message. */
  onServerMessage(msg: ServerMessage) {
    if (msg.sessionResumptionUpdate?.resumable && msg.sessionResumptionUpdate.newHandle) {
      this.resumeHandle = msg.sessionResumptionUpdate.newHandle;
    }
    if (msg.goAway && this.resumeHandle) {
      // Google will close this connection soon: move to a new one at a quiet moment.
      void this.resume();
    }
    if (msg.error?.message) {
      this.emit({ type: "error", code: "provider_error", message: msg.error.message, fatal: false });
    }
    const sc = msg.serverContent;
    if (sc) {
      if (sc.inputTranscription?.text) this.onUserText(sc.inputTranscription.text);
      if (sc.interrupted) this.onInterrupted();
      const parts = sc.modelTurn?.parts ?? [];
      for (const part of parts) {
        if (part.thought) continue;
        const data = part.inlineData?.data;
        if (data) this.onAssistantAudio(data);
      }
      if (sc.outputTranscription?.text) this.onAssistantText(sc.outputTranscription.text);
    }
    if (msg.usageMetadata) this.onUsage(msg.usageMetadata);
    if (sc?.turnComplete) this.onTurnComplete();
  }

  // ---- turn bookkeeping ---------------------------------------------------

  private nextId(role: Role) {
    this.counter += 1;
    return `${this.idPrefix}-${role === "user" ? "u" : "a"}-${this.counter}`;
  }

  private onUserText(text: string) {
    const late = this.userAnswered && this.now() - this.assistantStartedAt < LATE_TRANSCRIPT_MS;
    if (this.user && this.userAnswered && !late) this.finishUser();
    if (!this.user) {
      this.user = { id: this.nextId("user"), text: "" };
      this.userAnswered = false;
      this.emit({ type: "item_added", itemId: this.user.id, role: "user" });
      this.emit({ type: "user_speech_started", itemId: this.user.id });
    }
    this.user.text += text;
    this.emit({ type: "transcript_delta", itemId: this.user.id, role: "user", delta: text });
  }

  private ensureAssistant() {
    if (this.assistant) return;
    // Keep the learner's turn ahead of the coach's reply, even if its transcript is still on the way.
    if (this.turnIndex > 0 && !this.user) {
      this.user = { id: this.nextId("user"), text: "" };
      this.emit({ type: "item_added", itemId: this.user.id, role: "user" });
    }
    if (this.user && !this.userAnswered) {
      this.userAnswered = true;
      this.emit({ type: "user_speech_stopped", itemId: this.user.id });
    }
    this.assistant = { id: this.nextId("assistant"), text: "" };
    this.assistantStartedAt = this.now();
    this.emit({ type: "item_added", itemId: this.assistant.id, role: "assistant" });
  }

  private onAssistantAudio(data: string) {
    if (this.dropAudioUntilTurnEnd) return;
    this.ensureAssistant();
    this.audio?.play(data);
    if (!this.speaking) {
      this.speaking = true;
      this.emit({ type: "assistant_speech_started" });
    }
  }

  private onAssistantText(text: string) {
    this.ensureAssistant();
    const a = this.assistant!;
    a.text += text;
    this.emit({ type: "transcript_delta", itemId: a.id, role: "assistant", delta: text });
  }

  private onInterrupted() {
    this.audio?.stopPlayback();
    this.finishAssistant(false);
    if (this.speaking) {
      this.speaking = false;
      this.emit({ type: "assistant_speech_stopped" });
    }
  }

  private onTurnComplete() {
    this.audio?.endReply();
    this.finishAssistant(true);
    this.turnIndex += 1;
    this.dropAudioUntilTurnEnd = false;
    this.flushUsage(false);
    // Give a late input transcript a moment to arrive before saving the learner's turn.
    if (this.user) {
      const u = this.user;
      if (this.userFinalTimer) clearTimeout(this.userFinalTimer);
      this.userFinalTimer = setTimeout(() => {
        if (this.user === u) this.finishUser();
      }, LATE_TRANSCRIPT_MS);
    }
    if (this.speaking && !this.audio?.isPlaying()) this.onPlaybackDrained();
  }

  private onPlaybackDrained() {
    if (this.speaking && !this.assistant) {
      this.speaking = false;
      this.emit({ type: "assistant_speech_stopped" });
    }
  }

  private finishUser() {
    const u = this.user;
    if (!u) return;
    this.user = null;
    this.userAnswered = false;
    const text = u.text.trim();
    if (text) this.emit({ type: "transcript_final", itemId: u.id, role: "user", text, complete: true });
  }

  private finishAssistant(complete: boolean) {
    const a = this.assistant;
    if (!a) return;
    this.assistant = null;
    const text = a.text.trim();
    if (text) this.emit({ type: "transcript_final", itemId: a.id, role: "assistant", text, complete });
  }

  private onUsage(u: UsageMetadata) {
    const last = this.turnIndex - 1;
    if (!this.assistant && last >= 0 && !this.usageSent.has(last)) {
      // Reported just after turnComplete: it belongs to the turn that just ended.
      this.emitUsage(u, last);
      return;
    }
    this.usage = u; // the turn in progress; sent at turnComplete
  }

  private flushUsage(force: boolean) {
    const u = this.usage;
    if (!u) return;
    const turn = force ? this.turnIndex : this.turnIndex - 1;
    if (turn < 0 || this.usageSent.has(turn)) return;
    this.usage = null;
    this.emitUsage(u, turn);
  }

  private emitUsage(u: UsageMetadata, turn: number) {
    this.usageSent.add(turn);
    const count = (list: ModalityCount[] | undefined, modality: string) =>
      (list ?? []).filter((d) => d.modality === modality).reduce((n, d) => n + (d.tokenCount ?? 0), 0);
    const promptTotal = u.promptTokenCount ?? 0;
    const responseTotal = (u.responseTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0);
    const inAudio = count(u.promptTokensDetails, "AUDIO");
    const outAudio = count(u.responseTokensDetails, "AUDIO");
    this.emit({
      type: "usage",
      responseId: `${this.idPrefix}-turn-${turn + 1}`,
      kind: "response",
      inputAudioTokens: inAudio,
      inputTextTokens: Math.max(0, promptTotal - inAudio),
      inputCachedTokens: u.cachedContentTokenCount ?? 0,
      outputAudioTokens: outAudio,
      outputTextTokens: Math.max(0, responseTotal - outAudio),
      audioSeconds: 0,
    });
  }
}

function readMessage(data: unknown): ServerMessage | null {
  try {
    let text: string;
    if (typeof data === "string") text = data;
    else if (data instanceof ArrayBuffer || ArrayBuffer.isView(data)) text = new TextDecoder().decode(data as ArrayBuffer);
    else return null;
    return JSON.parse(text) as ServerMessage;
  } catch {
    return null;
  }
}

export function mapCloseError(code: number, reason: string): VoiceConnectError {
  const r = (reason || "").slice(0, 200);
  if (code === 1008 || /api key|token|auth|permission|unauthori[sz]ed|expired/i.test(r)) {
    return new VoiceConnectError("auth", `Gemini refused the voice connection (the session token may have expired). Please start again.${r ? ` (${r})` : ""}`);
  }
  if (/quota|exhausted|rate/i.test(r)) {
    return new VoiceConnectError("rate_limited", "Gemini quota or rate limit reached. Wait a moment, or check your usage in Google AI Studio.");
  }
  if (code === 1011 || code === 1013) return new VoiceConnectError("provider_unavailable", "Gemini's voice service is temporarily unavailable.");
  return new VoiceConnectError("connect_failed", `The Gemini voice connection closed (${code}).${r ? ` ${r}` : ""}`);
}
