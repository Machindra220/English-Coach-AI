import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Clock, KeyRound, Mic, MicOff, Pause, Play, PhoneOff, RotateCcw, Volume2 } from "lucide-react";
import { Alert } from "@/components/Alert";
import { PageContainer, PageHeader } from "@/components/PageHeader";
import { LoadError, Loading } from "@/components/QueryState";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { ConnectionBadge } from "@/components/voice/ConnectionBadge";
import { MicOrb } from "@/components/voice/MicOrb";
import { TranscriptView, type TranscriptLine } from "@/components/voice/TranscriptView";
import { useCatalog, useProviders, useSettings } from "@/hooks/queries";
import { useVoiceSession, type VoiceSessionDeps } from "@/hooks/useVoiceSession";
import { cn } from "@/lib/utils";
import type { LevelKey } from "@/types/api";
import { formatDuration, levelLabel } from "@/utils/format";

const KEY_ERRORS = new Set(["api_key_missing", "api_key_invalid", "invalid_api_key", "insufficient_permissions", "quota_exceeded"]);

export function PracticePage({ voiceDeps }: { voiceDeps?: Partial<VoiceSessionDeps> }) {
  const catalog = useCatalog();
  const settings = useSettings();
  const providers = useProviders();
  const voice = useVoiceSession(voiceDeps);
  const qc = useQueryClient();
  const { state } = voice;

  const [searchParams] = useSearchParams();
  const [chosenTopic, setTopic] = useState<string>(() => searchParams.get("topic") || "office");
  const [level, setLevel] = useState<LevelKey | null>(null);
  const [duration, setDuration] = useState<number | null>(null);
  const [volume, setVolume] = useState(1);

  // Ignore an unknown ?topic= value (e.g. an old link).
  const topic =
    catalog.data && !catalog.data.topics.some((t) => t.key === chosenTopic) ? (catalog.data.topics[0]?.key ?? "office") : chosenTopic;

  const effectiveLevel = level ?? settings.data?.default_level ?? "intermediate";
  const effectiveDuration = duration ?? settings.data?.default_duration_min ?? 10;

  useEffect(() => {
    if (state.status === "ended") {
      void qc.invalidateQueries({ queryKey: ["sessions"] });
      void qc.invalidateQueries({ queryKey: ["stats"] });
      void qc.invalidateQueries({ queryKey: ["providers"] });
    }
    if (state.status === "error") void qc.invalidateQueries({ queryKey: ["providers"] });
  }, [state.status, qc]);

  const lines: TranscriptLine[] = useMemo(
    () =>
      state.entries.map((e) => ({
        key: e.itemId,
        role: e.role,
        text: e.text,
        pending: !e.final,
        incomplete: e.final && !e.complete,
      })),
    [state.entries],
  );

  if (catalog.isLoading || settings.isLoading || providers.isLoading) {
    return (
      <PageContainer>
        <Loading />
      </PageContainer>
    );
  }
  if (catalog.error || settings.error || providers.error) {
    return (
      <PageContainer>
        <LoadError error={catalog.error ?? settings.error ?? providers.error} />
      </PageContainer>
    );
  }

  const provider = providers.data?.find((p) => p.provider === settings.data?.preferred_provider);
  const keyReady = provider?.status === "valid" || provider?.status === "unchecked";
  const inSession = ["requesting_mic", "connecting", "live", "ending"].includes(state.status);

  if (inSession) {
    const plannedSeconds = (state.session?.planned_duration_min ?? effectiveDuration) * 60;
    const remaining = plannedSeconds - state.elapsedSeconds;
    const topicTitle = state.session?.topic_title ?? catalog.data!.topics.find((t) => t.key === topic)?.title;
    return (
      <div className="mx-auto flex h-full w-full max-w-6xl flex-col px-4 py-5 sm:px-8">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold">{topicTitle}</h1>
            <p className="text-sm text-muted-foreground">{levelLabel(state.session?.level ?? effectiveLevel)} level</p>
          </div>
          <div className="flex items-center gap-3">
            <ConnectionBadge status={state.status} unstable={state.unstable} paused={state.paused} />
            <span className="flex items-center gap-1.5 font-mono text-sm tabular-nums text-muted-foreground" aria-label="Session timer">
              <Clock className="size-4" />
              {formatDuration(state.elapsedSeconds)} / {formatDuration(plannedSeconds)}
            </span>
          </div>
        </div>

        {state.notice && (
          <Alert tone="warning" className="mb-4" onDismiss={voice.dismissNotice}>
            {state.notice}
          </Alert>
        )}
        {state.status === "live" && remaining <= 60 && remaining > 0 && (
          <Alert tone="info" className="mb-4">
            Less than a minute left. The session ends automatically at {formatDuration(plannedSeconds)}.
          </Alert>
        )}

        <div className="grid min-h-0 flex-1 gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <Card className="flex flex-col items-center justify-center gap-8 p-6 lg:p-10">
            <MicOrb status={state.status} activity={state.activity} muted={state.muted} paused={state.paused} />
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button
                variant="secondary"
                onClick={voice.toggleMute}
                disabled={state.status !== "live"}
                aria-pressed={state.muted}
                aria-label={state.muted ? "Unmute microphone" : "Mute microphone"}
              >
                {state.muted ? <MicOff /> : <Mic />} {state.muted ? "Unmute" : "Mute"}
              </Button>
              <Button
                variant="secondary"
                onClick={voice.togglePause}
                disabled={state.status !== "live"}
                aria-pressed={state.paused}
              >
                {state.paused ? <Play /> : <Pause />} {state.paused ? "Resume" : "Pause"}
              </Button>
              <Button variant="danger" onClick={() => void voice.stop()} disabled={state.status === "ending"}>
                <PhoneOff /> {state.status === "live" ? "End session" : "Cancel"}
              </Button>
            </div>
            <div className="flex w-full max-w-56 items-center gap-3">
              <Volume2 className="size-4 text-muted-foreground" />
              <Slider
                aria-label="Coach volume"
                min={0}
                max={1}
                step={0.05}
                value={[volume]}
                onValueChange={([v]) => {
                  setVolume(v);
                  voice.setVolume(v);
                }}
              />
            </div>
          </Card>

          <Card className="flex min-h-[320px] flex-col overflow-hidden">
            <div className="border-b border-border px-5 py-3 text-sm font-medium">Live transcript</div>
            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 lg:max-h-[calc(100vh-14rem)]">
              <TranscriptView
                lines={lines}
                emptyText={state.status === "live" ? "Your coach is about to say hello…" : "The transcript will appear here."}
              />
            </div>
          </Card>
        </div>
      </div>
    );
  }

  return (
    <PageContainer wide>
      <PageHeader title="Voice Practice" description="Choose a topic and level, then talk with your coach like a real conversation." />

      {state.notice && (
        <Alert tone="warning" className="mb-5" onDismiss={voice.dismissNotice}>
          {state.notice}
        </Alert>
      )}

      {state.status === "ended" && <SessionEndedCard voice={voice} />}

      {state.status === "error" && state.error && (
        <Alert tone="error" className="mb-5" title="The session couldn't start">
          {state.error.message}{" "}
          {KEY_ERRORS.has(state.error.code) && (
            <Link to="/settings" className="font-medium text-primary underline underline-offset-2">
              Open Settings
            </Link>
          )}
        </Alert>
      )}

      {!keyReady && (
        <Alert tone="warning" className="mb-5" title="Add your OpenAI API key to start">
          Voice practice uses your own OpenAI account.{" "}
          <Link to="/settings" className="font-medium text-primary underline underline-offset-2">
            Go to Settings
          </Link>
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <section aria-labelledby="topic-heading">
          <h2 id="topic-heading" className="mb-3 text-sm font-semibold">
            Conversation topic
          </h2>
          <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Conversation topic">
            {catalog.data!.topics.map((t) => (
              <button
                key={t.key}
                role="radio"
                aria-checked={topic === t.key}
                onClick={() => setTopic(t.key)}
                className={cn(
                  "rounded-lg border bg-surface p-4 text-left shadow-card transition-colors",
                  topic === t.key ? "border-primary ring-1 ring-primary" : "border-border hover:border-foreground/20",
                )}
              >
                <div className="text-sm font-medium">{t.title}</div>
                <div className="mt-1 text-xs leading-relaxed text-muted-foreground">{t.description}</div>
              </button>
            ))}
          </div>
        </section>

        <aside>
          <Card className="lg:sticky lg:top-8">
            <CardHeader>
              <CardTitle>Session setup</CardTitle>
              <CardDescription>Your coach adapts to the level you choose.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-5">
              <div className="flex flex-col gap-2">
                <Label id="level-label">Level</Label>
                <div className="grid grid-cols-3 gap-1 rounded-lg bg-muted p-1" role="radiogroup" aria-labelledby="level-label">
                  {catalog.data!.levels.map((lv) => (
                    <button
                      key={lv.key}
                      role="radio"
                      aria-checked={effectiveLevel === lv.key}
                      title={lv.description}
                      onClick={() => setLevel(lv.key)}
                      className={cn(
                        "rounded-md px-2 py-1.5 text-xs font-medium transition-colors",
                        effectiveLevel === lv.key ? "bg-surface text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {lv.title}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-muted-foreground">{catalog.data!.levels.find((l) => l.key === effectiveLevel)?.description}</p>
              </div>

              <div className="flex flex-col gap-2">
                <Label htmlFor="duration">Duration</Label>
                <Select value={String(effectiveDuration)} onValueChange={(v) => setDuration(Number(v))}>
                  <SelectTrigger id="duration" aria-label="Duration">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Array.from(new Set([...catalog.data!.durations_min, effectiveDuration]))
                      .sort((a, b) => a - b)
                      .map((d) => (
                        <SelectItem key={d} value={String(d)}>
                          {d} minutes
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </div>

              <Button
                size="lg"
                disabled={!keyReady}
                onClick={() =>
                  void voice.start({
                    topic_key: topic,
                    level: effectiveLevel,
                    duration_min: effectiveDuration,
                    // Gemini has no server-side noise reduction, so laptop mics get the browser's instead.
                    browserNoiseSuppression:
                      settings.data?.mic_type === "off" || (settings.data?.preferred_provider === "gemini" && settings.data?.mic_type === "laptop"),
                  })
                }
              >
                {keyReady ? <Mic /> : <KeyRound />} Start practice
              </Button>
              <p className="text-xs leading-relaxed text-muted-foreground">
                Your browser will ask for microphone access. Audio goes directly to OpenAI and is not recorded. The text transcript is
                saved on this computer so you can review it in Practice History.
              </p>
            </CardContent>
          </Card>
        </aside>
      </div>
    </PageContainer>
  );
}

function SessionEndedCard({ voice }: { voice: ReturnType<typeof useVoiceSession> }) {
  const { state } = voice;
  const settings = useSettings();
  const result = state.result;
  const reportComing = !!result && result.user_message_count > 0 && settings.data?.auto_analyze !== false;
  const lost = state.error?.code === "connection_lost";
  return (
    <Card className="mb-6">
      <CardContent className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex gap-3">
          <CheckCircle2 className={cn("mt-0.5 size-5", lost ? "text-warning" : "text-success")} />
          <div>
            <div className="text-sm font-medium">{lost ? "Session ended: connection lost" : "Great work! Session saved."}</div>
            <div className="mt-0.5 text-sm text-muted-foreground">
              {result
                ? `${formatDuration(result.duration_seconds)} of practice · you spoke ${result.user_message_count} time${result.user_message_count === 1 ? "" : "s"}`
                : state.error?.message ?? "Your transcript was saved."}
              {state.error && result && <> · {state.error.message}</>}
            </div>
            {reportComing && <div className="mt-1 text-sm text-muted-foreground">Your coach is preparing a feedback report for this session.</div>}
          </div>
        </div>
        <div className="flex gap-2">
          {result && (
            <Button variant={reportComing ? "default" : "secondary"} asChild>
              <Link to={`/history/${result.id}`}>{reportComing ? "See feedback report" : "Review transcript"}</Link>
            </Button>
          )}
          <Button variant="secondary" onClick={voice.reset}>
            <RotateCcw /> New session
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
