import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Loader2, Mic, Sparkles, Square } from "lucide-react";
import { Alert } from "@/components/Alert";
import { LoadError, Loading } from "@/components/QueryState";
import { FIELD } from "@/components/journal/fields";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Evaluation } from "@/components/voicelearning/Evaluation";
import { TopicPage } from "@/components/voicelearning/TopicPage";
import { VoiceBar, type VoicePhase } from "@/components/voicelearning/VoiceBar";
import { VoiceConsent } from "@/components/voicelearning/VoiceConsent";
import { useClips } from "@/hooks/useClips";
import { useRecorder } from "@/hooks/useRecorder";
import { useStudyTimer } from "@/hooks/useStudyTimer";
import { useCheckExplanation, useNewVoiceSession, useTeachbacks, useVoiceSessionOf, useVoiceStatus } from "@/hooks/voiceQueries";
import { ApiError } from "@/services/api/client";
import { voiceApi } from "@/services/api/voice";
import type { LearningTopic } from "@/types/learning";
import type { LearningVoiceSession, Teachback, VoiceStatusInfo } from "@/types/voice";

const MAX_CHARS = 8000;
const MIN_WORDS = 40;
const SAVE_MS = 1200;
/** Forgotten recordings end by themselves. Gemini gets uncompressed audio, which reaches the size limit earlier. */
const LIMIT_MS = { gemini: 150_000, other: 300_000 };
/** Without any sound for this long, something is wrong with the microphone. */
const QUIET_MS = 6000;
const wordCount = (text: string) => text.trim().split(/\s+/).filter(Boolean).length;

/** The learner explains a topic from memory; the text is corrected by them and then checked once. */
export function ExplainPage() {
  return <TopicPage title="Explain it back">{(c, t) => <Explain key={t.id} collectionId={c.id} topic={t} />}</TopicPage>;
}

function Explain({ collectionId, topic }: { collectionId: number; topic: LearningTopic }) {
  const status = useVoiceStatus();
  const session = useVoiceSessionOf(topic.id, "explain");
  const again = useNewVoiceSession(topic.id, "explain");
  const history = useTeachbacks(topic.id);
  const [result, setResult] = useState<Teachback | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const top = useRef<HTMLDivElement>(null);

  const error = status.error ?? session.error;
  if (error) return <LoadError error={error} />;
  if (!status.data || !session.data) return <Loading />;
  const attempts = history.data?.items ?? [];
  const scored = result?.number ? (attempts.find((x) => x.id === result.id) ?? result) : null;
  const old = attempts.find((x) => x.id === open);
  const restart = () =>
    again.mutate(undefined, {
      onSuccess: () => {
        setResult(null);
        setOpen(null);
        top.current?.scrollIntoView?.({ block: "start" });
      },
    });
  return (
    <div ref={top} className="flex flex-col gap-5">
      {again.error && <Alert tone="error">{again.error.message}</Alert>}
      {scored ? (
        <Evaluation key={scored.id} teachback={scored} topic={topic} latest onAgain={restart} />
      ) : (
        <Recording
          key={session.data.id} session={session.data} status={status.data} topic={topic} collectionId={collectionId} unclear={result}
          onResult={(r) => {
            setResult(r);
            if (r.number) top.current?.scrollIntoView?.({ block: "start" });
          }}
        />
      )}
      {attempts.length > (scored ? 1 : 0) && (
        <section aria-labelledby="attempts" className="flex flex-col gap-3">
          <h2 id="attempts" className="text-sm font-semibold">
            {scored ? "All attempts" : "Earlier attempts"}
          </h2>
          <ul className="flex flex-wrap gap-2">
            {attempts.filter((x) => x.id !== scored?.id).map((x) => (
              <li key={x.id}>
                <Button size="sm" variant="secondary" aria-expanded={open === x.id} onClick={() => setOpen(open === x.id ? null : x.id)}>
                  Attempt {x.number}: {x.overall}% <span className="text-xs text-muted-foreground">{new Date(x.created_at).toLocaleDateString(undefined, { day: "numeric", month: "short" })}</span>
                </Button>
              </li>
            ))}
          </ul>
          {old && <Evaluation key={old.id} teachback={old} topic={topic} latest={false} onAgain={restart} />}
        </section>
      )}
    </div>
  );
}

