/**
 * OpenAI Realtime over WebRTC.
 *
 * Audio flows browser <-> OpenAI directly. The browser only holds a short-lived
 * client secret (ek_...) minted by our backend; the coach instructions are
 * locked into that secret server-side.
 */
import { isSlow } from "@/lib/connection";
import { VoiceConnectError, type ConnectOptions, type Role, type VoiceEvent, type VoiceTransport } from "./types";

type Listener = (event: VoiceEvent) => void;

// Server events we use. See https://developers.openai.com/api/reference/resources/realtime/server-events
interface ServerEvent {
  type: string;
  [key: string]: unknown;
}

interface ResponseOutputItem {
  id?: string;
  type?: string;
  role?: string;
  content?: { type?: string; transcript?: string; text?: string }[];
}

const UNSTABLE_GRACE_MS = 10_000;

export class OpenAIWebRTCTransport implements VoiceTransport {
  private pc: RTCPeerConnection | null = null;
  private dc: RTCDataChannel | null = null;
  private micTrack: MediaStreamTrack | null = null;
  private audioEl: HTMLAudioElement | null = null;
  private listeners = new Set<Listener>();
  private closed = false;
  private announcedConnected = false;
  private unstableTimer: ReturnType<typeof setTimeout> | null = null;
  private responseActive = false;
  private createPeerConnection: () => RTCPeerConnection;
  private fetchImpl: typeof fetch;

  constructor(deps?: { createPeerConnection?: () => RTCPeerConnection; fetchImpl?: typeof fetch }) {
    this.createPeerConnection =
      deps?.createPeerConnection ??
      (() => {
        if (typeof RTCPeerConnection === "undefined") {
          throw new VoiceConnectError("webrtc_unsupported", "This browser does not support WebRTC voice connections.");
        }
        return new RTCPeerConnection();
      });
    this.fetchImpl = deps?.fetchImpl ?? ((...args) => fetch(...args));
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(event: VoiceEvent) {
    for (const l of this.listeners) l(event);
  }

  async connect({ connection, micStream, audioElement, signal }: ConnectOptions): Promise<void> {
    const pc = this.createPeerConnection();
    this.pc = pc;
    this.audioEl = audioElement;

    pc.ontrack = (e) => {
      audioElement.srcObject = e.streams[0] ?? new MediaStream([e.track]);
      void audioElement.play?.()?.catch(() => {
        /* autoplay is allowed after the user's click; ignore otherwise */
      });
    };
    pc.onconnectionstatechange = () => this.onConnectionState(pc.connectionState);

    const [track] = micStream.getAudioTracks();
    if (!track) throw new VoiceConnectError("mic_missing", "No microphone audio track is available.");
    this.micTrack = track;
    const sender = pc.addTrack(track, micStream);
    const maxBitrate = isSlow() ? 20_000 : 32_000;

    const dc = pc.createDataChannel("oai-events");
    this.dc = dc;
    dc.onmessage = (e) => this.onServerMessage(e.data);
    const opened = new Promise<void>((resolve, reject) => {
      dc.onopen = () => resolve();
      dc.onerror = () => reject(new VoiceConnectError("datachannel_failed", "The voice data channel failed to open."));
    });
    dc.onclose = () => {
      if (!this.closed && this.announcedConnected) this.emit({ type: "disconnected", reason: "failed" });
    };

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    // What we ask the other side to send: speech needs no more than this.
    const offerSdp = tuneOpus(offer.sdp ?? "", maxBitrate);

    let response: Response;
    try {
      response = await this.fetchImpl(connection.connect_url, {
        method: "POST",
        body: offerSdp,
        headers: { Authorization: `Bearer ${connection.client_secret}`, "Content-Type": "application/sdp" },
        signal,
      });
    } catch (err) {
      if ((err as Error).name === "AbortError") throw new VoiceConnectError("aborted", "Connection was cancelled.");
      throw new VoiceConnectError("network_error", "Could not reach OpenAI. Check your internet connection.");
    }
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw mapConnectError(response.status, detail);
    }
    const answer = await response.text();
    if (this.closed) throw new VoiceConnectError("aborted", "Connection was cancelled.");
    // The answer decides how our own microphone audio is encoded.
    await pc.setRemoteDescription({ type: "answer", sdp: tuneOpus(answer, maxBitrate) });
    await prioritise(sender, maxBitrate);

    await withTimeout(opened, 15_000, () => new VoiceConnectError("connect_timeout", "Timed out connecting to the voice service."));
    if (this.closed) throw new VoiceConnectError("aborted", "Connection was cancelled.");
    this.announcedConnected = true;
    this.emit({ type: "connected" });
    // The coach opens the conversation (its instructions say how).
    this.send({ type: "response.create" });
  }

  setMicEnabled(enabled: boolean) {
    if (this.micTrack) this.micTrack.enabled = enabled;
  }

  requestResponse(cue: string) {
    if (this.responseActive) return;
    this.send({ type: "conversation.item.create", item: { type: "message", role: "system", content: [{ type: "input_text", text: cue }] } });
    this.send({ type: "response.create" });
  }

