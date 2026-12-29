/**
 * Web Audio plumbing for Gemini Live: microphone -> 16 kHz PCM chunks, and
 * gap-free scheduled playback of the coach's 24 kHz PCM audio.
 */
import { INPUT_RATE, OUTPUT_RATE, Resampler, base64ToBytes, bytesToBase64, floatToPcm16, pcm16ToFloat } from "./pcm";
import { PlaybackBuffer } from "./playbackBuffer";
import { SpeechGate } from "./speechGate";
import { isSlow } from "@/lib/connection";

export interface LiveAudioIO {
  /**
   * Starts the microphone. `onChunk` gets base64 16 kHz PCM16 in pieces of about 40 ms while someone speaks;
   * `onPause` is called when they stop, and nothing is sent until they speak again.
   */
  startCapture(stream: MediaStream, onChunk: (base64: string) => void, onPause: () => void): Promise<void>;
  /** Queues one chunk of base64 24 kHz PCM16 for playback. */
  play(base64: string): void;
  /** Drops everything queued or playing (barge-in, pause). */
  stopPlayback(): void;
  /** True while coach audio is still playing or queued. */
  isPlaying(): boolean;
  /** All audio of the current reply has arrived. */
  endReply(): void;
  /** Called once the playback queue becomes empty. */
  onDrained(cb: () => void): void;
  close(): void;
}

const WORKLET = `
class PcmCapture extends AudioWorkletProcessor {
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch && ch.length) this.port.postMessage(ch.slice(0));
    return true;
  }
}
registerProcessor("pcm-capture", PcmCapture);
`;

const CHUNK_SAMPLES = Math.round(INPUT_RATE * 0.04);

export class WebAudioLiveIO implements LiveAudioIO {
  private inCtx: AudioContext | null = null;
  private outCtx: AudioContext | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private node: AudioWorkletNode | null = null;
  private pending: Float32Array[] = [];
  private pendingLen = 0;
  private readonly buffer = new PlaybackBuffer(isSlow());
  private playing = new Set<AudioBufferSourceNode>();
  private drained: (() => void) | null = null;

  async startCapture(stream: MediaStream, onChunk: (base64: string) => void, onPause: () => void): Promise<void> {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx || typeof AudioWorkletNode === "undefined") throw new Error("This browser does not support the Web Audio features needed for Gemini voice.");
    const ctx = new Ctx();
    this.inCtx = ctx;
    this.outCtx = new Ctx();
    await Promise.all([ctx.resume(), this.outCtx.resume()]);
    const url = URL.createObjectURL(new Blob([WORKLET], { type: "application/javascript" }));
    try {
      await ctx.audioWorklet.addModule(url);
    } finally {
      URL.revokeObjectURL(url);
    }
    const resampler = new Resampler(ctx.sampleRate, INPUT_RATE);
    const gate = new SpeechGate(INPUT_RATE);
    this.source = ctx.createMediaStreamSource(stream);
    // Removes rumble (desk, fan, traffic) that lies below any voice.
    this.filter = ctx.createBiquadFilter();
    this.filter.type = "highpass";
    this.filter.frequency.value = 80;
    this.node = new AudioWorkletNode(ctx, "pcm-capture");
    this.node.port.onmessage = (e: MessageEvent<Float32Array>) => {
      const out = resampler.process(e.data);
      this.pending.push(out);
      this.pendingLen += out.length;
      if (this.pendingLen >= CHUNK_SAMPLES) {
        const merged = new Float32Array(this.pendingLen);
        let o = 0;
        for (const p of this.pending) {
          merged.set(p, o);
          o += p.length;
        }
        this.pending = [];
        this.pendingLen = 0;
        const { send, ended } = gate.push(merged);
        for (const piece of send) onChunk(bytesToBase64(floatToPcm16(piece)));
        if (ended) onPause();
      }
    };
    this.source.connect(this.filter).connect(this.node);
    // The worklet must be connected to run in some browsers; it outputs silence.
    const mute = ctx.createGain();
    mute.gain.value = 0;
    this.node.connect(mute).connect(ctx.destination);
  }

  play(base64: string): void {
    const ctx = this.outCtx;
    if (!ctx) return;
    const samples = pcm16ToFloat(base64ToBytes(base64));
    if (!samples.length) return;
    const buffer = ctx.createBuffer(1, samples.length, OUTPUT_RATE);
    buffer.getChannelData(0).set(samples);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(ctx.destination);
    src.start(this.buffer.schedule(ctx.currentTime, buffer.duration));
    this.playing.add(src);
    src.onended = () => {
      this.playing.delete(src);
      if (this.playing.size === 0) this.drained?.();
    };
  }

  stopPlayback(): void {
    for (const src of this.playing) {
      src.onended = null;
      try {
        src.stop();
      } catch {
        /* not started */
      }
    }
    this.playing.clear();
    this.buffer.endReply();
  }

  endReply(): void {
    this.buffer.endReply();
  }

  isPlaying(): boolean {
    return this.playing.size > 0;
  }

  onDrained(cb: () => void): void {
    this.drained = cb;
  }

  close(): void {
    this.stopPlayback();
    this.node?.port.close();
    this.node?.disconnect();
    this.filter?.disconnect();
    this.source?.disconnect();
    void this.inCtx?.close().catch(() => {});
    void this.outCtx?.close().catch(() => {});
    this.inCtx = this.outCtx = null;
    this.node = null;
    this.filter = null;
    this.source = null;
  }
}
