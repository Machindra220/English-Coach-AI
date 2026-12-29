import { lazy, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Camera, CameraOff, Eye, EyeOff, Hand, Loader2, MessageSquareOff, MessageSquareText, Pause, Play, ShieldCheck, Square, Trash2 } from "lucide-react";
import { Alert } from "@/components/Alert";
import { PageContainer, PageHeader } from "@/components/PageHeader";
import { SegmentedTabs } from "@/components/SegmentedTabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { BEFORE_YOU_START, BodyLanguageGuide } from "@/components/presentation/BodyLanguageGuide";
import { CoachFigure } from "@/components/presentation/CoachFigure";
import { CoachPanel } from "@/components/presentation/CoachPanel";
import { LandmarkOverlay } from "@/components/presentation/LandmarkOverlay";
import {
  MEETING_SCENARIOS,
  MODE_BY_KEY,
  MODE_LABEL,
  MODES,
  PRESENTATION_TOPICS,
  QA_MINUTES,
  pointsFor,
  scenarioFor,
  titleFor,
  type ModeConfig,
} from "@/components/presentation/modes";
import { LazyBlock } from "@/components/charts/LazyCharts";
import { loadWithRetry } from "@/lib/lazyPage";
import { PresentationReport, type NextSessionChoice } from "@/components/presentation/PresentationReport";
import { SCENARIO_BY_KEY, SCENARIOS } from "@/components/presentation/scenarios";
import { SessionSummary } from "@/components/presentation/SessionSummary";
import { SignalChips } from "@/components/presentation/SignalChips";
import { TranscriptView } from "@/components/voice/TranscriptView";
import {
  useDeletePresentationSession,
  usePresentationSession,
  usePresentationSessions,
  useProviders,
  useSavePresentationSession,
  useSettings,
  useUpdateSettings,
} from "@/hooks/queries";
import { usePresentationVoice } from "@/hooks/usePresentationVoice";
import type { VoiceSessionDeps } from "@/hooks/useVoiceSession";
import { useBodyAnalysis, type AnalysisResult } from "@/hooks/useBodyAnalysis";
import { CAMERA_MESSAGES, useCamera, type CameraStatus } from "@/hooks/useCamera";
import { cn } from "@/lib/utils";
import { api } from "@/services/api/endpoints";
import { buildSummary } from "@/services/vision/summary";
import type {
  CoachGender,
  PresentationEndReason,
  PresentationMode,
  PresentationScenario,
  PresentationSessionIn,
  PresentationVoiceOptions,
} from "@/types/api";
import { formatDateTime, formatDuration } from "@/utils/format";

const PresentationProgress = lazy(() =>
  loadWithRetry(() => import("@/components/presentation/PresentationProgress")).then((m) => ({ default: m.PresentationProgress })),
);

export const CLIENT_VERSION = "pc-2.0";
const HIDDEN_END_MS = 2 * 60_000;
const MIN_SAVE_ON_LEAVE_SEC = 10;

type View = "setup" | "session" | "summary";
type SetupTab = "practice" | "guide" | "history" | "progress";

interface SetupConfig {
  scenario: PresentationScenario;
  topic: string;
  durationMin: number;
  postureMode: "sitting" | "standing";
}

interface SessionConfig extends SetupConfig {
  coach: CoachGender;
  mode: PresentationMode;
  /** Voice options for interview / presentation / meeting; null for camera-only. */
  voice: PresentationVoiceOptions | null;
  /** Total planned minutes (a presentation adds time for questions). */
  totalMin: number;
  title: string;
  points: string[];
}

type StartError = { title: string; body: string; command?: string; settingsLink?: boolean };

const KEY_ERRORS = new Set(["no_api_key", "not_configured", "invalid_api_key", "key_invalid", "provider_auth"]);

