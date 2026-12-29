import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, FolderOpen, NotebookPen } from "lucide-react";
import { Alert } from "@/components/Alert";
import { PageContainer } from "@/components/PageHeader";
import { LoadError, Loading } from "@/components/QueryState";
import { SegmentedTabs } from "@/components/SegmentedTabs";
import { AskPanel, type AskHandle } from "@/components/learning/AskPanel";
import { LessonView } from "@/components/learning/LessonView";
import { MaterialPanel } from "@/components/learning/MaterialPanel";
import { NotesPanel } from "@/components/learning/NotesPanel";
import { OutlinePanel } from "@/components/learning/OutlinePanel";
import { PlanOverview } from "@/components/learning/PlanOverview";
import { PlanSetup } from "@/components/learning/PlanSetup";
import { SectionReader } from "@/components/learning/SectionReader";
import { TopicList } from "@/components/learning/TopicList";
import { Button } from "@/components/ui/button";
import { isWorking, useCollection, useLearningSession, useOutline, usePlan, usePlanMutations, useSetPosition } from "@/hooks/learningQueries";
import { useStudyTimer } from "@/hooks/useStudyTimer";
import { cn } from "@/lib/utils";
import type { LearningCollection } from "@/types/learning";

type Tab = "outline" | "read" | "ask";
const TABS: { key: Tab; label: string }[] = [
  { key: "outline", label: "Contents" },
  { key: "read", label: "Learn" },
  { key: "ask", label: "Ask AI" },
];
type Side = "plan" | "outline";
const SIDES: { key: Side; label: string }[] = [
  { key: "plan", label: "Plan" },
  { key: "outline", label: "Outline" },
];

/** One collection: plan and outline, the lesson or section, and the tutor. On small screens these are tabs. */
export function LearningCollectionPage() {
  const id = Number(useParams().id);
  const { data, isLoading, error } = useCollection(id);
  if (!data) {
    return <PageContainer>{isLoading ? <Loading /> : <LoadError error={error ?? new Error("Collection not found.")} />}</PageContainer>;
  }
  return <Studio key={id} collection={data} />;
}

