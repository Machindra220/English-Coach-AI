import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowDown, ArrowLeft, ArrowRight, CheckCircle2, Code2, GitBranch, Layers, Lightbulb, Loader2, MessageCircleQuestion, Mic, RefreshCw, RotateCcw, Sparkles, Volume2, Workflow } from "lucide-react";
import { Alert } from "@/components/Alert";
import { LoadError, Loading } from "@/components/QueryState";
import { SegmentedTabs } from "@/components/SegmentedTabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useCreateLesson, useLessons, usePlanMutations } from "@/hooks/learningQueries";
import { useSettings } from "@/hooks/queries";
import { useTeachbacks } from "@/hooks/voiceQueries";
import { cn } from "@/lib/utils";
import { ApiError } from "@/services/api/client";
import type { Explanation, LearningCollection, LearningTopic, Lesson, LessonVariant, MainLesson } from "@/types/learning";
import { ConsentStep } from "./AskPanel";
import { CheckQuestions } from "./CheckQuestions";
import { DiagramView } from "./DiagramView";
import { formatSmallUsd, formatTokens } from "./format";
import { Markdown } from "./Markdown";
import { NotesPanel, SaveNoteButton } from "./NotesPanel";
import { PracticeView } from "./PracticeView";
import { TopicResources } from "./Resources";
import { TasksView } from "./TasksView";

type Extra = Exclude<LessonVariant, "lesson">;
const EXTRAS: { key: Extra; label: string; Icon: typeof Sparkles; title: string }[] = [
  { key: "again", label: "Explain again", Icon: RotateCcw, title: "A different explanation" },
  { key: "simple", label: "Simplify", Icon: Lightbulb, title: "In the simplest words" },
  { key: "examples", label: "More examples", Icon: Layers, title: "More examples" },
  { key: "diagram", label: "Draw it", Icon: Workflow, title: "As a diagram" },
  { key: "code", label: "Explain the code", Icon: Code2, title: "The code step by step" },
  { key: "deep", label: "Deep dive", Icon: GitBranch, title: "Deep dive" },
];

export type TopicTab = "lesson" | "practice" | "tasks" | "notes";
const TABS: { key: TopicTab; label: string }[] = [
  { key: "lesson", label: "Lesson" },
  { key: "practice", label: "Practice" },
  { key: "tasks", label: "Hands-on" },
  { key: "notes", label: "Notes" },
];

