import { useCallback, useEffect, useRef, useState } from "react";

export type CameraStatus =
  | "idle"
  | "requesting"
  | "live"
  | "stopped"
  | "denied"
  | "no_camera"
  | "busy"
  | "unsupported"
  | "insecure"
  | "ended"
  | "error";

export const CAMERA_MESSAGES: Record<Exclude<CameraStatus, "idle" | "requesting" | "live" | "stopped">, { title: string; body: string }> = {
  denied: {
    title: "Camera permission was blocked",
    body: "Click the camera icon in the address bar (or Site settings), allow the camera for this site, then press Start again.",
  },
  no_camera: { title: "No camera found", body: "Connect a webcam or check that your laptop camera is enabled, then try again." },
  busy: {
    title: "The camera is in use",
    body: "Another app (for example Teams, Zoom or another browser tab) is using the camera. Close it and try again.",
  },
  unsupported: { title: "Camera not supported in this browser", body: "Use a recent version of Chrome, Edge, Firefox or Safari." },
  insecure: { title: "Camera needs a secure address", body: "Open the app at http://localhost or over HTTPS to use the camera." },
  ended: { title: "The camera disconnected", body: "The camera stopped sending video (unplugged or turned off). Reconnect it and start again." },
  error: { title: "Couldn't start the camera", body: "Something went wrong while opening the camera. Please try again." },
};

function classify(err: unknown): CameraStatus {
  const name = (err as { name?: string })?.name ?? "";
  if (name === "NotAllowedError" || name === "SecurityError" || name === "PermissionDeniedError") return "denied";
  if (name === "NotFoundError" || name === "OverconstrainedError" || name === "DevicesNotFoundError") return "no_camera";
  if (name === "NotReadableError" || name === "TrackStartError" || name === "AbortError") return "busy";
  return "error";
}

/**
 * Opens the webcam (video only, no microphone) and guarantees the tracks are
 * stopped on every exit: stop(), unmount, or the track ending by itself.
 */
export function useCamera() {
  const [status, setStatus] = useState<CameraStatus>("idle");
  const [stream, setStream] = useState<MediaStream | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const requestId = useRef(0);

  const release = useCallback(() => {
    const s = streamRef.current;
    streamRef.current = null;
    s?.getTracks().forEach((t) => {
      t.onended = null;
      t.stop();
    });
    setStream(null);
  }, []);

  const start = useCallback(async (): Promise<MediaStream | null> => {
    if (typeof window !== "undefined" && window.isSecureContext === false) {
      setStatus("insecure");
      return null;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setStatus("unsupported");
      return null;
    }
    release();
    const id = ++requestId.current;
    setStatus("requesting");
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user", frameRate: { ideal: 30 } },
        audio: false,
      });
      if (id !== requestId.current) {
        // stop() was called (or the page left) while the permission prompt was open.
        s.getTracks().forEach((t) => t.stop());
        return null;
      }
      streamRef.current = s;
      s.getVideoTracks().forEach((t) => {
        t.onended = () => {
          if (streamRef.current === s) {
            release();
            setStatus("ended");
          }
        };
      });
      setStream(s);
      setStatus("live");
      return s;
    } catch (err) {
      if (id === requestId.current) setStatus(classify(err));
      return null;
    }
  }, [release]);

  const stop = useCallback(() => {
    requestId.current += 1;
    const wasActive = streamRef.current !== null;
    release();
    setStatus((s) => (wasActive || s === "requesting" ? "stopped" : s));
  }, [release]);

  useEffect(
    () => () => {
      requestId.current += 1;
      release();
    },
    [release],
  );

  return { status, stream, start, stop };
}