function Studio({ collection: c }: { collection: LearningCollection }) {
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState<Tab>("read");
  const outline = useOutline(c);
  const session = useLearningSession(c.id);
  const { mutate: savePosition } = useSetPosition();
  const tutor = useRef<AskHandle>(null);
  const scroller = useRef<HTMLDivElement>(null);

  const sections = useMemo(() => outline.data?.documents.flatMap((d) => d.sections) ?? [], [outline.data]);
  const plan = usePlan(c);
  const { pick } = usePlanMutations(c.id);
  const topics = plan.data?.topics ?? [];
  const topicId = Number(params.get("topic")) || null;
  const topicIndex = topics.findIndex((t) => t.id === topicId);
  const topic = topics[topicIndex];
  // The address says what is open. Without one: the plan if there is one, else where the learner was reading, else the start screen.
  const show: "lesson" | "plan" | "read" | "notes" | null = topicId
    ? "lesson"
    : params.get("view") === "notes"
      ? "notes"
      : params.get("section") || params.get("view") === "read"
        ? "read"
        : params.get("view") === "plan"
          ? "plan"
          : !plan.data && !plan.error
            ? null
            : topics.length > 0
              ? "plan"
              : session.isLoading
                ? null
                : session.data?.current_section_id
                  ? "read"
                  : "plan";
  const [chosenSide, setSide] = useState<Side | null>(null);
  const side = chosenSide ?? (show === "read" ? "outline" : "plan");
  const wanted = Number(params.get("section")) || session.data?.current_section_id || null;
  // Wait for the saved position, so the page doesn't open on the first section and then jump.
  const known = sections.find((s) => s.id === wanted) ?? (session.isLoading ? undefined : (sections.find((s) => s.has_text) ?? sections[0]));
  const current = show === "read" ? (known?.id ?? null) : null;
  const index = sections.findIndex((s) => s.id === current);
  const showMaterial = params.get("view") === "material" || (c.section_count === 0 && c.topic_count === 0 && !params.get("view") && !outline.isPlaceholderData);
  useStudyTimer({ collectionId: c.id, topicId: show === "lesson" ? (topic?.id ?? null) : null, active: !showMaterial && show !== null });
  const version = c.sources.map((s) => s.processed_at ?? "").join();

  const sessionId = session.data?.id;
  const saved = useRef<number | null>(null);
  useEffect(() => {
    if (!sessionId || current === null) return;
    if (saved.current === null && session.data?.current_section_id === current) saved.current = current;
    if (saved.current === current) return;
    saved.current = current;
    savePosition({ sessionId, sectionId: current });
  }, [sessionId, current, savePosition, session.data?.current_section_id]);

  const open = (to: Record<string, string>) => {
    setParams(to);
    setTab("read");
    setSide(null);
    pick.reset();
    scroller.current?.scrollTo?.({ top: 0 });
  };
  const from = topicId ?? (Number(params.get("from")) || null);
  const back = topics.find((t) => t.id === from);
  const select = (sectionId: number) => open({ section: String(sectionId), ...(from && { from: String(from) }) });
  const openTopic = (id: number) => open({ topic: String(id) });

  return (
    <div className="flex h-full flex-col">
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-border bg-surface px-4 py-3">
        <div className="min-w-0">
          <Link to="/learning" className="text-xs text-muted-foreground hover:text-foreground">
            ← AI Learning Studio
          </Link>
          <h1 className="truncate text-base font-semibold" title={c.title}>
            {c.title}
          </h1>
        </div>
        {(c.section_count > 0 || c.topic_count > 0) && (
          <span className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" aria-pressed={show === "notes"} onClick={() => open({ view: "notes" })}>
              <NotebookPen /> Notes
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setParams(showMaterial ? {} : { view: "material" })}>
              <FolderOpen /> {showMaterial ? "Back to learning" : "Material and privacy"}
            </Button>
          </span>
        )}
      </header>
      {showMaterial ? (
        <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
          <MaterialPanel collection={c} />
        </div>
      ) : (
        <>
          <div className="border-b border-border bg-surface px-4 py-2 lg:hidden">
            <SegmentedTabs label="View" tabs={TABS} value={tab} onChange={setTab} />
          </div>
          <div className="grid min-h-0 flex-1 lg:grid-cols-[15rem_minmax(0,1fr)_20rem] xl:grid-cols-[17rem_minmax(0,1fr)_24rem]">
            <div className={cn("min-h-0 overflow-y-auto border-border bg-surface p-3 lg:block lg:border-r", tab !== "outline" && "hidden")}>
              {c.section_count > 0 && (
                <div className="mb-3">
                  <SegmentedTabs label="Contents" tabs={SIDES} value={side} onChange={setSide} />
                </div>
              )}
              {side === "plan" ? (
                plan.data ? (
                  <TopicList plan={plan.data} current={topicId} onSelect={openTopic} onOverview={() => open({ view: "plan" })} />
                ) : plan.error ? (
                  <LoadError error={plan.error} />
                ) : (
                  <Loading />
                )
              ) : outline.error ? (
                <LoadError error={outline.error} />
              ) : outline.data ? (
                <OutlinePanel outline={outline.data} current={current} onSelect={select} />
              ) : (
                <Loading />
              )}
            </div>
            <div ref={scroller} className={cn("min-h-0 overflow-y-auto p-4 sm:p-6 lg:block", tab !== "read" && "hidden")}>
              {isWorking(c) && (
                <Alert className="mb-4">Some material is still being processed. You can already read and ask about what is ready.</Alert>
              )}
              {show === "read" ? (
                current === null ? (
                  <Loading />
                ) : (
                  <SectionReader
                    sectionId={current}
                    version={version}
                    previous={index > 0 ? sections[index - 1].id : null}
                    next={index < sections.length - 1 ? sections[index + 1].id : null}
                    onSelect={select}
                    onExplain={() => {
                      setTab("ask");
                      tutor.current?.ask("Explain this section in simple words");
                    }}
                    teaching={pick.isPending}
                    onTeach={() => pick.mutate(current, { onSuccess: (t) => openTopic(t.id) })}
                  >
                    {pick.isError && <Alert tone="error">{pick.error.message}</Alert>}
                    {back && (
                      <Button size="sm" variant="ghost" className="self-start" onClick={() => openTopic(back.id)}>
                        <ArrowLeft /> Back to the lesson: {back.title}
                      </Button>
                    )}
                  </SectionReader>
                )
              ) : show === "notes" ? (
                <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
                  <h2 className="text-lg font-semibold">Notes</h2>
                  <NotesPanel collectionId={c.id} onTopic={(id) => open({ topic: String(id), tab: "notes" })} />
                </div>
              ) : plan.error ? (
                <LoadError error={plan.error} />
              ) : !plan.data || show === null ? (
                <Loading />
              ) : show === "lesson" ? (
                topic ? (
                  <LessonView
                    key={topic.id}
                    collection={c}
                    topic={topic}
                    version={version}
                    previous={topics[topicIndex - 1] ?? null}
                    next={topics[topicIndex + 1] ?? null}
                    tab={(["practice", "tasks", "notes"] as const).find((x) => x === params.get("tab")) ?? "lesson"}
                    onTab={(x) => setParams({ topic: String(topic.id), ...(x !== "lesson" && { tab: x }) }, { replace: true })}
                    onTopic={openTopic}
                    onSection={select}
                    onAsk={() => {
                      setTab("ask");
                      // After the tab is visible on a small screen.
                      requestAnimationFrame(() => tutor.current?.focus());
                    }}
                  />
                ) : (
                  <Alert tone="warning" title="This topic is no longer in your plan">
                    <Button size="sm" variant="secondary" className="mt-2" onClick={() => open({ view: "plan" })}>
                      Open the plan
                    </Button>
                  </Alert>
                )
              ) : topics.length > 0 ? (
                <PlanOverview collection={c} plan={plan.data} sections={sections} onTopic={openTopic} onSection={select} />
              ) : (
                <PlanSetup collection={c} plan={plan.data} onDone={() => open({ view: "plan" })} onRead={() => open({ view: "read" })} />
              )}
            </div>
            <div className={cn("min-h-0 overflow-y-auto border-border bg-surface p-4 lg:block lg:border-l", tab !== "ask" && "hidden")}>
              <AskPanel
                ref={tutor}
                collection={c}
                session={session.data}
                sessionError={session.error}
                sectionId={current}
                sectionTitle={current === null ? null : (known?.title ?? null)}
                topic={topic}
                visible={tab === "ask"}
                onSource={select}
              />
            </div>
          </div>
        </>
      )}
    </div>
  );
}
