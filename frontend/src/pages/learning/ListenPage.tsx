import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Check, GraduationCap, Layers, Lightbulb, Loader2, MessageCircleQuestion, Mic, Pause, Play, RotateCcw, Send, SkipForward, Sparkles, Square, Telescope, X } from "lucide-react";
import { Alert } from "@/components/Alert";
import { LoadError, Loading } from "@/components/QueryState";
import { FIELD } from "@/components/journal/fields";
import { Markdown } from "@/components/learning/Markdown";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { LiveTutor } from "@/components/voicelearning/LiveTutor";
import { TopicPage } from "@/components/voicelearning/TopicPage";
import { VoiceBar, type VoicePhase } from "@/components/voicelearning/VoiceBar";
import { VoiceConsent } from "@/components/voicelearning/VoiceConsent";
import { useAsk, useCreateLesson, useLearningSession, useLessons, versionOf } from "@/hooks/learningQueries";
import { useClips } from "@/hooks/useClips";
import { useReader } from "@/hooks/useReader";
import { useRecorder } from "@/hooks/useRecorder";
import { useStudyTimer } from "@/hooks/useStudyTimer";
import { useNewVoiceSession, useVoiceSessionOf, useVoiceStatus } from "@/hooks/voiceQueries";
import { LETTERS, sectionsOf, spokenChoice, toSpeech, type SpokenSection } from "@/lib/spokenLesson";
import { cn } from "@/lib/utils";
import { ApiError } from "@/services/api/client";
import { voiceApi } from "@/services/api/voice";
import type { Citation, Explanation, LearningCollection, LearningTopic, LessonVariant, MainLesson } from "@/types/learning";
import type { LearningVoiceSession, VoiceStatusInfo } from "@/types/voice";

const NATURAL_KEY = "english-coach.natural-voice";
/** The most that the natural voice reads at once. */
const MAX_NATURAL = 3000;
const ANSWER_MS = 60_000;
const HELP: { key: Extract<LessonVariant, "simple" | "examples" | "deep">; label: string; title: string; Icon: typeof Lightbulb }[] = [
  { key: "simple", label: "Explain more simply", title: "In simpler words", Icon: Lightbulb },
  { key: "examples", label: "Another example", title: "More examples", Icon: Layers },
  { key: "deep", label: "More depth", title: "In more depth", Icon: Telescope },
];

/** The saved lesson, read aloud section by section. */
export function ListenPage() {
  return <TopicPage title="Learn by voice">{(c, t) => <Listen key={t.id} collection={c} topic={t} />}</TopicPage>;
}

function Listen({ collection: c, topic: t }: { collection: LearningCollection; topic: LearningTopic }) {
  const status = useVoiceStatus();
  const session = useVoiceSessionOf(t.id, "learn");
  const [chosen, setPart] = useState<number | null>(null);
  const part = Math.min(chosen ?? session.data?.part ?? 1, Math.max(t.parts, 1));
  const lessons = useLessons(t.id, part, versionOf(c));
  const create = useCreateLesson(c.id, t.id);
  const error = status.error ?? session.error ?? lessons.error;
  if (error) return <LoadError error={error} />;
  if (!status.data || !session.data || !lessons.data) return <Loading />;
  const lesson = lessons.data.lessons.find((l): l is MainLesson => l.variant === "lesson");
  if (!lesson)
    return (
      <Card className="flex flex-col items-start gap-3 p-5 text-sm">
        <h2 className="font-semibold">{t.parts > 1 ? `Part ${part} has no lesson yet` : "This topic has no lesson yet"}</h2>
        <p className="text-muted-foreground">The tutor writes it once with AI. It is saved, and your browser then reads it to you as often as you like, for free.</p>
        {create.isError && <Alert tone="error">{create.error.message}</Alert>}
        <Button disabled={create.isPending || t.parts === 0} onClick={() => create.mutate({ part, variant: "lesson" })}>
          {create.isPending ? <Loader2 className="animate-spin" /> : <Sparkles />} {create.isPending ? "Writing your lesson…" : "Write the lesson"}
        </Button>
        {create.isPending && (
          <p role="status" className="text-muted-foreground">
            This can take up to a minute.
          </p>
        )}
        {t.parts === 0 && <p>The text of this topic is no longer in your material.</p>}
      </Card>
    );
  return (
    <Player
      key={`${session.data.id}.${part}.${lesson.created_at}`} collection={c} topic={t} session={session.data} status={status.data} part={part} lesson={lesson}
      extras={lessons.data.lessons.filter((l): l is Explanation => l.variant !== "lesson")} onPart={setPart} onAgain={() => setPart(1)}
    />
  );
}

