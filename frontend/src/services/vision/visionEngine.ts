/**
 * Runs MediaPipe Pose, Face and Hand Landmarker on the live video, entirely in
 * the browser. Frames are read straight from the <video> element and never
 * copied, stored or sent anywhere.
 */
import type { FaceLandmarker, HandLandmarker, PoseLandmarker } from "@mediapipe/tasks-vision";
import { VISION_CONFIG as C } from "./config";
import type { FrameObservation, Point } from "./types";

export type Delegate = "GPU" | "CPU";

export class VisionAssetsMissingError extends Error {
  missing: string[];
  constructor(missing: string[]) {
    super(`Body-language model files are missing: ${missing.join(", ")}`);
    this.missing = missing;
    this.name = "VisionAssetsMissingError";
  }
}

export const REQUIRED_ASSETS = [
  "wasm/vision_wasm_internal.js",
  "wasm/vision_wasm_internal.wasm",
  C.models.pose,
  C.models.face,
  C.models.hands,
];

/** Checks that `npm run vision:setup` has been run. */
export async function findMissingAssets(base: string = C.assetsBase): Promise<string[]> {
  const results = await Promise.all(
    REQUIRED_ASSETS.map(async (path) => {
      try {
        const res = await fetch(`${base}/${path}`, { method: "HEAD", cache: "no-store" });
        // Vite's dev server answers unknown paths with index.html (200, text/html).
        const type = res.headers.get("content-type") ?? "";
        return res.ok && !type.includes("text/html") ? null : path;
      } catch {
        return path;
      }
    }),
  );
  return results.filter((p): p is string => p !== null);
}

interface Latest<T> {
  value: T | null;
  t: number;
}

export interface EngineOptions {
  hands: boolean;
  base?: string;
}

export class VisionEngine {
  private frame = 0;
  private avgMs = 0;
  private handsEvery: number = C.handsEvery;
  private lastTs = 0;
  private lastBrightnessAt = -Infinity;
  private brightnessCanvas: HTMLCanvasElement | null = null;
  private face: Latest<Point[]> = { value: null, t: -Infinity };
  private pose: Latest<Point[]> = { value: null, t: -Infinity };
  private hands: Latest<Point[][]> = { value: null, t: -Infinity };
  private brightness: number | undefined;
  /** Hands are paused automatically if the computer is too slow. */
  handsPaused = false;
  closed = false;

  private poseLm: PoseLandmarker;
  private faceLm: FaceLandmarker;
  private handLm: HandLandmarker | null;
  readonly delegate: Delegate;

  private constructor(poseLm: PoseLandmarker, faceLm: FaceLandmarker, handLm: HandLandmarker | null, delegate: Delegate) {
    this.poseLm = poseLm;
    this.faceLm = faceLm;
    this.handLm = handLm;
    this.delegate = delegate;
  }

  get handsRunning() {
    return !!this.handLm && !this.handsPaused;
  }

  get averageFrameMs() {
    return this.avgMs;
  }

  static async create(opts: EngineOptions): Promise<VisionEngine> {
    const base = opts.base ?? C.assetsBase;
    const missing = await findMissingAssets(base);
    if (missing.length) throw new VisionAssetsMissingError(missing);

    const vision = await import("@mediapipe/tasks-vision");
    const fileset = await vision.FilesetResolver.forVisionTasks(`${base}/wasm`);

    const build = async (delegate: Delegate) => {
      const common = { delegate } as const;
      const pose = await vision.PoseLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: `${base}/${C.models.pose}`, ...common },
        runningMode: "VIDEO",
        numPoses: 1,
        minPoseDetectionConfidence: 0.5,
        minPosePresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
      });
      const face = await vision.FaceLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: `${base}/${C.models.face}`, ...common },
        runningMode: "VIDEO",
        numFaces: 1,
        // Expressions are deliberately off: the coach never reads emotions.
        outputFaceBlendshapes: false,
        outputFacialTransformationMatrixes: false,
      });
      const hands = opts.hands
        ? await vision.HandLandmarker.createFromOptions(fileset, {
            baseOptions: { modelAssetPath: `${base}/${C.models.hands}`, ...common },
            runningMode: "VIDEO",
            numHands: 2,
            minHandDetectionConfidence: 0.6,
            minHandPresenceConfidence: 0.6,
          })
        : null;
      return new VisionEngine(pose, face, hands, delegate);
    };

    try {
      return await build("GPU");
    } catch (gpuError) {
      console.warn("[presentation] GPU delegate unavailable, using CPU", gpuError);
      return await build("CPU");
    }
  }

  /** Analyse the current video frame. Each model runs on its own schedule. */
  process(video: HTMLVideoElement, now: number = performance.now()): FrameObservation | null {
    if (this.closed || video.readyState < 2 || !video.videoWidth) return null;
    // MediaPipe requires strictly increasing timestamps.
    const ts = Math.max(now, this.lastTs + 1);
    this.lastTs = ts;
    const started = performance.now();
    this.frame += 1;

    const pose = this.poseLm.detectForVideo(video, ts);
    this.pose = { value: (pose.landmarks[0] as Point[] | undefined) ?? null, t: ts };

    if (this.frame % C.faceEvery === 0) {
      const face = this.faceLm.detectForVideo(video, ts);
      this.face = { value: (face.faceLandmarks[0] as Point[] | undefined) ?? null, t: ts };
    }
    if (this.handsRunning && this.frame % this.handsEvery === 1) {
      const res = this.handLm!.detectForVideo(video, ts);
      this.hands = { value: res.landmarks as Point[][], t: ts };
    }
    if (ts - this.lastBrightnessAt > 1000) {
      this.lastBrightnessAt = ts;
      this.brightness = this.measureBrightness(video);
    }

    this.adapt(performance.now() - started);
    const fresh = <T,>(l: Latest<T>) => (ts - l.t <= C.staleMs ? l.value : null);
    return {
      t: ts,
      width: video.videoWidth,
      height: video.videoHeight,
      pose: fresh(this.pose),
      face: fresh(this.face),
      hands: this.handsRunning ? fresh(this.hands) : undefined,
      brightness: this.brightness,
    };
  }

  /** Slow computer: run hands less often, then pause them. Pose and face matter more. */
  private adapt(ms: number) {
    this.avgMs = this.avgMs === 0 ? ms : this.avgMs * 0.9 + ms * 0.1;
    if (this.frame < 30 || !this.handLm) return;
    if (this.avgMs > C.verySlowFrameMs) this.handsPaused = true;
    else if (this.avgMs > C.slowFrameMs) this.handsEvery = C.handsEvery * 2;
  }

  private measureBrightness(video: HTMLVideoElement): number | undefined {
    try {
      this.brightnessCanvas ??= document.createElement("canvas");
      const c = this.brightnessCanvas;
      c.width = 32;
      c.height = 18;
      const ctx = c.getContext("2d", { willReadFrequently: true });
      if (!ctx) return undefined;
      ctx.drawImage(video, 0, 0, c.width, c.height);
      const d = ctx.getImageData(0, 0, c.width, c.height).data;
      let sum = 0;
      for (let i = 0; i < d.length; i += 4) sum += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
      return sum / (d.length / 4);
    } catch {
      return undefined;
    }
  }

  /** Latest landmarks, for the optional on-screen overlay. */
  latest() {
    return { pose: this.pose.value, face: this.face.value, hands: this.handsRunning ? this.hands.value : null };
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    for (const task of [this.poseLm, this.faceLm, this.handLm]) {
      try {
        task?.close();
      } catch {
        /* already closed */
      }
    }
    this.brightnessCanvas = null;
  }
}