  interruptAssistant() {
    if (this.responseActive) this.send({ type: "response.cancel" });
    // WebRTC only: drop audio already buffered for playback.
    this.send({ type: "output_audio_buffer.clear" });
  }

  disconnect({ keepMic = false }: { keepMic?: boolean } = {}) {
    if (this.closed) return;
    this.closed = true;
    if (this.unstableTimer) clearTimeout(this.unstableTimer);
    try {
      this.dc?.close();
    } catch {
      /* already closed */
    }
    if (this.pc) {
      if (!keepMic) for (const sender of this.pc.getSenders()) sender.track?.stop();
      this.pc.ontrack = null;
      this.pc.onconnectionstatechange = null;
      this.pc.close();
    }
    if (!keepMic) this.micTrack?.stop();
    if (this.audioEl) {
      this.audioEl.pause?.();
      this.audioEl.srcObject = null;
    }
    this.pc = null;
    this.dc = null;
    this.micTrack = null;
  }

  private send(event: Record<string, unknown>) {
    if (this.dc?.readyState === "open") this.dc.send(JSON.stringify(event));
  }

  private onConnectionState(state: RTCPeerConnectionState) {
    if (this.closed) return;
    if (state === "disconnected") {
      this.emit({ type: "connection_unstable" });
      if (!this.unstableTimer) {
        this.unstableTimer = setTimeout(() => {
          this.unstableTimer = null;
          if (!this.closed && this.pc?.connectionState !== "connected") this.emit({ type: "disconnected", reason: "failed" });
        }, UNSTABLE_GRACE_MS);
      }
    } else if (state === "connected") {
      if (this.unstableTimer) {
        clearTimeout(this.unstableTimer);
        this.unstableTimer = null;
        this.emit({ type: "connection_restored" });
      }
    } else if (state === "failed") {
      this.emit({ type: "disconnected", reason: "failed" });
    } else if (state === "closed") {
      this.emit({ type: "disconnected", reason: "closed" });
    }
  }

  /** Exposed for tests: handles one raw data-channel message. */
  onServerMessage(raw: unknown) {
    let ev: ServerEvent;
    try {
      ev = JSON.parse(String(raw));
    } catch {
      return;
    }
    for (const out of translateServerEvent(ev)) {
      if (out.type === "assistant_speech_started") this.responseActive = true;
      this.emit(out);
    }
    if (ev.type === "response.created") this.responseActive = true;
    if (ev.type === "response.done") this.responseActive = false;
  }
}

/**
 * Adds two Opus settings to a session description: a bitrate cap that is plenty for speech, and error correction,
 * which rebuilds lost packets from the next one. Other lines stay as they are.
 */
export function tuneOpus(sdp: string, maxBitrate: number): string {
  const type = /^a=rtpmap:(\d+) opus\/48000/im.exec(sdp)?.[1];
  if (!type) return sdp;
  const wanted = `maxaveragebitrate=${maxBitrate};useinbandfec=1`;
  const line = new RegExp(`^(a=fmtp:${type} )(.*?)(\\r?)$`, "m");
  if (!line.test(sdp)) return sdp.replace(new RegExp(`^(a=rtpmap:${type} .*?)(\\r?\\n|$)`, "m"), `$1\r\na=fmtp:${type} ${wanted}$2`);
  return sdp.replace(line, (_all, start: string, params: string, end: string) => {
    const others = params.split(";").filter((p) => p.trim() && !/^\s*(maxaveragebitrate|useinbandfec)=/.test(p));
    return `${start}${[...others, wanted].join(";")}${end}`;
  });
}

/** Voice goes before everything else this page sends. Not supported everywhere, and never essential. */
async function prioritise(sender: RTCRtpSender | undefined, maxBitrate: number) {
  try {
    const params = sender?.getParameters?.();
    if (!sender || !params?.encodings?.length) return;
    Object.assign(params.encodings[0], { maxBitrate, priority: "high", networkPriority: "high" });
    await sender.setParameters(params);
  } catch {
    /* keep the browser's defaults */
  }
}