/** Something next to the lesson: a simpler explanation or an answer. The lesson waits meanwhile. */
interface Aside {
  title: string;
  text: string;
  general?: string | null;
  citations: Citation[];
}
type Stage = "idle" | "reading" | "answering" | "done";

function Player({
  collection: c, topic: t, session, status, part, lesson, extras, onPart, onAgain,
}: {
  collection: LearningCollection;
  topic: LearningTopic;
  session: LearningVoiceSession;
  status: VoiceStatusInfo;
  part: number;
  lesson: MainLesson;
  extras: Explanation[];
  onPart: (part: number) => void;
  onAgain: () => void;
}) {
  const navigate = useNavigate();
  const sections = useMemo(() => sectionsOf(lesson), [lesson]);
  const last = sections.length - 1;
  const [index, setIndex] = useState(session.part === part ? Math.min(session.position, last) : 0);
  const [stage, setStage] = useState<Stage>("idle");
  const [aside, setAside] = useState<Aside | null>(null);
  const [tried, setTried] = useState<Record<number, number[]>>({});
  const [heard, setHeard] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [question, setQuestion] = useState("");
  const [live, setLive] = useState(false);
  const [needConsent, setNeedConsent] = useState(false);
  const [notSaved, setNotSaved] = useState(false);
  const [natural, setNatural] = useSavedSwitch(NATURAL_KEY);
  const [seconds, setSeconds] = useState(0);

  const useNatural = natural && status.natural_voice;
  const speak = useMemo(
    () =>
      useNatural
        ? (text: string) => (text.length > MAX_NATURAL ? Promise.reject(new Error("too long")) : voiceApi.speech(t.id, text))
        : null,
    [t.id, useNatural],
  );
  const reader = useReader(speak);
  const create = useCreateLesson(c.id, t.id);
  const again = useNewVoiceSession(t.id, "learn");
  const talk = useLearningSession(c.id);
  const ask = useAsk(c.id, talk.data?.id ?? 0);
  const current = sections[index];

  const store = (change: Parameters<typeof voiceApi.update>[1]) =>
    voiceApi.update(session.id, change).then(
      () => setNotSaved(false),
      () => setNotSaved(true), // the next section saves the position again
    );

  const purpose = useRef<"answer" | "ask">("answer");
  const clips = useClips(session.id, ({ text }) => {
    if (purpose.current === "ask") return setQuestion((q) => `${q} ${text}`.trim());
    const choice = current.question ? spokenChoice(text, current.question.options) : null;
    if (choice === null) setHeard(text);
    else pick(choice);
  });
  const recorder = useRecorder({ provider: status.provider, maxMs: ANSWER_MS, onComplete: clips.add, meter: true });
  const recording = recorder.state === "recording";
  const playing = reader.state === "playing" || reader.state === "loading";
  useStudyTimer({ collectionId: c.id, topicId: t.id, busy: playing || recording });

  // The time spent listening and speaking in this visit.
  const running = reader.state === "playing" || recording;
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [running]);

  const { pause } = reader;
  const { stop: stopRecording } = recorder;
  useEffect(() => {
    if (!playing && !recording) return;
    const onHidden = () => {
      if (document.visibilityState !== "hidden") return;
      pause();
      stopRecording();
    };
    document.addEventListener("visibilitychange", onHidden);
    return () => document.removeEventListener("visibilitychange", onHidden);
  }, [playing, recording, pause, stopRecording]);

  const line = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (stage !== "idle") line.current?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  }, [index, stage]);

  // ---- what happens next -------------------------------------------------
  function play(i: number) {
    setAside(null);
    setAsking(false);
    setHeard(null);
    setIndex(i);
    setStage("reading");
    void store({ part, position: i });
    void reader.read(sections[i].spoken, () => (sections[i].question ? setStage("answering") : after(i)));
  }
  function after(i: number) {
    if (i < last) return play(i + 1);
    reader.stop();
    setStage("done");
    setAside(null);
    void store(part < t.parts ? { part: part + 1, position: 0 } : { status: "completed" });
  }
  function pick(choice: number) {
    const q = current.question;
    if (!q || (tried[index] ?? []).includes(choice)) return;
    const right = choice === q.answer;
    setHeard(null);
    setTried((all) => ({ ...all, [index]: [...(all[index] ?? []), choice] }));
    setStage("answering");
    const i = index;
    void reader.read(right ? `Correct. ${toSpeech(q.why)}` : "Not quite. Think again and choose another answer.", () => right && after(i));
  }
  function tell(a: Aside) {
    setAside(a);
    setAsking(false);
    void reader.read(`${toSpeech(a.text)}${a.general ? ` The following is general knowledge, not from your material. ${toSpeech(a.general)}` : ""}`, () => {});
  }
  function help({ key, title }: (typeof HELP)[number]) {
    const saved = extras.find((l) => l.variant === key);
    if (saved) return tell({ title, text: saved.content.text, citations: saved.citations });
    reader.pause();
    create.mutate({ part, variant: key }, { onSuccess: (l) => l.variant !== "lesson" && tell({ title, text: l.content.text, citations: l.citations }) });
  }
  function sendQuestion() {
    const q = question.trim();
    if (!q || ask.isPending || !talk.data) return;
    ask.mutate(
      { question: q, section_id: null, topic_id: t.id, scope: "auto", deep: false },
      {
        onSuccess: ({ answer }) => {
          setQuestion("");
          tell({ title: q, text: answer.content, general: answer.general_knowledge, citations: answer.citations });
        },
      },
    );
  }
  function record(what: "answer" | "ask") {
    if (!status.consent) return setNeedConsent(true);
    reader.pause();
    setHeard(null);
    purpose.current = what;
    void recorder.start();
  }
  function end() {
    reader.stop();
    recorder.cancel();
    setStage("idle");
    setAside(null);
    void store({ part, position: index, status: "ended" });
  }

  const busy = clips.sending || create.isPending || ask.isPending || recorder.state === "requesting";
  // Two voices at once would be confusing, so the lesson waits for the live conversation.
  const blocked = busy || recording || live;
  const waiting = stage === "answering" && !playing && reader.state !== "paused" && !aside;
  const problem = recorder.error ?? clips.error?.message ?? create.error?.message ?? ask.error?.message ?? talk.error?.message ?? reader.error;
  const phase: VoicePhase = recording
    ? recorder.speaking ? "user_speaking" : "listening"
    : busy || reader.state === "loading" ? "processing"
      : reader.state === "playing" ? "ai_speaking"
        : reader.state === "paused" ? "paused"
          : stage === "done" ? "completed"
            : problem ? "error"
              : waiting ? "waiting" : "idle";
  const label = clips.sending ? "Writing down what you said…" : create.isPending ? "Writing the explanation…" : ask.isPending ? "Looking for the answer…" : reader.state === "loading" ? "Preparing the voice…" : undefined;
  const started = stage !== "idle";

  const openIn = (citations: Citation[]) => (n: number) => {
    const section = citations.find((x) => x.number === n)?.section_id;
    if (section) navigate(`/learning/${c.id}?section=${section}`);
  };
  const recordButton = (what: "answer" | "ask", text: string): ReactNode =>
    recording ? (
      <Button size="sm" variant="danger" onClick={recorder.stop}>
        <Square /> Stop recording
      </Button>
    ) : (
      <Button size="sm" variant="secondary" disabled={busy || live || clips.failed} onClick={() => record(what)}>
        <Mic /> {text}
      </Button>
    );

  return (
    <>
      {t.parts > 1 && (
        <div role="group" aria-label="Parts" className="flex flex-wrap gap-1">
          {Array.from({ length: t.parts }, (_, i) => i + 1).map((n) => (
            <Button key={n} size="sm" variant={n === part ? "default" : "secondary"} aria-current={n === part ? "true" : undefined} onClick={() => n !== part && onPart(n)}>
              Part {n}
            </Button>
          ))}
        </div>
      )}
      <div className="sticky top-0 z-10 flex flex-col gap-3 bg-background py-2">
        <VoiceBar phase={phase} label={label} seconds={seconds} />
        <div className="flex flex-wrap gap-2" role="group" aria-label="Player">
          {!started ? (
            <Button disabled={blocked} onClick={() => play(index)}>
              <Play /> {index > 0 ? `Go on: ${sections[index].title}` : "Start"}
            </Button>
          ) : reader.state === "playing" ? (
            <Button onClick={reader.pause}>
              <Pause /> Pause
            </Button>
          ) : (
            reader.state === "paused" && (
              <Button disabled={blocked} onClick={reader.resume}>
                <Play /> Resume
              </Button>
            )
          )}
          {started && stage !== "done" && (
            <>
              {aside ? (
                <Button variant={reader.state === "idle" ? "default" : "secondary"} disabled={blocked} onClick={() => play(index)}>
                  <SkipForward /> Back to the lesson
                </Button>
              ) : (
                <Button variant="secondary" disabled={blocked} title="Goes to the next section" onClick={() => after(index)}>
                  <SkipForward /> Continue
                </Button>
              )}
              <Button variant="secondary" disabled={blocked} onClick={() => (aside ? tell(aside) : play(index))}>
                <RotateCcw /> Repeat
              </Button>
              <Button variant="secondary" onClick={end}>
                <Square /> Stop
              </Button>
            </>
          )}
        </div>
      </div>
      {reader.notice && <Alert tone="info">{reader.notice}</Alert>}
      {problem && (
        <Alert tone="error">
          {problem}{" "}
          {clips.failed && (
            <span className="mt-2 flex gap-2">
              <Button size="sm" onClick={clips.again}>Send it again</Button>
              <Button size="sm" variant="secondary" onClick={clips.drop}>Discard it</Button>
            </span>
          )}
          {[create.error, ask.error, clips.error].some((e) => e instanceof ApiError && ["api_key_missing", "invalid_api_key"].includes(e.code)) && (
            <Link to="/settings" className="font-medium underline">Open Settings</Link>
          )}
        </Alert>
      )}
      {notSaved && <p className="text-xs text-warning">Your position isn't saved yet. It is saved with the next section.</p>}
      {needConsent && !status.consent && <VoiceConsent status={status} />}

      {aside && (
        <Card className="flex flex-col gap-3 border-primary/40 p-5" role="group" aria-label={aside.title}>
          <h2 className="break-words text-sm font-semibold">{aside.title}</h2>
          <Markdown text={aside.text} onSource={openIn(aside.citations)} className="text-[15px]" />
          {aside.general && (
            <div className="rounded-lg border border-border p-3">
              <div className="mb-1 text-xs font-medium text-muted-foreground">Not from your material (general knowledge)</div>
              <Markdown text={aside.general} />
            </div>
          )}
        </Card>
      )}

      {stage === "done" ? (
        <Card className="flex flex-col gap-3 p-5 text-sm">
          <h2 className="font-semibold">{part < t.parts ? `Part ${part} is finished` : "You listened to the whole lesson"}</h2>
          <p className="text-muted-foreground">
            {part < t.parts ? "The next part goes on where this one ends." : "Explaining it in your own words shows what you really understood."}
          </p>
          <div className="flex flex-wrap gap-2">
            {part < t.parts ? (
              <Button onClick={() => onPart(part + 1)}>
                <SkipForward /> Go to part {part + 1}
              </Button>
            ) : (
              <>
                <Button asChild>
                  <Link to={`/learning/voice/${c.id}/${t.id}/explain`}>
                    <GraduationCap /> Now let me explain it
                  </Link>
                </Button>
                <Button variant="secondary" disabled={again.isPending} onClick={() => again.mutate(undefined, { onSuccess: onAgain })}>
                  <RotateCcw /> Listen again
                </Button>
              </>
            )}
          </div>
        </Card>
      ) : (
        <Card className="flex flex-col gap-3 p-5 text-sm">
          <h2 className="font-semibold">Need more?</h2>
          <div className="flex flex-wrap gap-2">
            {HELP.map((h) => (
              <Button key={h.key} size="sm" variant="secondary" disabled={blocked} onClick={() => help(h)}>
                <h.Icon /> {h.label}
              </Button>
            ))}
            <Button
              size="sm" variant="secondary" aria-expanded={asking} disabled={blocked}
              onClick={() => {
                reader.pause();
                setAsking(!asking);
              }}
            >
              <MessageCircleQuestion /> Ask a question
            </Button>
            <Button
              size="sm" variant="secondary" aria-expanded={live} disabled={recording || live}
              onClick={() => {
                if (!status.consent) return setNeedConsent(true);
                reader.pause();
                setLive(true);
              }}
            >
              <Mic /> Talk about it live
            </Button>
          </div>
          {asking && (
            <form
              className="flex flex-col gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                sendQuestion();
              }}
            >
              <label htmlFor="voice-question" className="font-medium">
                Your question
              </label>
              <textarea id="voice-question" rows={2} maxLength={2000} value={question} onChange={(e) => setQuestion(e.target.value)} className={`${FIELD} resize-y py-2`} placeholder="Say it or type it" />
              <div className="flex flex-wrap gap-2">
                {recordButton("ask", "Say your question")}
                <Button size="sm" type="submit" disabled={!question.trim() || blocked || !talk.data}>
                  <Send /> Ask
                </Button>
              </div>
            </form>
          )}
          <p className="text-xs text-muted-foreground">Another explanation is written once, for this whole {t.parts > 1 ? "part" : "topic"}, and then saved. A question is one AI call.</p>
          {status.natural_voice && (
            <label className="flex items-start gap-2 text-xs">
              <input type="checkbox" className="mt-0.5 size-3.5 shrink-0 accent-primary" checked={natural} onChange={(e) => setNatural(e.target.checked)} />
              <span>
                Use {status.provider_name}'s natural voice, from the next section on. It sends the text of the section to {status.provider_name} and costs money; each section is paid once and then kept. Your browser's voice is
                free.
              </span>
            </label>
          )}
        </Card>
      )}
      {live && <LiveTutor voiceSessionId={session.id} onClose={() => setLive(false)} />}

      <ol className="flex flex-col gap-3" aria-label="Lesson">
        {sections.map((s, i) => (
          <li
            key={s.key} ref={i === index ? line : undefined} aria-current={i === index && stage !== "done" ? "step" : undefined}
            className={cn("scroll-mt-40 rounded-xl border border-border bg-surface p-4", i === index && stage !== "done" ? "border-primary ring-1 ring-primary" : i > index && s.question && "hidden")}
          >
            <div className="flex items-start justify-between gap-2">
              <h3 className="text-sm font-semibold">{s.title}</h3>
              {i !== index && (
                <Button size="sm" variant="ghost" disabled={blocked} aria-label={`Read “${s.title}”`} onClick={() => play(i)}>
                  <Play />
                </Button>
              )}
            </div>
            <Markdown text={s.text} onSource={openIn(lesson.citations)} className="mt-1 text-[15px]" />
            {s.question && (
              <Answers
                section={s} onSource={openIn(lesson.citations)} tried={tried[i] ?? []} disabled={i !== index || !started || blocked} onPick={pick}
                action={i === index && started && !(tried[i] ?? []).includes(s.question.answer) && recordButton("answer", "Say your answer")}
                heard={i === index ? heard : null}
              />
            )}
          </li>
        ))}
      </ol>
    </>
  );
}

