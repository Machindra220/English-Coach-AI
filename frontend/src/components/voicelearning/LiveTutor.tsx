import { useMemo } from "react";
import { Link } from "react-router-dom";
import { Mic, MicOff, Pause, PhoneOff, Play } from "lucide-react";
import { Alert } from "@/components/Alert";
import { LoadError, Loading } from "@/components/QueryState";
import { ConnectionBadge } from "@/components/voice/ConnectionBadge";
import { MicOrb } from "@/components/voice/MicOrb";
import { TranscriptView } from "@/components/voice/TranscriptView";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useSettings } from "@/hooks/queries";
import { useVoiceSession, type VoiceSessionDeps } from "@/hooks/useVoiceSession";
import { formatDuration } from "@/utils/format";

const MINUTES = 5;

/** A live conversation about the topic. It is the app's normal voice practice, with a tutor who knows this topic. */
export function LiveTutor({ voiceSessionId, onClose, deps }: { voiceSessionId: number; onClose: () => void; deps?: Partial<VoiceSessionDeps> }) {
  const settings = useSettings();
  const voice = useVoiceSession(deps);
  const { state } = voice;
  const lines = useMemo(() => state.entries.map((e) => ({ key: e.itemId, role: e.role, text: e.text, pending: !e.final, incomplete: e.final && !e.complete })), [state.entries]);
  if (settings.error) return <LoadError error={settings.error} />;
  if (!settings.data) return <Loading />;
  const s = settings.data;
  const active = ["requesting_mic", "connecting", "live", "ending"].includes(state.status);
  return (
    <Card className="flex flex-col gap-4 p-5 text-sm" role="group" aria-label="Live conversation">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Talk about it live</h2>
        {active && (
          <span className="flex items-center gap-3">
            <ConnectionBadge status={state.status} unstable={state.unstable} reconnecting={state.reconnecting} paused={state.paused} />
            <span className="tabular-nums text-muted-foreground" aria-label="Session timer">
              {formatDuration(state.elapsedSeconds)} / {formatDuration(MINUTES * 60)}
            </span>
          </span>
        )}
      </div>
      {state.notice && (
        <Alert tone="warning" onDismiss={voice.dismissNotice}>
          {state.notice}
        </Alert>
      )}
      {state.error && <Alert tone="error">{state.error.message}</Alert>}
      {active ? (
        <>
          <MicOrb status={state.status} activity={state.activity} muted={state.muted} paused={state.paused} />
          <div className="flex flex-wrap justify-center gap-2">
            <Button variant="secondary" disabled={state.status !== "live"} aria-pressed={state.muted} onClick={voice.toggleMute}>
              {state.muted ? <MicOff /> : <Mic />} {state.muted ? "Unmute" : "Mute"}
            </Button>
            <Button variant="secondary" disabled={state.status !== "live"} aria-pressed={state.paused} onClick={voice.togglePause}>
              {state.paused ? <Play /> : <Pause />} {state.paused ? "Resume" : "Pause"}
            </Button>
            <Button variant="danger" disabled={state.status === "ending"} onClick={() => void voice.stop()}>
              <PhoneOff /> End
            </Button>
          </div>
        </>
      ) : (
        <>
          <p className="text-muted-foreground">
            {state.status === "ended"
              ? "The conversation has ended. Its text is in your practice history."
              : `Ask anything about this topic and interrupt at any time. A conversation lasts up to ${MINUTES} minutes. It is the most expensive way to learn here, because the AI listens and speaks all the time; the lesson read by your browser is free.`}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              onClick={() =>
                void voice.start({
                  topic_key: "learn_topic", level: s.default_level, duration_min: MINUTES, learning: { voice_session_id: voiceSessionId },
                  noise: { setting: s.mic_type, provider: s.preferred_provider },
                })
              }
            >
              <Mic /> {state.status === "ended" ? "Talk again" : "Start talking"}
            </Button>
            <Button variant="ghost" onClick={onClose}>
              Close
            </Button>
            {state.result && (
              <Link to={`/history/${state.result.id}`} className="text-primary underline">
                Read the conversation
              </Link>
            )}
          </div>
        </>
      )}
      {lines.length > 0 && (
        <div className="max-h-80 overflow-y-auto" tabIndex={0} role="region" aria-label="Text of the conversation">
          <TranscriptView lines={lines} emptyText="" />
        </div>
      )}
    </Card>
  );
}
