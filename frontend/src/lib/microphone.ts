/**
 * Automatic noise reduction. Exactly one stage is used per recording, because two in a row clip quiet or
 * accented syllables:
 * - OpenAI voice sessions: OpenAI's own filter, tuned for a headset or a laptop microphone.
 * - Gemini voice sessions and short practice recordings: the browser's filter (those services have none).
 */
import type { UserSettings } from "@/types/api";

export type MicrophoneKind = "headset" | "laptop";

const HEADSET = /head(set|phone)|ear(phone|bud|pod)|air ?pods|\bbuds|hands-?free|\bBH-|jabra|plantronics|\bpoly\b|wh-\d|wf-\d/i;

/** What the connected microphone is, judged by its name. Undefined when the browser doesn't tell. */
export function microphoneKind(stream: MediaStream): MicrophoneKind | undefined {
  const label = stream.getAudioTracks()[0]?.label;
  if (!label) return undefined;
  return HEADSET.test(label) ? "headset" : "laptop";
}

export function browserReducesNoise(setting: UserSettings["mic_type"], provider: string): boolean {
  if (setting === "off") return true; // "Browser noise suppression" chosen in Settings
  return provider === "gemini" && setting !== "headset";
}

export function audioConstraints(noiseSuppression: boolean): MediaTrackConstraints {
  return { echoCancellation: true, noiseSuppression, autoGainControl: true, channelCount: 1 };
}