function Answers({
  section, tried, disabled, action, heard, onPick, onSource,
}: {
  section: SpokenSection;
  tried: number[];
  disabled: boolean;
  action: ReactNode;
  heard: string | null;
  onPick: (choice: number) => void;
  onSource: (n: number) => void;
}) {
  const q = section.question!;
  const solved = tried.includes(q.answer);
  return (
    <div className="mt-2 flex flex-col gap-2 text-sm">
      <div className="flex flex-col gap-1.5" role="group" aria-label="Answers">
        {q.options.map((o, i) => {
          const picked = tried.includes(i);
          return (
            <button
              key={o} type="button" disabled={disabled || solved || picked} onClick={() => onPick(i)}
              className={cn(
                "flex items-start gap-2 rounded-md border px-3 py-2 text-left",
                picked ? (i === q.answer ? "border-success/40 bg-success-soft" : "border-danger/40 bg-danger-soft") : "border-border enabled:hover:bg-muted",
              )}
            >
              <span className="font-semibold text-muted-foreground">{LETTERS[i]}</span>
              <span className="min-w-0 flex-1 break-words">{o}</span>
              {picked && (i === q.answer ? <Check className="size-4 text-success" aria-label="Correct" /> : <X className="size-4 text-danger" aria-label="Not correct" />)}
            </button>
          );
        })}
      </div>
      <div aria-live="polite" className="flex flex-col gap-2">
        {heard !== null && <p>I heard: "{heard}". Which answer is that? Say the letter, or choose it above.</p>}
        {solved ? <Markdown text={`**Correct.** ${q.why}`} onSource={onSource} /> : tried.length > 0 && <p className="text-danger">Not quite. Try another answer.</p>}
      </div>
      {action && <div>{action}</div>}
    </div>
  );
}

function useSavedSwitch(key: string): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(() => {
    try {
      return localStorage.getItem(key) === "1";
    } catch {
      return false;
    }
  });
  return [
    on,
    (value) => {
      setOn(value);
      try {
        localStorage.setItem(key, value ? "1" : "0");
      } catch {
        /* lasts until the page is closed */
      }
    },
  ];
}