export function PresentationCoachPage({
  analysisOptions,
  voiceOptions,
}: {
  analysisOptions?: Parameters<typeof useBodyAnalysis>[1];
  /** Test seam: stand-ins for the voice session's dependencies. */
  voiceOptions?: Partial<VoiceSessionDeps>;
}) {
  const settings = useSettings();
  const providers = useProviders();
  const updateSettings = useUpdateSettings();
  const save = useSavePresentationSession();

  const [view, setView] = useState<View>("setup");
  const [searchParams] = useSearchParams();
  const [tab, setTab] = useState<SetupTab>(() => (searchParams.get("tab") === "progress" ? "progress" : "practice"));
  const [config, setConfig] = useState<SetupConfig>({ scenario: "self_introduction", topic: "", durationMin: 5, postureMode: "sitting" });
  const [modeChoice, setModeChoice] = useState<PresentationMode | null>(null);
  const [modeCfg, setModeCfg] = useState<Omit<ModeConfig, "mode">>({
    interviewType: "general",
    role: "",
    presentationTopic: "self_introduction",
    meetingScenario: "project_update",
  });
  const [coachChoice, setCoachChoice] = useState<CoachGender | null>(null);
  const coach: CoachGender = coachChoice ?? settings.data?.presentation_coach ?? "female";
  const [tipsEnabled, setTipsEnabled] = useState(true);
  const [overlay, setOverlay] = useState(false);
  const [showTranscript, setShowTranscript] = useState(true);
  const [questionsAsked, setQuestionsAsked] = useState(false);
  const [startError, setStartError] = useState<StartError | null>(null);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [summary, setSummary] = useState<PresentationSessionIn | null>(null);
  const [viewingId, setViewingId] = useState<number | null>(null);

  const providerId = settings.data?.preferred_provider ?? "openai";
  const provider = providers.data?.find((p) => p.provider === providerId);
  const keyReady = !!provider?.configured && provider.status !== "invalid";
  const mode: PresentationMode = modeChoice ?? (providers.data ? (keyReady ? "interview" : "camera_only") : "camera_only");
  const modeInfo = MODE_BY_KEY[mode];
  const durationMin = modeInfo.durations.includes(config.durationMin) ? config.durationMin : modeInfo.durations[0];

  const videoRef = useRef<HTMLVideoElement>(null);
  const camera = useCamera();
  const voice = usePresentationVoice(voiceOptions);
  const voiceStatus = voice.state.status;
  const [activeCfg, setActiveCfg] = useState<SessionConfig | null>(null);
  const voiceInUse = view === "session" && !!activeCfg?.voice;
  // Body-language tips wait while the coach is talking, so the two don't compete for attention.
  const holdTips = voiceInUse && voice.state.activity === "assistant_speaking";
  const analysis = useBodyAnalysis(videoRef, { tipsEnabled: tipsEnabled && !holdTips, ...analysisOptions });

  // Session timing (only time with live analysis counts).
  const [activeMs, setActiveMs] = useState(0);
  const activeRef = useRef(0);
  const runningSince = useRef<number | null>(null);
  const startedAt = useRef<string>("");
  const wallStart = useRef(0);
  const sessionCfg = useRef<SessionConfig | null>(null);
  const ending = useRef(false);
  const voiceStarted = useRef(false);
  const voiceWasLive = useRef(false);
  const lastPayload = useRef<PresentationSessionIn | null>(null);
  const autoPaused = useRef(false);

  const chooseCoach = (c: CoachGender) => {
    setCoachChoice(c);
    updateSettings.mutate({ presentation_coach: c });
  };

  const buildPayload = useCallback((result: AnalysisResult, reason: PresentationEndReason): PresentationSessionIn | null => {
    const cfg = sessionCfg.current;
    if (!cfg) return null;
    const s = buildSummary(result.counts);
    return {
      mode: cfg.mode,
      scenario: cfg.scenario,
      topic: cfg.topic.trim() || null,
      posture_mode: cfg.postureMode,
      coach: cfg.coach,
      planned_duration_sec: cfg.totalMin * 60,
      duration_sec: Math.round((Date.now() - wallStart.current) / 1000),
      analysed_sec: Math.round(result.counts.analysedSec * 10) / 10,
      end_reason: reason,
      started_at: startedAt.current,
      tips_shown: result.tipsShown,
      client_version: CLIENT_VERSION,
      ...s,
    };
  }, []);

  const { stop: stopVoice } = voice;
  const end = useCallback(
    (reason: PresentationEndReason) => {
      if (ending.current || !sessionCfg.current) return;
      ending.current = true;
      const cfg = sessionCfg.current;
      const result = analysis.finish();
      camera.stop();
      const payload = buildPayload(result, reason);
      sessionCfg.current = null;
      runningSince.current = null;
      if (payload) {
        setSummary(payload);
        setView("summary");
      } else {
        setView("setup");
      }
      if (cfg.voice) {
        // One End stops both. The transcript is saved when the voice session ends; then the summary links to it.
        void stopVoice().then((practiceId) => {
          if (!payload) return;
          lastPayload.current = { ...payload, practice_session_id: practiceId };
          save.mutate(lastPayload.current);
        });
      } else if (payload) {
        lastPayload.current = payload;
        save.mutate(payload);
      }
    },
    [analysis, buildPayload, camera, save, stopVoice],
  );

  const abort = useCallback(
    (error: StartError | null) => {
      analysis.cancel();
      camera.stop();
      void stopVoice();
      sessionCfg.current = null;
      runningSince.current = null;
      setStartError(error);
      setView("setup");
    },
    [analysis, camera, stopVoice],
  );

  const startWith = async (cfg: SessionConfig) => {
    setStartError(null);
    setVoiceNotice(null);
    save.reset();
    ending.current = false;
    autoPaused.current = false;
    voiceStarted.current = false;
    voiceWasLive.current = false;
    lastPayload.current = null;
    activeRef.current = 0;
    setActiveMs(0);
    setQuestionsAsked(false);
    sessionCfg.current = cfg;
    setActiveCfg(cfg);
    setView("session");
    // Errors surface through camera.status and analysis.error (handled in effects below).
    // The voice coach joins once calibration is done (effect below).
    await Promise.all([camera.start(), analysis.load({ hands: true })]);
  };

  const buildConfig = (): SessionConfig => {
    const full: ModeConfig = { mode, ...modeCfg };
    const topic = config.topic.trim();
    const voiceOpts: PresentationVoiceOptions | null =
      mode === "camera_only"
        ? null
        : {
            mode,
            interview_type: mode === "interview" ? modeCfg.interviewType : undefined,
            role: mode === "interview" ? modeCfg.role.trim() || null : null,
            presentation_topic: mode === "presentation" ? modeCfg.presentationTopic : null,
            meeting_scenario: mode === "meeting" ? modeCfg.meetingScenario : null,
            topic: topic || null,
          };
    return {
      ...config,
      durationMin,
      coach,
      mode,
      voice: voiceOpts,
      totalMin: durationMin + (mode === "presentation" ? QA_MINUTES : 0),
      scenario: mode === "camera_only" ? config.scenario : scenarioFor(full),
      topic: mode === "interview" ? modeCfg.role.trim() || topic : topic,
      title: mode === "camera_only" ? SCENARIO_BY_KEY[config.scenario].title : titleFor(full),
      points: mode === "camera_only" ? SCENARIO_BY_KEY[config.scenario].points : pointsFor(full),
    };
  };

  const start = () => startWith(buildConfig());

  // A suggested next practice from the improvement plan: fill in the setup with it.
  const setUpNext = (next: NextSessionChoice) => {
    setSummary(null);
    setModeChoice(next.mode === "camera_only" || keyReady ? next.mode : "camera_only");
    const nextMode = MODE_BY_KEY[next.mode];
    setConfig((c) => ({
      ...c,
      topic: next.topic.slice(0, 200),
      scenario: next.mode === "camera_only" ? "free" : c.scenario,
      durationMin: nextMode.durations.includes(next.durationMin) ? next.durationMin : nextMode.durations[0],
    }));
    setView("setup");
    setTab("practice");
  };

  // Effects call the latest end/abort through refs so they don't re-subscribe on every render.
  const endRef = useRef(end);
  const abortRef = useRef(abort);
  useLayoutEffect(() => {
    endRef.current = end;
    abortRef.current = abort;
  });
  const { begin, pause, resume, phase } = analysis;
  const { start: startVoice } = voice;

  // The voice coach joins when calibration is done, so the greeting doesn't talk over it.
  useEffect(() => {
    const cfg = sessionCfg.current;
    if (view !== "session" || !cfg?.voice || phase !== "running" || voiceStarted.current) return;
    voiceStarted.current = true;
    // One extra minute so the camera timer (counting only analysed time) ends the session, not the voice timer.
    void startVoice({
      options: cfg.voice, level: settings.data?.default_level ?? "intermediate", durationMin: cfg.totalMin + 1,
      noise: { setting: settings.data?.mic_type ?? "auto", provider: settings.data?.preferred_provider ?? "openai" },
    });
  }, [view, phase, startVoice, settings.data]);

  // Voice failures: before the coach connected, stop and explain; afterwards, finish the practice with what was recorded.
  const voiceError = voice.state.error;
  useEffect(() => {
    if (view !== "session" || !sessionCfg.current?.voice || !voiceStarted.current) return;
    if (voiceStatus === "live") voiceWasLive.current = true;
    if (voiceStatus === "error" && !voiceWasLive.current) {
      abortRef.current({
        title: "Couldn't start the voice coach",
        body: voiceError?.message ?? "The voice session couldn't start.",
        settingsLink: KEY_ERRORS.has(voiceError?.code ?? ""),
      });
    } else if ((voiceStatus === "ended" || voiceStatus === "error") && voiceWasLive.current && !ending.current) {
      const timeUp = voice.state.result?.end_reason === "time_limit";
      if (!timeUp && voiceError) setVoiceNotice(voiceError.message);
      endRef.current(timeUp ? "time_limit" : "error");
    }
  }, [voiceStatus, voiceError, view, voice.state.result]);

  // Camera failures (at start or mid-session).
  useEffect(() => {
    if (view !== "session" || !sessionCfg.current) return;
    const st = camera.status;
    if (st === "ended" && (phase === "running" || phase === "paused")) endRef.current("camera_stopped");
    else if (st in CAMERA_MESSAGES) abortRef.current(CAMERA_MESSAGES[st as keyof typeof CAMERA_MESSAGES]);
  }, [camera.status, view, phase]);

  // Model failures.
  useEffect(() => {
    if (view !== "session" || !analysis.error) return;
    if (analysis.error.kind === "assets_missing") {
      abortRef.current({
        title: "Body-language model files are not installed yet",
        body: "Run this once in the frontend folder, then restart the dev server:",
        command: "npm run vision:setup",
      });
    } else {
      abortRef.current({
        title: "Couldn't start body-language analysis",
        body: `Your browser couldn't run the on-device models (${analysis.error.message}). Try an up-to-date Chrome or Edge.`,
      });
    }
  }, [analysis.error, view]);

  // Attach the stream and start analysing once both the camera and the models are ready.
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.srcObject !== camera.stream) v.srcObject = camera.stream;
    if (!camera.stream || phase !== "ready") return;
    let cancelled = false;
    const go = () => {
      if (cancelled) return;
      startedAt.current = new Date().toISOString();
      wallStart.current = Date.now();
      begin();
    };
    const p = v.play();
    if (p && typeof p.then === "function") p.then(go, go);
    else go();
    return () => {
      cancelled = true;
    };
  }, [camera.stream, phase, begin]);

  // Timer: only time with live analysis counts; the session ends at the planned duration.
  useEffect(() => {
    if (phase !== "running") return;
    const since = performance.now();
    runningSince.current = since;
    const id = window.setInterval(() => {
      const total = activeRef.current + (performance.now() - since);
      setActiveMs(total);
      const planned = (sessionCfg.current?.totalMin ?? 0) * 60_000;
      if (planned && total >= planned) endRef.current("time_limit");
    }, 250);
    return () => {
      window.clearInterval(id);
      activeRef.current += performance.now() - since;
      runningSince.current = null;
      setActiveMs(activeRef.current);
    };
  }, [phase]);

  // Hidden tab: pause analysis; end the session if it stays hidden for 2 minutes.
  const phaseRef = useRef(phase);
  useLayoutEffect(() => {
    phaseRef.current = phase;
  });
  useEffect(() => {
    if (view !== "session") return;
    let timer: number | undefined;
    const onVis = () => {
      if (document.hidden) {
        if (phaseRef.current === "running") {
          autoPaused.current = true;
          pause();
        }
        timer = window.setTimeout(() => endRef.current("left_page"), HIDDEN_END_MS);
      } else {
        window.clearTimeout(timer);
        if (autoPaused.current) {
          autoPaused.current = false;
          resume();
        }
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      window.clearTimeout(timer);
    };
  }, [view, pause, resume]);

  // Leaving the page or closing the tab: save what was measured (numbers only).
  const finishRef = useRef<() => void>(() => {});
  const { finish } = analysis;
  const stopCamera = camera.stop;
  const voiceSessionId = voice.sessionId;
  useLayoutEffect(() => {
    finishRef.current = () => {
      if (ending.current || !sessionCfg.current) return;
      ending.current = true;
      const result = finish();
      stopCamera();
      if (result.counts.analysedSec >= MIN_SAVE_ON_LEAVE_SEC) {
        const payload = buildPayload(result, "left_page");
        // The voice session closes itself on leave; the backend links the two when it has.
        if (payload) api.savePresentationSessionOnUnload({ ...payload, practice_session_id: voiceSessionId() });
      }
      sessionCfg.current = null;
    };
  });
  useEffect(() => {
    const onUnload = () => finishRef.current();
    window.addEventListener("pagehide", onUnload);
    return () => {
      window.removeEventListener("pagehide", onUnload);
      finishRef.current();
    };
  }, []);

  if (view === "session") {
    const cfg = activeCfg ?? buildConfig();
    const plannedMs = cfg.totalMin * 60_000;
    const live = camera.status === "live";
    const vs = voice.state;
    const voiceLive = vs.status === "live";
    const preparing = analysis.phase === "loading" || analysis.phase === "ready" || camera.status === "requesting";
    return (
      <div className="mx-auto w-full max-w-6xl px-4 py-5 sm:px-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold">AI Presentation Coach</h1>
            <p className="text-sm text-muted-foreground">{cfg.title}{cfg.mode === "camera_only" && cfg.topic ? `: ${cfg.topic}` : ""}</p>
          </div>
          <div className="flex items-center gap-3">
            {live && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-danger-soft px-2.5 py-1 text-xs font-medium text-danger" role="status">
                <span className="size-2 animate-pulse rounded-full bg-danger" /> Camera on
              </span>
            )}
            {voiceLive && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-primary-soft px-2.5 py-1 text-xs font-medium text-primary">
                <span className="size-2 rounded-full bg-primary" /> {vs.muted ? "Mic muted" : "Mic on"}
              </span>
            )}
            <span className="font-mono text-sm tabular-nums" aria-label="Elapsed time">
              {formatDuration(activeMs / 1000)} / {formatDuration(plannedMs / 1000)}
            </span>
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="space-y-3">
            <div className="relative aspect-video overflow-hidden rounded-xl border border-border bg-black">
              <video ref={videoRef} playsInline muted className="absolute inset-0 size-full -scale-x-100 object-cover" aria-label="Your camera preview" />
              <LandmarkOverlay latest={analysis.latest} enabled={overlay && (analysis.phase === "running" || analysis.phase === "calibrating")} />
              {preparing && (
                <Overlay>
                  <Loader2 className="size-6 animate-spin" />
                  <p>{camera.status === "requesting" ? "Waiting for camera permission…" : "Loading on-device body-language models…"}</p>
                  <p className="text-xs text-white/70">The first start can take a few seconds.</p>
                </Overlay>
              )}
              {analysis.phase === "calibrating" && (
                <Overlay subtle>
                  <p className="font-medium">Getting your neutral position</p>
                  <p className="text-xs text-white/80">Sit or stand comfortably upright and look at the camera.</p>
                  <div className="mt-2 h-1.5 w-48 overflow-hidden rounded-full bg-white/25" role="progressbar" aria-valuenow={Math.round(analysis.calibration * 100)} aria-valuemin={0} aria-valuemax={100} aria-label="Calibration">
                    <div className="h-full bg-white transition-[width]" style={{ width: `${analysis.calibration * 100}%` }} />
                  </div>
                </Overlay>
              )}
              {analysis.phase === "paused" && (
                <Overlay subtle>
                  <Pause className="size-6" />
                  <p>Analysis paused</p>
                </Overlay>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <SignalChips status={analysis.status} />
              {analysis.delegate === "CPU" && <span className="text-xs text-muted-foreground">Running on CPU (slower)</span>}
            </div>
            {vs.notice && <Alert tone="warning">{vs.notice}</Alert>}
            {cfg.mode === "presentation" && (
              <Card className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm text-muted-foreground">
                  {questionsAsked
                    ? "The coach is asking audience questions. Answer each one, then pause."
                    : `Present your topic for about ${cfg.durationMin} min. The coach listens without interrupting. When you finish, ask for questions.`}
                  {providerId === "gemini" && !questionsAsked && " With Gemini the coach may occasionally say a short “go on”; OpenAI stays fully silent."}
                </p>
                <Button
                  variant={questionsAsked ? "secondary" : "default"}
                  onClick={() => { voice.takeQuestions(); setQuestionsAsked(true); }}
                  disabled={!voiceLive || vs.paused || vs.activity === "assistant_speaking"}
                >
                  <Hand /> {questionsAsked ? "Ask another question" : "Take questions"}
                </Button>
              </Card>
            )}
            {cfg.points.length > 0 && (
              <Card className="p-4">
                <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Talking points</div>
                <ul className="mt-2 grid gap-1 text-sm sm:grid-cols-2">
                  {cfg.points.map((p) => (
                    <li key={p} className="flex gap-2"><span className="text-primary">•</span>{p}</li>
                  ))}
                </ul>
              </Card>
            )}
            {cfg.voice && (
              <Card className="p-4">
                <button type="button" className="flex w-full items-center justify-between text-left text-sm font-medium" onClick={() => setShowTranscript((v) => !v)} aria-expanded={showTranscript}>
                  Live transcript <span className="text-xs text-muted-foreground">{showTranscript ? "Hide" : "Show"}</span>
                </button>
                {showTranscript && (
                  <div className="mt-3 max-h-72 overflow-y-auto">
                    <TranscriptView lines={voice.lines} emptyText={voiceLive ? "The conversation will appear here." : "The coach joins after calibration."} />
                  </div>
                )}
              </Card>
            )}
          </div>
          <CoachPanel
            coach={cfg.coach}
            postureMode={cfg.postureMode}
            tip={analysis.tip}
            calibrating={analysis.phase === "calibrating"}
            voice={
              cfg.voice
                ? { status: vs.status, activity: vs.activity, muted: vs.muted, paused: vs.paused, lastCoachLine: voice.lastCoachLine, onToggleMute: voice.toggleMute }
                : undefined
            }
          />
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
          <div className="flex flex-wrap gap-2">
            {analysis.phase === "paused" ? (
              <Button
                variant="secondary"
                onClick={() => {
                  autoPaused.current = false;
                  analysis.resume();
                  if (voiceLive && vs.paused) voice.togglePause();
                }}
              >
                <Play /> Resume
              </Button>
            ) : (
              <Button
                variant="secondary"
                onClick={() => {
                  analysis.pause();
                  if (voiceLive && !vs.paused) voice.togglePause();
                }}
                disabled={analysis.phase !== "running"}
              >
                <Pause /> Pause
              </Button>
            )}
            <Button variant="ghost" onClick={() => setOverlay((o) => !o)} aria-pressed={overlay}>
              {overlay ? <EyeOff /> : <Eye />} {overlay ? "Hide" : "Show"} what the coach sees
            </Button>
            <Button variant="ghost" onClick={() => setTipsEnabled((t) => !t)} aria-pressed={tipsEnabled}>
              {tipsEnabled ? <MessageSquareOff /> : <MessageSquareText />} {tipsEnabled ? "Mute tips" : "Show tips"}
            </Button>
          </div>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => (analysis.phase === "running" || analysis.phase === "paused" ? end("camera_stopped") : abort(null))}>
              <CameraOff /> Camera off
            </Button>
            <Button onClick={() => end("user_ended")} disabled={analysis.phase !== "running" && analysis.phase !== "paused"}>
              <Square /> End practice
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (view === "summary" && summary) {
    const footer = (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SaveState
          status={summary.mode && summary.mode !== "camera_only" && save.status === "idle" ? "pending" : save.status}
          onRetry={() => lastPayload.current && save.mutate(lastPayload.current)}
        />
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => { setView("setup"); setTab("guide"); }}>Body language guide</Button>
          <Button onClick={() => { setSummary(null); setView("setup"); setTab("practice"); }}><Camera /> Practise again</Button>
        </div>
      </div>
    );
    const voiceMode = !!summary.mode && summary.mode !== "camera_only";
    return (
      <PageContainer wide>
        <PageHeader
          title="Practice report"
          description={voiceMode ? "Body language from your camera, communication from your conversation, and a plan for next time." : "Based only on what your camera measured during this session."}
        />
        {voiceNotice && <Alert tone="warning" className="mb-4" title="The conversation ended early">{voiceNotice} Everything up to that point was saved.</Alert>}
        {voiceMode ? (
          <SavedReport summary={summary} savedId={save.data?.id ?? null} footer={footer} onStartNext={setUpNext} />
        ) : (
          <SessionSummary data={summary} footer={footer} />
        )}
      </PageContainer>
    );
  }

  return (
    <PageContainer wide>
      <PageHeader
        title="AI Presentation Coach"
        description="Practise speaking on camera. The coach watches your posture, head position, framing and hands, and suggests simple improvements."
      />
      {startError && (
        <Alert tone="error" title={startError.title} onDismiss={() => setStartError(null)} className="mb-4">
          {startError.body}
          {startError.command && <code className="mt-1.5 block w-fit rounded bg-surface px-2 py-1 font-mono text-xs">{startError.command}</code>}
          {startError.settingsLink && (
            <Link to="/settings" className="ml-1 font-medium text-primary underline underline-offset-2">Open Settings</Link>
          )}
        </Alert>
      )}
      <div className="mb-5">
        <SegmentedTabs
          label="Presentation coach sections"
          tabs={[
            { key: "practice", label: "Practice" },
            { key: "guide", label: "Body language guide" },
            { key: "history", label: "Past sessions" },
            { key: "progress", label: "Progress" },
          ]}
          value={tab}
          onChange={(t) => { setTab(t); setViewingId(null); }}
        />
      </div>

      {tab === "guide" && <BodyLanguageGuide coach={coach} />}
      {tab === "progress" && (
        <LazyBlock height={240}>
          <PresentationProgress />
        </LazyBlock>
      )}
      {tab === "history" &&
        (viewingId != null ? (
          <PastSession id={viewingId} onBack={() => setViewingId(null)} onStartNext={setUpNext} />
        ) : (
          <PastSessions onOpen={setViewingId} />
        ))}
      {tab === "practice" && (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
          <Card>
            <CardHeader>
              <CardTitle as="h2">Set up your practice</CardTitle>
            </CardHeader>
            <CardContent className="space-y-5">
              {mode !== "camera_only" && !keyReady && providers.data && (
                <Alert tone="warning" title={`Add your ${provider?.name ?? "AI provider"} API key to use the voice coach`}>
                  Interview, presentation and meeting practice talk with the AI coach using your own key. Free camera-only practice works without one.{" "}
                  <Link to="/settings" className="font-medium text-primary underline underline-offset-2">Go to Settings</Link>
                </Alert>
              )}
              <fieldset>
                <legend className="mb-2 text-sm font-medium">Practice mode</legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  {MODES.map((m) => (
                    <button
                      key={m.key}
                      type="button"
                      aria-pressed={mode === m.key}
                      onClick={() => setModeChoice(m.key)}
                      className={cn(
                        "rounded-lg border p-3 text-left transition-colors",
                        mode === m.key ? "border-primary bg-primary-soft" : "border-border hover:bg-muted",
                      )}
                    >
                      <div className="flex items-center gap-2 text-sm font-medium">
                        {m.title}
                        {m.voice && !keyReady && providers.data && <Badge variant="warning">Needs API key</Badge>}
                      </div>
                      <div className="mt-0.5 text-xs text-muted-foreground">{m.description}</div>
                    </button>
                  ))}
                </div>
              </fieldset>

              {mode === "interview" && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <div className="text-sm font-medium">Interview type</div>
                    <SegmentedTabs
                      label="Interview type"
                      tabs={[
                        { key: "general", label: "General" },
                        { key: "technical", label: "Technical" },
                        { key: "behavioural", label: "Behavioural (STAR)" },
                      ]}
                      value={modeCfg.interviewType}
                      onChange={(t) => setModeCfg((c) => ({ ...c, interviewType: t }))}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="pc-role">Job role (optional)</Label>
                    <Input id="pc-role" maxLength={120} placeholder="For example: Backend developer" value={modeCfg.role} onChange={(e) => setModeCfg((c) => ({ ...c, role: e.target.value }))} />
                  </div>
                </div>
              )}

              {mode === "presentation" && (
                <NativeSelect
                  id="pc-ptopic"
                  label="What will you present?"
                  value={modeCfg.presentationTopic}
                  options={PRESENTATION_TOPICS.map((t) => ({ value: t.key, label: t.title }))}
                  onChange={(v) => setModeCfg((c) => ({ ...c, presentationTopic: v }))}
                />
              )}

              {mode === "meeting" && (
                <NativeSelect
                  id="pc-meeting"
                  label="Meeting scenario"
                  value={modeCfg.meetingScenario}
                  options={MEETING_SCENARIOS.map((t) => ({ value: t.key, label: t.title }))}
                  onChange={(v) => setModeCfg((c) => ({ ...c, meetingScenario: v }))}
                />
              )}

              {mode === "camera_only" && (
                <fieldset>
                  <legend className="mb-2 text-sm font-medium">What will you practise?</legend>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {SCENARIOS.map((s) => (
                      <button
                        key={s.key}
                        type="button"
                        aria-pressed={config.scenario === s.key}
                        onClick={() => setConfig((c) => ({ ...c, scenario: s.key }))}
                        className={cn(
                          "rounded-lg border p-3 text-left transition-colors",
                          config.scenario === s.key ? "border-primary bg-primary-soft" : "border-border hover:bg-muted",
                        )}
                      >
                        <div className="text-sm font-medium">{s.title}</div>
                        <div className="mt-0.5 text-xs text-muted-foreground">{s.description}</div>
                      </button>
                    ))}
                  </div>
                </fieldset>
              )}

              {mode !== "interview" && (
                <div className="space-y-1.5">
                  <Label htmlFor="pc-topic">
                    {mode === "camera_only" ? `Topic ${config.scenario === "free" ? "" : "(optional)"}` : "Details for the coach (optional)"}
                  </Label>
                  <Input
                    id="pc-topic"
                    maxLength={200}
                    placeholder={
                      mode === "camera_only"
                        ? config.scenario === "free" ? "For example: My favourite book" : "Add details, e.g. the project or role"
                        : mode === "presentation" ? "For example: the payment service I built" : "For example: the mobile app release is two weeks late"
                    }
                    value={config.topic}
                    onChange={(e) => setConfig((c) => ({ ...c, topic: e.target.value }))}
                  />
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <div className="text-sm font-medium">{mode === "presentation" ? "Talk length" : "Duration"}</div>
                  <SegmentedTabs
                    label="Duration"
                    tabs={modeInfo.durations.map((d) => ({ key: String(d), label: `${d} min` }))}
                    value={String(durationMin)}
                    onChange={(d) => setConfig((c) => ({ ...c, durationMin: Number(d) }))}
                  />
                  {mode === "presentation" && <p className="text-xs text-muted-foreground">Plus up to {QA_MINUTES} min of questions.</p>}
                </div>
                <div className="space-y-1.5">
                  <div className="text-sm font-medium">Position</div>
                  <SegmentedTabs
                    label="Position"
                    tabs={[{ key: "sitting", label: "Sitting" }, { key: "standing", label: "Standing" }]}
                    value={config.postureMode}
                    onChange={(p) => setConfig((c) => ({ ...c, postureMode: p }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <div className="text-sm font-medium">Coach</div>
                  <SegmentedTabs
                    label="Coach"
                    tabs={[{ key: "female", label: "Female" }, { key: "male", label: "Male" }]}
                    value={coach}
                    onChange={chooseCoach}
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={tipsEnabled} onChange={(e) => setTipsEnabled(e.target.checked)} className="size-4 accent-[var(--color-primary)]" />
                Show live body-language tips while I speak
              </label>

              <div className="flex flex-wrap items-center gap-3">
                <Button
                  size="lg"
                  onClick={start}
                  disabled={(mode === "camera_only" && config.scenario === "free" && !config.topic.trim()) || (modeInfo.voice && !keyReady)}
                >
                  <Camera /> {modeInfo.voice ? "Start camera and coach" : "Start camera"}
                </Button>
                {mode === "camera_only" && config.scenario === "free" && !config.topic.trim() && (
                  <span className="text-xs text-muted-foreground">Type a topic to start free practice.</span>
                )}
                {modeInfo.voice && keyReady && (
                  <span className="text-xs text-muted-foreground">Uses your {provider?.name ?? "AI provider"} key, like Voice Practice.</span>
                )}
              </div>
            </CardContent>
          </Card>

          <div className="space-y-4">
            <Card className="flex flex-col items-center p-4">
              <CoachFigure
                pose={config.postureMode === "standing" ? "standing_gesture" : "seated_gesture"}
                animateTo={config.postureMode === "standing" ? "standing_gesture_b" : "seated_upright"}
                coach={coach}
                title={`${coach === "male" ? "Male" : "Female"} coach demonstrating recommended posture`}
                className="h-52 w-auto"
              />
              <p className="mt-2 text-center text-xs text-muted-foreground">Your coach demonstrates the recommended posture during practice.</p>
            </Card>
            <Card className="p-4">
              <details>
                <summary className="cursor-pointer text-sm font-medium">Before you start</summary>
                <ul className="mt-2 space-y-1.5 text-xs text-muted-foreground">
                  {BEFORE_YOU_START.map((t) => (
                    <li key={t} className="flex gap-2"><span className="text-primary">✓</span>{t}</li>
                  ))}
                </ul>
              </details>
            </Card>
            <PrivacyNote voiceProvider={modeInfo.voice ? (provider?.name ?? "your AI provider") : null} />
          </div>
        </div>
      )}
    </PageContainer>
  );
}

function Overlay({ children, subtle = false }: { children: React.ReactNode; subtle?: boolean }) {
  return (
    <div className={cn("absolute inset-0 flex flex-col items-center justify-center gap-1.5 text-center text-sm text-white", subtle ? "bg-black/35" : "bg-black/70")}>
      {children}
    </div>
  );
}

export function PrivacyNote({ voiceProvider = null }: { voiceProvider?: string | null }) {
  return (
    <Card className="p-4">
      <div className="flex items-center gap-2 text-sm font-medium">
        <ShieldCheck className="size-4 text-success" /> Your camera stays private
      </div>
      <ul className="mt-2 space-y-1.5 text-xs text-muted-foreground">
        <li>Video is analysed on this computer by open-source models running in your browser.</li>
        <li>No video or images are recorded, stored or sent to OpenAI, Gemini or anyone else.</li>
        <li>Only the summary numbers (like "head tilted down 12% of the time") are saved to your local history.</li>
        {voiceProvider ? (
          <li>
            In this mode your microphone audio and the conversation go to {voiceProvider}, exactly as in Voice Practice, and the transcript is
            saved locally for your report. The camera video still never leaves your browser.
          </li>
        ) : (
          <li>Free practice doesn't use the microphone or any AI service.</li>
        )}
      </ul>
    </Card>
  );
}

function SaveState({ status, onRetry }: { status: "idle" | "pending" | "success" | "error"; onRetry: () => void }) {
  if (status === "pending") return <span className="text-sm text-muted-foreground">Saving to your history…</span>;
  if (status === "success") return <span className="text-sm text-success">Saved to Past sessions.</span>;
  if (status === "error")
    return (
      <span className="flex items-center gap-2 text-sm text-danger">
        Couldn't save this summary. <Button size="sm" variant="secondary" onClick={onRetry}>Retry</Button>
      </span>
    );
  return null;
}

const QUALITY_BADGE = { good: "success", limited: "warning", insufficient: "danger" } as const;

function PastSessions({ onOpen }: { onOpen: (id: number) => void }) {
  const list = usePresentationSessions(20);
  const del = useDeletePresentationSession();
  if (list.isLoading) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (list.error) return <Alert tone="error" title="Couldn't load past sessions" />;
  if (!list.data?.items.length) return <p className="text-sm text-muted-foreground">No camera practice sessions yet. Your summaries will appear here.</p>;
  return (
    <Card>
      <ul className="divide-y divide-border">
        {list.data.items.map((s) => (
          <li key={s.id} className="flex items-center gap-3 p-4">
            <button type="button" className="min-w-0 flex-1 text-left" onClick={() => onOpen(s.id)}>
              <div className="flex items-center gap-2">
                <Badge variant={s.mode === "camera_only" ? "neutral" : "primary"}>{MODE_LABEL[s.mode] ?? s.mode}</Badge>
                <span className="truncate text-sm font-medium">{SCENARIO_BY_KEY[s.scenario]?.title ?? s.scenario}{s.topic ? `: ${s.topic}` : ""}</span>
              </div>
              <div className="text-xs text-muted-foreground">{formatDateTime(s.started_at)} · {formatDuration(s.duration_sec)}</div>
            </button>
            <Badge variant={QUALITY_BADGE[s.data_quality]}>{s.data_quality === "good" ? "Good data" : s.data_quality === "limited" ? "Limited data" : "Not enough data"}</Badge>
            <Button size="icon" variant="ghost" aria-label="Delete session" onClick={() => del.mutate(s.id)}><Trash2 /></Button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function PastSession({ id, onBack, onStartNext }: { id: number; onBack: () => void; onStartNext: (n: NextSessionChoice) => void }) {
  const q = usePresentationSession(id);
  if (q.isLoading) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (q.error || !q.data) return <Alert tone="error" title="Couldn't load this session" />;
  return (
    <div>
      <Button variant="link" onClick={onBack} className="mb-3">← Back to past sessions</Button>
      {q.data.mode === "camera_only" ? (
        <SessionSummary data={q.data} />
      ) : (
        <PresentationReport summary={q.data} saved={q.data} onStartNext={onStartNext} />
      )}
    </div>
  );
}

/** The report right after a voice-mode practice: polls the saved session for the plan. */
function SavedReport({
  summary,
  savedId,
  footer,
  onStartNext,
}: {
  summary: PresentationSessionIn;
  savedId: number | null;
  footer: React.ReactNode;
  onStartNext: (n: NextSessionChoice) => void;
}) {
  const q = usePresentationSession(savedId);
  return <PresentationReport summary={summary} saved={q.data} footer={footer} onStartNext={onStartNext} />;
}

function NativeSelect<V extends string>({
  id,
  label,
  value,
  options,
  onChange,
}: {
  id: string;
  label: string;
  value: V;
  options: { value: V; label: string }[];
  onChange: (v: V) => void;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value as V)}
        className="h-9 w-full rounded-md border border-border bg-surface px-3 text-sm shadow-sm"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
    </div>
  );
}

export type { CameraStatus };