function Recording({
  session, status, topic, collectionId, unclear, onResult,
}: {
  session: LearningVoiceSession;
  status: VoiceStatusInfo;
  topic: LearningTopic;
  collectionId: number;
  unclear: Teachback | null;
  onResult: (r: Teachback) => void;
}) {
  const navigate = useNavigate();
  const [text, setText] = useState(session.transcript);
  const { save, flush, saveError } = useSavedTranscript(session.id);
  const change = (value: string) => {
    setText(value);
    save(value);
  };
  const latest = useRef(text);
  useEffect(() => {
    latest.current = text;
  }, [text]);

  const clips = useClips(session.id, (clip) => change(`${latest.current.trimEnd()} ${clip.text}`.trim()), { keep: true });
  const recorder = useRecorder({ provider: status.provider, maxMs: status.provider === "gemini" ? LIMIT_MS.gemini : LIMIT_MS.other, onComplete: clips.add, onLeave: clips.remember, meter: true });
  const check = useCheckExplanation(topic.id, session.id);
  const recording = recorder.state === "recording";
  useStudyTimer({ collectionId, topicId: topic.id, busy: recording });

  // Nobody should be recorded without seeing it: another tab ends the recording and keeps what was said.
  const { stop } = recorder;
  useEffect(() => {
    if (!recording) return;
    const onHidden = () => document.visibilityState === "hidden" && stop();
    document.addEventListener("visibilitychange", onHidden);
    return () => document.removeEventListener("visibilitychange", onHidden);
  }, [recording, stop]);

  const count = wordCount(text);
  const more = check.error instanceof ApiError && check.error.code === "tell_me_more";
  const settingsProblem = [check.error, clips.error].some((e) => e instanceof ApiError && ["api_key_missing", "invalid_api_key"].includes(e.code));
  const phase: VoicePhase = recording
    ? recorder.speaking ? "user_speaking" : "listening"
    : clips.sending || check.isPending || recorder.state === "requesting" ? "processing"
      : recorder.error || clips.error ? "error" : "idle";
  const label = recorder.state === "requesting" ? "Waiting for the microphone…" : clips.sending ? "Writing down what you said…" : check.isPending ? "Checking your explanation…" : undefined;
  const seconds = Math.floor(recorder.elapsedMs / 1000);

  return (
    <>
      <Card className="flex flex-col gap-2 p-5 text-sm">
        <h2 className="font-semibold">Explain this topic as if you were teaching a colleague</h2>
        <p className="break-words text-muted-foreground">
          {topic.objective ? `${topic.objective} ` : ""}Say what it is, how it works and where you would use it. Use your own words and don't look it up. One to three minutes are enough.
        </p>
      </Card>
      {!status.consent && <VoiceConsent status={status} />}
      <VoiceBar phase={phase} label={label} {...(recording && { seconds, limit: recorder.maxMs / 1000 })} />
      {recording && recorder.silent && recorder.elapsedMs > QUIET_MS && <Alert tone="warning">I can't hear anything yet. Check that the right microphone is selected and not muted.</Alert>}
      {recorder.error && <Alert tone="error">{recorder.error} You can also type your explanation.</Alert>}
      {(clips.error || clips.failed) && (
        <Alert tone={clips.error ? "error" : "info"} title={clips.error ? "Not written down" : "A recording is waiting"}>
          {clips.error?.message}{" "}
          {settingsProblem && <Link to="/settings" className="font-medium underline">Open Settings</Link>}
          {clips.failed && (
            <div className="mt-2 flex flex-wrap gap-2">
              <span className="w-full">Your recording is still here, until you close or reload the app.</span>
              <Button size="sm" onClick={clips.again}>{clips.error ? "Send it again" : "Write it down"}</Button>
              <Button size="sm" variant="secondary" onClick={clips.drop}>Discard it</Button>
            </div>
          )}
        </Alert>
      )}
      <div className="flex flex-wrap gap-2">
        {recording ? (
          <Button variant="danger" onClick={recorder.stop}>
            <Square /> Stop recording
          </Button>
        ) : (
          <Button
            variant={text ? "secondary" : "default"} disabled={!status.consent || recorder.state === "requesting" || clips.sending || clips.failed || check.isPending || text.length >= MAX_CHARS}
            onClick={() => void recorder.start()}
          >
            <Mic /> {text ? "Record more" : "Start recording"}
          </Button>
        )}
        <Button
          variant="ghost" disabled={recording || clips.sending || check.isPending}
          onClick={async () => {
            await flush({ status: "ended" });
            navigate(`/learning/${collectionId}?topic=${topic.id}`);
          }}
        >
          Finish later
        </Button>
      </div>

      <div className="flex flex-col gap-1.5 text-sm">
        <label htmlFor="explanation" className="font-medium">
          Your explanation
        </label>
        <p id="explanation-hint" className="text-xs text-muted-foreground">
          Correct words that were heard wrongly. Leave your grammar as it is, then you also get help with your English. You can type here too.
        </p>
        <textarea
          id="explanation" aria-describedby="explanation-hint" rows={7} maxLength={Math.max(MAX_CHARS, text.length)} value={text} disabled={check.isPending} onChange={(e) => change(e.target.value)}
          placeholder="What you say appears here." className={`${FIELD} min-h-40 resize-y py-2 [field-sizing:content] disabled:opacity-60`}
        />
        <p className="text-xs text-muted-foreground">
          {count} {count === 1 ? "word" : "words"}
          {count < MIN_WORDS ? `. At least ${MIN_WORDS} are needed for a fair result.` : "."} {saveError ?? (text ? "Saved as you go." : "")}
          {text.length > MAX_CHARS ? ` It is ${(text.trim().length - MAX_CHARS).toLocaleString()} characters too long to be checked. Please shorten it.` : text.length === MAX_CHARS && " This is the longest text that can be checked."}
        </p>
      </div>
      {check.isError && (
        <Alert tone={more ? "info" : "error"} title={more ? "Tell me more" : "Not checked"}>
          {check.error.message} {!more && "Your text is saved."}
        </Alert>
      )}
      {unclear && !check.isPending && !check.isError && <Evaluation teachback={unclear} topic={topic} latest={false} onAgain={() => {}} />}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          disabled={!text.trim() || text.trim().length > MAX_CHARS || recording || clips.sending || clips.failed || check.isPending}
          onClick={async () => {
            await flush();
            check.mutate(text, { onSuccess: onResult });
          }}
        >
          {check.isPending ? <Loader2 className="animate-spin" /> : <Sparkles />} Check my explanation
        </Button>
        <span className="text-xs text-muted-foreground">One AI call with your analysis model. Too short texts are free.</span>
      </div>
    </>
  );
}

/** Saves the text shortly after typing stops, and when the page closes. */
function useSavedTranscript(sessionId: number) {
  const pending = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [saveError, setSaveError] = useState<string | null>(null);
  const flush = useCallback(
    async (extra: { status?: "ended" } = {}) => {
      clearTimeout(timer.current);
      const transcript = pending.current;
      pending.current = null;
      if (transcript === null && !extra.status) return;
      try {
        await voiceApi.update(sessionId, { ...(transcript !== null && { transcript }), ...extra });
        setSaveError(null);
      } catch {
        pending.current ??= transcript;
        setSaveError("Not saved yet. It will be sent with your next change.");
      }
    },
    [sessionId],
  );
  const save = useCallback(
    (text: string) => {
      pending.current = text;
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), SAVE_MS);
    },
    [flush],
  );
  useEffect(() => {
    const onClose = () => {
      clearTimeout(timer.current);
      if (pending.current !== null) voiceApi.updateOnClose(sessionId, { transcript: pending.current });
      pending.current = null;
    };
    window.addEventListener("pagehide", onClose);
    return () => {
      window.removeEventListener("pagehide", onClose);
      onClose();
    };
  }, [sessionId]);
  return { save, flush, saveError };
}
