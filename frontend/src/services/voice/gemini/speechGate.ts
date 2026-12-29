/**
 * Decides which microphone audio is worth sending. Gemini gets raw audio (about 340 kbit/s), so background noise
 * and silence cost as much bandwidth as speech.
 *
 * The gate follows the background noise level, opens when someone speaks, and closes after a pause that is long
 * enough for Gemini to notice the end of the turn first. The moment before the first word is sent as well, so
 * nothing is cut off. In a very noisy room speech and noise can't be told apart by loudness: then it stays open.
 */
export interface GateResult {
  /** Audio to send now, oldest first. */
  send: Float32Array[];
  /** True once when the speaker has stopped: tell Gemini that the stream pauses. */
  ended: boolean;
}

/** Longer than the 900 ms of silence that ends a turn (backend: silenceDurationMs). */
const HOLD_MS = 1600;
const LEAD_IN_MS = 480;
/** Speech is at least this much louder than the background... */
const RATIO = 2.5;
/** ...and never quieter than this (about -53 dB). */
const QUIETEST_SPEECH = 0.0022;
const TOO_NOISY = 0.03;
/** Speech always has short dips between syllables, so the quietest moment of the last seconds is the background. */
const BACKGROUND_MS = 3000;

export class SpeechGate {
  private levels: number[] = [];
  private leadIn: Float32Array[] = [];
  private leadInMs = 0;
  private quietMs = 0;
  private open = false;
  private readonly rate: number;

  constructor(rate: number) {
    this.rate = rate;
  }

  push(chunk: Float32Array): GateResult {
    const ms = (chunk.length / this.rate) * 1000;
    const level = rms(chunk);
    this.levels.push(level);
    if (this.levels.length > BACKGROUND_MS / ms) this.levels.shift();
    const background = Math.min(...this.levels);
    const speech = level > Math.max(QUIETEST_SPEECH, background * RATIO) || background > TOO_NOISY;

    if (speech) {
      const send = [...this.leadIn, chunk];
      this.leadIn = [];
      this.leadInMs = 0;
      this.quietMs = 0;
      this.open = true;
      return { send, ended: false };
    }
    if (this.open) {
      this.quietMs += ms;
      if (this.quietMs < HOLD_MS) return { send: [chunk], ended: false };
      this.open = false;
      this.keep(chunk, ms);
      return { send: [], ended: true };
    }
    this.keep(chunk, ms);
    return { send: [], ended: false };
  }

  private keep(chunk: Float32Array, ms: number) {
    this.leadIn.push(chunk);
    this.leadInMs += ms;
    while (this.leadInMs - ms >= LEAD_IN_MS) {
      this.leadIn.shift();
      this.leadInMs -= ms;
    }
  }
}

function rms(chunk: Float32Array): number {
  let sum = 0;
  for (const s of chunk) sum += s * s;
  return Math.sqrt(sum / (chunk.length || 1));
}
