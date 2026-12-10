import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { VISION_CONFIG as C } from "@/services/vision/config";
import { FeedbackEngine, type LiveTip } from "@/services/vision/feedbackEngine";
import { SessionAggregator, type AggregateCounts } from "@/services/vision/sessionAggregator";
import { buildBaseline, computeSignals, evaluateConditions, MotionTracker } from "@/services/vision/signals";
import type { Baseline, BodySignals, Conditions, FrameObservation } from "@/services/vision/types";
import { VisionAssetsMissingError, VisionEngine, type Delegate } from "@/services/vision/visionEngine";

export type AnalysisPhase = "idle" | "loading" | "ready" | "calibrating" | "running" | "paused" | "finished" | "error";

export type AnalysisError = { kind: "assets_missing"; missing: string[] } | { kind: "init_failed"; message: string };

export type Availability = "yes" | "no" | "paused" | "off";

export interface LiveStatus {
  face: Availability;
  shoulders: Availability;
  hands: Availability;
  lowLight: boolean;
}

export interface AnalysisResult {
  counts: AggregateCounts;
  tipsShown: number;
  baseline: Baseline | null;
}

type EngineFactory = (opts: { hands: boolean }) => Promise<Pick<VisionEngine, "process" | "close" | "delegate" | "handsRunning" | "handsPaused" | "latest">>;

const MAX_CALIBRATION_MS = 15_000;
const UI_UPDATE_MS = 250;

/**
 * Runs the analysis loop on a playing <video>: models -> signals -> conditions ->
 * live tips and session totals. Nothing leaves the browser.
 */
