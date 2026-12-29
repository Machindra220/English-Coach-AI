import { describe, expect, it } from "vitest";
import { PlaybackBuffer } from "./playbackBuffer";
import { SpeechGate } from "./speechGate";

const RATE = 16000;
const CHUNK = RATE * 0.04;
let seed = 1;
const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
/** 40 ms of noise with the given loudness (RMS). */
const sound = (level: number) => Float32Array.from({ length: CHUNK }, () => random() * level * Math.sqrt(3));

/** Speech dips to the background between syllables. */
function talk(gate: SpeechGate, voice: number, background: number, seconds: number) {
  let sent = 0;
  let ended = 0;
  for (let i = 0; i < seconds * 25; i++) {
    const r = gate.push(sound(i % 6 === 5 ? background : voice));
    sent += r.send.length * 0.04;
    ended += Number(r.ended);
  }
  return { sent, ended };
}

function run(gate: SpeechGate, level: number, seconds: number) {
  let sent = 0;
  let ended = 0;
  for (let i = 0; i < seconds * 25; i++) {
    const r = gate.push(sound(level));
    sent += r.send.length * 0.04;
    ended += Number(r.ended);
  }
  return { sent, ended };
}

describe("SpeechGate", () => {
  it.each([
    ["a quiet room", 0.0005, 0.02],
    ["a fan", 0.004, 0.03],
    ["a quiet voice", 0.0008, 0.005],
  ])("%s: sends speech with a lead-in, then the pause, then nothing", (_name, background, voice) => {
    const gate = new SpeechGate(RATE);
    run(gate, background, 4); // settles on the background
    expect(run(gate, background, 5).sent).toBe(0);
    const first = gate.push(sound(voice));
    expect(first.send.length).toBeGreaterThanOrEqual(12); // about half a second before the first word
    expect(talk(gate, voice, background, 8).sent).toBeCloseTo(8, 1);
    const after = run(gate, background, 10);
    expect(after.sent).toBeGreaterThan(1.4); // long enough for Gemini to notice the end of the turn (0.9 s)
    expect(after.sent).toBeLessThan(1.8);
    expect(after.ended).toBe(1);
  });

  it("keeps a long answer open and never cuts short thinking pauses", () => {
    const gate = new SpeechGate(RATE);
    run(gate, 0.001, 3);
    for (let i = 0; i < 20; i++) {
      expect(talk(gate, 0.03, 0.001, 6)).toMatchObject({ ended: 0 });
      expect(run(gate, 0.001, 1)).toMatchObject({ ended: 0 });
    }
  });

  it("stays open when the room is too noisy to tell", () => {
    const gate = new SpeechGate(RATE);
    run(gate, 0.06, 30);
    expect(run(gate, 0.06, 5).sent).toBeCloseTo(5, 1);
  });
});

describe("PlaybackBuffer", () => {
  it("plays at once on a good connection, without gaps", () => {
    const b = new PlaybackBuffer();
    expect(b.schedule(10, 0.1)).toBeCloseTo(10.03);
    expect(b.schedule(10.05, 0.1)).toBeCloseTo(10.13);
  });

  it("waits longer after audio arrived late, and recovers after smooth replies", () => {
    const b = new PlaybackBuffer();
    b.schedule(0, 0.1);
    expect(b.schedule(1, 0.1)).toBeCloseTo(1.18); // 0.15 s more head start
    expect(b.schedule(3, 0.1)).toBeCloseTo(3.33);
    b.endReply();
    for (let i = 0; i < 20; i++) {
      b.schedule(10 + i, 0.1);
      b.endReply();
    }
    expect(b.schedule(100, 0.1)).toBeLessThan(100.05);
  });

  it("starts with a head start on a slow connection", () => {
    expect(new PlaybackBuffer(true).schedule(0, 0.1)).toBeCloseTo(0.3);
  });
});