/** Pure mapping from OpenAI Realtime server events to normalized voice events. */
export function translateServerEvent(ev: ServerEvent): VoiceEvent[] {
  switch (ev.type) {
    case "input_audio_buffer.speech_started":
      return [{ type: "user_speech_started", itemId: optStr(ev.item_id), audioMs: optNum(ev.audio_start_ms) }];
    case "input_audio_buffer.speech_stopped":
      return [{ type: "user_speech_stopped", itemId: optStr(ev.item_id), audioMs: optNum(ev.audio_end_ms) }];
    case "output_audio_buffer.started":
      return [{ type: "assistant_speech_started" }];
    case "output_audio_buffer.stopped":
    case "output_audio_buffer.cleared":
      return [{ type: "assistant_speech_stopped" }];
    case "conversation.item.added": {
      const item = ev.item as { id?: string; type?: string; role?: string } | undefined;
      if (item?.id && item.type === "message" && (item.role === "user" || item.role === "assistant")) {
        return [{ type: "item_added", itemId: item.id, role: item.role }];
      }
      return [];
    }
    case "conversation.item.input_audio_transcription.delta":
      return [{ type: "transcript_delta", itemId: String(ev.item_id), role: "user", delta: String(ev.delta ?? "") }];
    case "conversation.item.input_audio_transcription.completed": {
      const out: VoiceEvent[] = [
        { type: "transcript_final", itemId: String(ev.item_id), role: "user", text: String(ev.transcript ?? ""), complete: true },
      ];
      const usage = ev.usage as
        | { type?: string; seconds?: number; input_tokens?: number; output_tokens?: number; input_token_details?: { audio_tokens?: number; text_tokens?: number } }
        | undefined;
      if (usage) {
        out.push({
          type: "usage",
          responseId: `transcription:${ev.item_id}`,
          kind: "transcription",
          inputTextTokens: usage.input_token_details?.text_tokens ?? 0,
          inputAudioTokens: usage.input_token_details?.audio_tokens ?? usage.input_tokens ?? 0,
          inputCachedTokens: 0,
          outputTextTokens: usage.output_tokens ?? 0,
          outputAudioTokens: 0,
          audioSeconds: usage.type === "duration" ? usage.seconds ?? 0 : 0,
        });
      }
      return out;
    }
    case "conversation.item.input_audio_transcription.failed":
      return [
        {
          type: "error",
          code: "transcription_failed",
          message: "Part of what you said couldn't be transcribed. The coach still heard you.",
          fatal: false,
        },
      ];
    case "response.output_audio_transcript.delta":
      return [{ type: "transcript_delta", itemId: String(ev.item_id), role: "assistant", delta: String(ev.delta ?? "") }];
    case "response.output_audio_transcript.done":
      return [
        { type: "transcript_final", itemId: String(ev.item_id), role: "assistant", text: String(ev.transcript ?? ""), complete: true },
      ];
    case "response.done": {
      const response = ev.response as
        | {
            id?: string;
            status?: string;
            output?: ResponseOutputItem[];
            usage?: {
              input_tokens?: number;
              output_tokens?: number;
              input_token_details?: { text_tokens?: number; audio_tokens?: number; cached_tokens?: number };
              output_token_details?: { text_tokens?: number; audio_tokens?: number };
            };
          }
        | undefined;
      if (!response) return [];
      const out: VoiceEvent[] = [];
      const complete = response.status === "completed";
      // Cancelled/incomplete replies (e.g. the learner interrupted) may never get a
      // transcript "done" event; keep what was actually said, flagged incomplete.
      for (const item of response.output ?? []) {
        if (item.type !== "message" || item.role !== "assistant" || !item.id) continue;
        const text = (item.content ?? []).map((c) => c.transcript ?? c.text ?? "").join("").trim();
        if (text) out.push({ type: "transcript_final", itemId: item.id, role: "assistant" as Role, text, complete });
      }
      if (response.usage && response.id) {
        const u = response.usage;
        out.push({
          type: "usage",
          responseId: response.id,
          kind: "response",
          inputTextTokens: u.input_token_details?.text_tokens ?? 0,
          inputAudioTokens: u.input_token_details?.audio_tokens ?? 0,
          inputCachedTokens: u.input_token_details?.cached_tokens ?? 0,
          outputTextTokens: u.output_token_details?.text_tokens ?? 0,
          outputAudioTokens: u.output_token_details?.audio_tokens ?? 0,
          audioSeconds: 0,
        });
      }
      if (response.status === "failed") {
        out.push({ type: "error", code: "response_failed", message: "The coach's reply failed. Try speaking again.", fatal: false });
      }
      return out;
    }
    case "error": {
      const err = (ev.error ?? {}) as { code?: string; message?: string; type?: string };
      // Cancelling when nothing is playing is harmless.
      if (err.code === "response_cancel_not_active") return [];
      const fatal = err.type === "invalid_request_error" && /session|expired|authentication/i.test(err.message ?? "");
      return [{ type: "error", code: err.code ?? "provider_error", message: err.message ?? "The voice service reported an error.", fatal }];
    }
    default:
      return [];
  }
}

function mapConnectError(status: number, detail: string): VoiceConnectError {
  if (status === 401 || status === 403) {
    return new VoiceConnectError("auth", "OpenAI refused the voice connection (the session key may have expired). Please start again.");
  }
  if (status === 429) {
    return new VoiceConnectError("rate_limited", "OpenAI rate limit or quota reached. Wait a moment, or check your OpenAI billing.");
  }
  if (status >= 500) return new VoiceConnectError("provider_unavailable", "OpenAI's voice service is temporarily unavailable.");
  return new VoiceConnectError("connect_failed", `Could not start the voice connection (${status}). ${detail.slice(0, 200)}`.trim());
}

function withTimeout<T>(p: Promise<T>, ms: number, onTimeout: () => Error): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(onTimeout()), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

function optStr(v: unknown): string | undefined {
  return typeof v === "string" && v ? v : undefined;
}

function optNum(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}