/** One topic, taught step by step. Everything the AI wrote is saved, so opening it again is free. */
export function LessonView({
  collection: c,
  topic: t,
  version,
  previous,
  next,
  tab,
  onTab,
  onTopic,
  onSection,
  onAsk,
}: {
  collection: LearningCollection;
  topic: LearningTopic;
  version: string;
  previous: LearningTopic | null;
  next: LearningTopic | null;
  tab: TopicTab;
  onTab: (tab: TopicTab) => void;
  onTopic: (id: number) => void;
  onSection: (id: number) => void;
  onAsk: () => void;
}) {
  const [part, setPart] = useState(t.part);
  const { data, isLoading, error } = useLessons(t.id, part, version);
  const create = useCreateLesson(c.id, t.id);
  const { update } = usePlanMutations(c.id);
  const [extra, setExtra] = useState<Extra | null>(null);
  // Starts the lesson from its first step again.
  const [round, setRound] = useState(0);
  const journalOn = useSettings().data?.auto_journal;
  const top = useRef<HTMLElement>(null);

  const lesson = data?.lessons.find((l): l is MainLesson => l.variant === "lesson");
  const working = create.isPending ? create.variables : null;
  const toTop = () => top.current?.scrollIntoView?.({ block: "start" });
  const openPart = (n: number) => {
    setPart(n);
    setExtra(null);
    create.reset();
    update.mutate({ id: t.id, part: n, step: 0 });
    toTop();
  };
  const revise = () =>
    update.mutate(
      { id: t.id, status: "in_progress", part: 1, step: 0 },
      {
        onSuccess: () => {
          setPart(1);
          setRound(round + 1);
          toTop();
        },
      },
    );
  const write = (variant: LessonVariant, renew = false) => create.mutate({ part, variant, renew });
  const openExtra = (key: Extra) => {
    setExtra(key);
    create.reset();
    if (!data?.lessons.some((l) => l.variant === key)) write(key);
  };
  const settingsProblem = create.error instanceof ApiError && ["api_key_missing", "invalid_api_key"].includes(create.error.code);
  const problem = create.isError && (
    <Alert tone="error" title="Not written">
      {create.error.message} {settingsProblem && <Link to="/settings" className="font-medium underline">Open Settings</Link>}
    </Alert>
  );
  const shown = data?.lessons.find((l): l is Explanation => l.variant === extra);
  const about = EXTRAS.find((e) => e.key === extra);

  return (
    <article ref={top} aria-labelledby="topic-title" className="mx-auto flex min-h-full w-full max-w-3xl flex-col gap-5">
      <header className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          {t.module && <span className="break-words">{t.module}</span>}
          <span>About {t.minutes} min</span>
          {t.difficulty && <span className="capitalize">{t.difficulty}</span>}
          {t.status === "completed" && <Badge variant="success">Completed</Badge>}
          {t.status === "completed" && journalOn && update.isSuccess && update.variables.status === "completed" && (
            <Link to={`/learning/journal?topic=${t.id}`} className="font-medium text-primary underline">
              See it in your journal
            </Link>
          )}
        </div>
        <h2 id="topic-title" className="break-words text-xl font-semibold">
          {t.title}
        </h2>
        {t.objective && <p className="break-words text-sm text-muted-foreground">{t.objective}</p>}
        <div className="mt-1">
          <SegmentedTabs label="Topic" tabs={TABS} value={tab} onChange={onTab} />
        </div>
        <div className={cn("flex flex-wrap items-center gap-2", tab !== "lesson" && "hidden")}>
          {t.parts > 1 && (
            <div role="group" aria-label="Parts" className="flex flex-wrap gap-1">
              {Array.from({ length: t.parts }, (_, i) => i + 1).map((n) => (
                <Button key={n} size="sm" variant={n === part ? "default" : "secondary"} aria-current={n === part ? "true" : undefined} onClick={() => n !== part && openPart(n)}>
                  Part {n}
                </Button>
              ))}
            </div>
          )}
          {t.section_ids.length > 0 && (
            <Button size="sm" variant="ghost" onClick={() => onSection(t.section_ids[0])}>
              Read the original text
            </Button>
          )}
          {t.parts > 0 && <ByVoice collectionId={c.id} topicId={t.id} />}
        </div>
      </header>

      {tab === "practice" ? (
        <PracticeView collection={c} topic={t} />
      ) : tab === "tasks" ? (
        <TasksView collection={c} topic={t} />
      ) : tab === "notes" ? (
        <NotesPanel collectionId={c.id} topicId={t.id} />
      ) : isLoading ? (
        <Loading />
      ) : error ? (
        <LoadError error={error} />
      ) : t.parts === 0 ? (
        <Alert tone="warning">The text of this topic is no longer in your material. You can remove the topic in the plan overview.</Alert>
      ) : lesson ? (
        <>
          <Outdated lesson={lesson} busy={create.isPending} onRenew={() => write("lesson", true)} />
          {working?.variant === "lesson" && <Writing text="Writing a new version…" />}
          {extra === null && problem}
          <Steps
            key={`${part}.${round}.${lesson.created_at}`}
            lesson={lesson}
            start={t.status === "completed" ? Infinity : part === t.part ? t.step : 0}
            onStep={(step) => update.mutate({ id: t.id, part, step })}
            onSection={onSection}
          />
          <section aria-labelledby="more-help" className="flex flex-col gap-3 border-t border-border pt-5">
            <h3 id="more-help" className="text-sm font-semibold">
              Need another explanation?
            </h3>
            <div className="flex flex-wrap gap-2">
              {EXTRAS.filter((e) => e.key !== "code" || t.is_code).map(({ key, label, Icon }) => (
                <Button key={key} size="sm" variant="secondary" aria-pressed={extra === key} className={cn(extra === key && "border-primary text-primary")} disabled={create.isPending} onClick={() => openExtra(key)}>
                  <Icon /> {label}
                </Button>
              ))}
              <Button size="sm" variant="secondary" onClick={onAsk}>
                <MessageCircleQuestion /> Ask a question
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">Each is written once and then saved. Deep dive uses your analysis model and costs more.</p>
            {extra !== null && problem}
            {working && working.variant !== "lesson" && <Writing text="Writing the explanation…" />}
            {about && shown && (
              <section aria-label={about.title} className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="font-semibold">{about.title}</h4>
                  <span className="flex flex-wrap">
                    <SaveNoteButton
                      key={shown.created_at}
                      collectionId={c.id}
                      note={{ kind: "explanation", title: `${t.title}: ${about.title}`, body: shown.content.text, topic_id: t.id }}
                      sources={shown.citations}
                    />
                    <Button size="sm" variant="ghost" disabled={create.isPending} onClick={() => write(shown.variant, true)}>
                      <RefreshCw /> Write a different one
                    </Button>
                  </span>
                </div>
                {shown.outdated === "source" && <p className="text-sm text-warning">Your material changed after this was written.</p>}
                <Cited lesson={shown} onSection={onSection}>
                  {(open) => (
                    <>
                      {shown.content.diagram && <DiagramView diagram={shown.content.diagram} />}
                      <Markdown text={shown.content.text} onSource={open} className="text-[15px]" />
                    </>
                  )}
                </Cited>
              </section>
            )}
          </section>
          <TopicResources topicId={t.id} consent={c.consent.given} />
        </>
      ) : !c.consent.given ? (
        <ConsentStep collection={c} title="Learn this topic with AI" />
      ) : (
        <div className="flex flex-col items-start gap-3 rounded-xl border border-border bg-surface p-5 text-sm">
          {t.points.length > 0 && (
            <ul className="flex list-disc flex-col gap-1 pl-5">
              {t.points.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          )}
          {t.completion && <p className="break-words">Done when: {t.completion}</p>}
          <p className="text-muted-foreground">
            The tutor writes a lesson from {t.points.length > 0 ? "general knowledge" : "this part of your material"}: introduction, simple explanation, how it works, an example, an exercise and a short check.
            It is written once and saved, so you can open it again for free.
          </p>
          {problem}
          <Button disabled={create.isPending} onClick={() => write("lesson")}>
            {create.isPending ? <Loader2 className="animate-spin" /> : <Sparkles />} {create.isPending ? "Writing your lesson…" : t.parts > 1 ? `Start part ${part}` : "Start the lesson"}
          </Button>
          {create.isPending && (
            <p role="status" className="text-muted-foreground">
              This can take up to a minute. You can look at other topics meanwhile.
            </p>
          )}
        </div>
      )}

      <footer className="sticky -bottom-4 z-10 -mx-4 -mb-4 mt-auto flex items-center justify-between gap-2 border-t border-border bg-surface px-4 py-3 sm:-bottom-6 sm:-mx-6 sm:-mb-6 sm:px-6">
        <Button variant="secondary" disabled={!previous} title={previous?.title} aria-label="Previous topic" onClick={() => previous && onTopic(previous.id)}>
          <ArrowLeft /> <span className="hidden sm:inline">Previous</span>
        </Button>
        {t.status === "completed" ? (
          <Button variant="secondary" disabled={update.isPending} onClick={revise}>
            <RotateCcw /> Revise this topic
          </Button>
        ) : tab === "lesson" && part < t.parts && lesson ? (
          <Button onClick={() => openPart(part + 1)}>
            Go to part {part + 1} <ArrowRight />
          </Button>
        ) : (
          <Button disabled={update.isPending} onClick={() => update.mutate({ id: t.id, status: "completed" })}>
            <CheckCircle2 /> Mark as completed
          </Button>
        )}
        <Button variant={t.status === "completed" ? "default" : "secondary"} disabled={!next} title={next?.title} aria-label="Next topic" onClick={() => next && onTopic(next.id)}>
          <span className="hidden sm:inline">Next</span> <ArrowRight />
        </Button>
      </footer>
    </article>
  );
}

/** Listen to this topic or explain it. The last result is shown, so progress is visible where the learning happens. */
function ByVoice({ collectionId, topicId }: { collectionId: number; topicId: number }) {
  const last = useTeachbacks(topicId).data?.items[0];
  const path = `/learning/voice/${collectionId}/${topicId}`;
  return (
    <>
      <Button size="sm" variant="secondary" asChild>
        <Link to={`${path}/listen`}>
          <Volume2 /> Teach me by voice
        </Link>
      </Button>
      <Button size="sm" variant="secondary" asChild>
        <Link to={`${path}/explain`}>
          <Mic /> Let me explain it
        </Link>
      </Button>
      {last && (
        <span className="text-xs text-muted-foreground">
          Your last explanation: <b className="font-semibold tabular-nums">{last.overall}%</b> (attempt {last.number})
        </span>
      )}
    </>
  );
}

const Writing = ({ text }: { text: string }) => (
  <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
    <Loader2 className="size-4 animate-spin" /> {text}
  </p>
);

function Outdated({ lesson, busy, onRenew }: { lesson: MainLesson; busy: boolean; onRenew: () => void }) {
  if (!lesson.outdated) return null;
  return (
    <Alert tone={lesson.outdated === "source" ? "warning" : "info"} title={lesson.outdated === "source" ? "Your material changed after this lesson was written" : "This lesson was written with other settings"}>
      {lesson.outdated === "source" ? "It may not match the current text." : "Your level or AI model is different now, or the app has newer instructions for lessons."} You can keep it or have it written again.
      <div className="mt-2">
        <Button size="sm" variant="secondary" disabled={busy} onClick={onRenew}>
          <RefreshCw /> Write it again
        </Button>
      </div>
    </Alert>
  );
}

/** Content with its sources and what it cost. */
function Cited({ lesson: l, onSection, children }: { lesson: Lesson; onSection: (id: number) => void; children: (open: (n: number) => void) => ReactNode }) {
  const open = (n: number) => {
    const target = l.citations.find((x) => x.number === n)?.section_id;
    if (target) onSection(target);
  };
  const u = l.usage;
  return (
    <>
      {children(open)}
      <div className="flex flex-col gap-1.5 text-xs text-muted-foreground">
        {l.citations.length > 0 && (
          <details>
            <summary className="cursor-pointer">
              Sources in your material ({l.citations.length})
            </summary>
            <ul className="mt-1.5 flex flex-col gap-1">
              {l.citations.map((x) => (
                <li key={x.number}>
                  <button type="button" title={x.excerpt} disabled={!x.section_id} onClick={() => open(x.number)} className="break-words text-left enabled:hover:text-foreground">
                    <span className="mr-1.5 font-semibold text-primary">{x.number}</span>
                    {x.label}
                  </button>
                </li>
              ))}
            </ul>
          </details>
        )}
        <p>
          {l.citations.length > 0 ? "Text without a number is the tutor's own explanation." : "This is the AI's own explanation, without a source to check."} Written by {u.model}
          {u.input_tokens === null
            ? ", token count not reported"
            : `: ${formatTokens(u.input_tokens)} tokens in, ${formatTokens(u.output_tokens ?? 0)} out, est. ${formatSmallUsd(u.estimated_cost_usd)}`}
          .
        </p>
      </div>
    </>
  );
}

function Steps({ lesson: l, start, onStep, onSection }: { lesson: MainLesson; start: number; onStep: (step: number) => void; onSection: (id: number) => void }) {
  const steps = useMemo(() => stepsOf(l), [l]);
  const [step, setStep] = useState(Math.min(start, steps.length - 1));
  const latest = useRef<HTMLElement>(null);
  const moved = useRef(false);
  useEffect(() => {
    if (moved.current) latest.current?.scrollIntoView?.({ block: "start", behavior: "smooth" });
  }, [step]);
  const go = (n: number) => {
    moved.current = true;
    setStep(n);
    onStep(n);
  };
  return (
    <Cited lesson={l} onSection={onSection}>
      {(open) => (
        <div className="flex flex-col gap-7">
          {steps.slice(0, step + 1).map((s, i) => (
            <section key={s.title} ref={i === step ? latest : undefined} aria-label={s.title} className="flex scroll-mt-4 flex-col gap-2">
              <h3 className="font-semibold">{s.title}</h3>
              {s.body(open)}
            </section>
          ))}
          {step < steps.length - 1 && (
            <div className="flex flex-wrap items-center gap-3">
              <Button onClick={() => go(step + 1)}>
                <ArrowDown /> Continue: {steps[step + 1].title}
              </Button>
              <span className="text-xs text-muted-foreground">
                Step {step + 1} of {steps.length}
              </span>
              <Button size="sm" variant="ghost" onClick={() => go(steps.length - 1)}>
                Show all
              </Button>
            </div>
          )}
        </div>
      )}
    </Cited>
  );
}

function stepsOf(l: MainLesson): { title: string; body: (open: (n: number) => void) => ReactNode }[] {
  const c = l.content;
  const text = (t: string) => (open: (n: number) => void) => <Markdown text={t} onSource={open} className="text-[15px]" />;
  const list = (items: string[]) => (open: (n: number) => void) => (
    <ul className="flex list-disc flex-col gap-2 pl-5 text-[15px]">
      {items.map((m) => (
        <li key={m}>
          <Markdown text={m} onSource={open} />
        </li>
      ))}
    </ul>
  );
  return [
    c.introduction && { title: "What it is and why it matters", body: text(c.introduction) },
    c.simple && { title: "In simple words", body: text(c.simple) },
    c.how_it_works && { title: "How it works", body: text(c.how_it_works) },
    c.diagram && { title: "The picture", body: () => <DiagramView diagram={c.diagram!} /> },
    c.example && { title: "A practical example", body: text(c.example) },
    c.hands_on && { title: "Try it yourself", body: text(c.hands_on) },
    c.mistakes.length > 0 && { title: "Common mistakes", body: list(c.mistakes) },
    c.questions.length > 0 && { title: "Check yourself", body: (open: (n: number) => void) => <CheckQuestions questions={c.questions} onSource={open} /> },
    c.takeaways.length > 0 && { title: "Remember", body: list(c.takeaways) },
  ].filter((s) => !!s);
}
