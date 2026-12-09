import { encodeWav } from "@/services/voice/gemini/pcm";

const TARGET_RATE = 16000;

/**
 * Converts a browser recording (webm/ogg/mp4) to 16 kHz mono WAV, which every
 * provider accepts (Gemini doesn't take webm). Returns the original clip if the
 * browser can't decode it.
 */
export async function toWav(blob: Blob): Promise<Blob> {
  const Offline = typeof window !== "undefined" ? window.OfflineAudioContext : undefined;
  const Ctx = typeof window !== "undefined" ? window.AudioContext : undefined;
  if (!Offline || !Ctx || blob.type === "audio/wav") return blob;
  let ctx: AudioContext | null = null;
  try {
    ctx = new Ctx();
    const decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
    const length = Math.max(1, Math.ceil(decoded.duration * TARGET_RATE));
    const offline = new Offline(1, length, TARGET_RATE);
    const src = offline.createBufferSource();
    src.buffer = decoded;
    src.connect(offline.destination);
    src.start();
    const rendered = await offline.startRendering();
    return encodeWav(rendered.getChannelData(0), TARGET_RATE);
  } catch {
    return blob;
  } finally {
    void ctx?.close().catch(() => {});
  }
}
