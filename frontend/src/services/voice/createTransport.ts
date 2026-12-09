import { GeminiLiveTransport } from "./gemini/geminiLiveTransport";
import { OpenAIWebRTCTransport } from "./openaiWebrtcTransport";
import { VoiceConnectError, type VoiceTransport } from "./types";

/** Picks the transport implementation named by the backend for this session. */
export function createTransport(transport: string): VoiceTransport {
  switch (transport) {
    case "openai-webrtc":
      return new OpenAIWebRTCTransport();
    case "gemini-live-ws":
      return new GeminiLiveTransport();
    default:
      throw new VoiceConnectError("unsupported_transport", `Voice transport "${transport}" is not supported by this app version.`);
  }
}