export function useBodyAnalysis(
  videoRef: RefObject<HTMLVideoElement | null>,
  { tipsEnabled = true, createEngine = (o: { hands: boolean }) => VisionEngine.create(o) as ReturnType<EngineFactory> }: {
    tipsEnabled?: boolean;
    createEngine?: EngineFactory;
  } = {},
) {
  const [phase, setPhase] = useState<AnalysisPhase>("idle");
  const [error, setError] = useState<AnalysisError | null>(null);
  const [tip, setTip] = useState<LiveTip | null>(null);
  const [status, setStatus] = useState<LiveStatus>({ face: "no", shoulders: "no", hands: "off", lowLight: false });
  const [calibration, setCalibration] = useState(0);
  const [delegate, setDelegate] = useState<Delegate | null>(null);

  const engine = useRef<Awaited<ReturnType<EngineFactory>> | null>(null);
  const loopHandle = useRef<{ cancel: () => void } | null>(null);
  const phaseRef = useRef<AnalysisPhase>("idle");
  const feedback = useRef(new FeedbackEngine());
  const aggregator = useRef(new SessionAggregator());
  const bodyTracker = useRef(new MotionTracker());
  const wristTracker = useRef(new MotionTracker(800));
  const wristCount = useRef(0);
  const calSamples = useRef<BodySignals[]>([]);
  const calStart = useRef(0);
  const baseline = useRef<Baseline | null>(null);
  const lastFaceAt = useRef(0);
  const lastUi = useRef(0);
  const lastTipKey = useRef<number | null>(null);
  /** Latest observation and conditions, for the overlay (read in its own animation frame). */
  const latest = useRef<{ obs: FrameObservation | null; conditions: Conditions | null }>({ obs: null, conditions: null });

  const go = (p: AnalysisPhase) => {
    phaseRef.current = p;
    setPhase(p);
  };

  useEffect(() => {
    // The next analysed frame clears any visible tip when tips are turned off.
    feedback.current.setEnabled(tipsEnabled);
  }, [tipsEnabled]);

  const stopLoop = useCallback(() => {
    loopHandle.current?.cancel();
    loopHandle.current = null;
  }, []);

  const step = useCallback((now: number) => {
    const eng = engine.current;
    const video = videoRef.current;
    if (!eng || !video) return;
    let obs: FrameObservation | null = null;
    try {
      obs = eng.process(video, now);
    } catch (err) {
      console.error("[presentation] analysis failed", err);
      return;
    }
    if (!obs) return;
    const s = computeSignals(obs);
    if (s.face) lastFaceAt.current = obs.t;

    if (phaseRef.current === "calibrating") {
      calSamples.current.push(s);
      const elapsed = obs.t - calStart.current;
      setCalibration(Math.min(1, elapsed / C.calibrationMs));
      if (elapsed >= C.calibrationMs) {
        const b = buildBaseline(calSamples.current);
        if (b || elapsed >= MAX_CALIBRATION_MS) {
          baseline.current = b;
          calSamples.current = [];
          go("running");
        }
      }
    }

    const sh = s.shoulders;
    const bodySpeed = bodyTracker.current.push(obs.t, sh ? { x: sh.centre.x * obs.width, y: sh.centre.y * obs.height } : null, sh?.width ?? null);
    let wristSpeed: number | null = null;
    if (s.hands && s.hands.count > 0) {
      if (s.hands.count !== wristCount.current) wristTracker.current.reset();
      wristCount.current = s.hands.count;
      const avg = s.hands.wrists.reduce((a, p) => ({ x: a.x + (p.x * obs!.width) / s.hands!.wrists.length, y: a.y + (p.y * obs!.height) / s.hands!.wrists.length }), { x: 0, y: 0 });
      const scale = sh?.width ?? (s.face ? s.face.box.w * obs.width * 2 : null);
      wristSpeed = wristTracker.current.push(obs.t, avg, scale);
    } else {
      wristCount.current = 0;
      wristTracker.current.reset();
    }

    const conditions = evaluateConditions({
      signals: s,
      baseline: baseline.current,
      bodySpeed,
      wristSpeed,
      faceMissingMs: s.face ? 0 : obs.t - lastFaceAt.current,
      handsEnabled: eng.handsRunning,
    });
    latest.current = { obs, conditions };

    if (phaseRef.current === "running") {
      aggregator.current.add(obs.t, conditions, { faceVisible: !!s.face, stance: s.stance, handsRunning: eng.handsRunning });
      const current = feedback.current.update(obs.t, conditions);
      const key = current?.key ?? null;
      if (key !== lastTipKey.current) {
        lastTipKey.current = key;
        setTip(current);
      }
    }

    if (obs.t - lastUi.current >= UI_UPDATE_MS) {
      lastUi.current = obs.t;
      setStatus({
        face: s.face ? "yes" : "no",
        shoulders: sh ? "yes" : "no",
        hands: eng.handsPaused ? "paused" : !eng.handsRunning ? "off" : s.hands && s.hands.count > 0 ? "yes" : "no",
        lowLight: conditions.low_light === true,
      });
    }
  }, [videoRef]);

  const startLoop = useCallback(() => {
    stopLoop();
    const video = videoRef.current;
    if (!video) return;
    let cancelled = false;
    type RVFC = (cb: (now: number) => void) => number;
    const v = video as HTMLVideoElement & { requestVideoFrameCallback?: RVFC; cancelVideoFrameCallback?: (h: number) => void };
    let handle = 0;
    const useRvfc = typeof v.requestVideoFrameCallback === "function";
    const tick = (now: number) => {
      if (cancelled) return;
      step(now);
      handle = useRvfc ? v.requestVideoFrameCallback!(tick) : requestAnimationFrame(tick);
    };
    handle = useRvfc ? v.requestVideoFrameCallback!(tick) : requestAnimationFrame(tick);
    loopHandle.current = {
      cancel: () => {
        cancelled = true;
        if (useRvfc) v.cancelVideoFrameCallback?.(handle);
        else cancelAnimationFrame(handle);
      },
    };
  }, [step, stopLoop, videoRef]);

  /** Load the models. Safe to call again after an error. */
  const load = useCallback(
    async (opts: { hands: boolean } = { hands: true }) => {
      if (engine.current) return true;
      setError(null);
      go("loading");
      try {
        const e = await createEngine(opts);
        if (phaseRef.current !== "loading") {
          e.close(); // cancelled while loading
          return false;
        }
        engine.current = e;
        setDelegate(e.delegate);
        go("ready");
        return true;
      } catch (err) {
        setError(
          err instanceof VisionAssetsMissingError
            ? { kind: "assets_missing", missing: err.missing }
            : { kind: "init_failed", message: err instanceof Error ? err.message : String(err) },
        );
        go("error");
        return false;
      }
    },
    [createEngine],
  );

  /** Start calibration, then live analysis. */
  const begin = useCallback(() => {
    if (!engine.current) return;
    feedback.current = new FeedbackEngine();
    feedback.current.setEnabled(tipsEnabled);
    aggregator.current = new SessionAggregator();
    bodyTracker.current.reset();
    wristTracker.current.reset();
    calSamples.current = [];
    baseline.current = null;
    calStart.current = performance.now();
    lastFaceAt.current = performance.now();
    lastTipKey.current = null;
    setTip(null);
    setCalibration(0);
    go("calibrating");
    startLoop();
  }, [startLoop, tipsEnabled]);

  const pause = useCallback(() => {
    if (phaseRef.current !== "running") return;
    stopLoop();
    aggregator.current.breakTimeline();
    feedback.current.resetTimers();
    bodyTracker.current.reset();
    wristTracker.current.reset();
    setTip(null);
    go("paused");
  }, [stopLoop]);

  const resume = useCallback(() => {
    if (phaseRef.current !== "paused") return;
    lastFaceAt.current = performance.now();
    go("running");
    startLoop();
  }, [startLoop]);

  const dispose = useCallback(() => {
    stopLoop();
    engine.current?.close();
    engine.current = null;
    latest.current = { obs: null, conditions: null };
  }, [stopLoop]);

  /** Stop analysing and return the session totals. Closes the models. */
  const finish = useCallback((): AnalysisResult => {
    const result = { counts: aggregator.current.counts, tipsShown: feedback.current.shownCount, baseline: baseline.current };
    dispose();
    setTip(null);
    go("finished");
    return result;
  }, [dispose]);

  const cancel = useCallback(() => {
    dispose();
    setTip(null);
    go("idle");
  }, [dispose]);

  useEffect(() => dispose, [dispose]);

  return { phase, error, tip, status, calibration, delegate, latest, load, begin, pause, resume, finish, cancel };
}
