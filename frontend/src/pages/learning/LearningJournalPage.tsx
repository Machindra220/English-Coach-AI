import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { BookOpenText, CalendarDays, Gauge, Layers, NotebookPen, Plus, Sparkles } from "lucide-react";
import { Alert } from "@/components/Alert";
import { EntryCard } from "@/components/journal/EntryCard";
import { EntryEditor } from "@/components/journal/EntryEditor";
import { ReflectPanel } from "@/components/journal/ReflectPanel";
import { FIELD, KINDS, RATINGS, byDay, dayTitle } from "@/components/journal/fields";
import { StudioTabs } from "@/components/learning/StudioTabs";
import { PageContainer, PageHeader } from "@/components/PageHeader";
import { LoadError, Loading } from "@/components/QueryState";
import { SearchInput } from "@/components/SearchInput";
import { StatCard } from "@/components/StatCard";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useJournal, useJournalMutations, useJournalSummary } from "@/hooks/journalQueries";
import { useSettings, useUpdateSettings } from "@/hooks/queries";
import { useDebounced } from "@/hooks/useDebounced";
import type { EntryKind, JournalEntry, JournalFilter, JournalSummary } from "@/types/journal";

type Panel = "reflect" | "new" | JournalEntry | null;

/** The learning journal as a timeline. */
export function LearningJournalPage() {
  const [params, setParams] = useSearchParams();
  const [panel, setPanel] = useState<Panel>(params.has("reflect") ? "reflect" : params.has("new") ? "new" : null);
  const [filter, setFilter] = useState<JournalFilter>(() => ({ topic_id: Number(params.get("topic")) || undefined }));
  const [search, setSearch] = useState("");
  const [fresh, setFresh] = useState<number | null>(null);
  const summary = useJournalSummary();
  const q = useDebounced(search.trim(), 400);
  const journal = useJournal({ ...filter, q: q || undefined });
  const { update, remove } = useJournalMutations();

  const entries = journal.data?.pages.flatMap((p) => p.items) ?? [];
  const total = journal.data?.pages[0].total ?? 0;
  const filtered = Boolean(q) || Object.values(filter).some((v) => v !== undefined);
  const nothing = summary.data && summary.data.entries + summary.data.drafts === 0;
  const close = () => {
    setPanel(null);
    setParams({}, { replace: true });
  };
  const problem = update.error ?? remove.error;

  return (
    <PageContainer>
      <PageHeader
        title="Learning Journal"
        description="What you learned, day by day. Finished lessons, quizzes, tasks and revisions are added for you, without AI."
        actions={
          <>
            <Button variant="secondary" disabled={panel === "reflect"} onClick={() => setPanel("reflect")}>
              <Sparkles /> Help me reflect
            </Button>
            <Button disabled={panel === "new"} onClick={() => setPanel("new")}>
              <Plus /> New entry
            </Button>
          </>
        }
      />
      <StudioTabs />
      <div className="flex flex-col gap-6">
        {panel === "reflect" ? (
          <ReflectPanel
            onClose={close}
            onSaved={(e) => {
              setFresh(e.id);
              setFilter({});
              setSearch("");
              close();
            }}
          />
        ) : (
          panel && <EntryEditor key={panel === "new" ? "new" : panel.id} entry={panel === "new" ? null : panel} onClose={close} />
        )}
        {summary.data && !nothing && <Totals summary={summary.data} />}
        {!nothing && summary.data && <Filters summary={summary.data} filter={filter} onChange={setFilter} search={search} onSearch={setSearch} />}
        {problem && <Alert tone="error">{problem.message}</Alert>}
        {journal.error || summary.error ? (
          <LoadError error={journal.error ?? summary.error} />
        ) : !journal.data || !summary.data ? (
          <Loading />
        ) : nothing ? (
          panel === null && (
            <Card className="flex flex-col items-center gap-3 px-6 py-14 text-center">
              <NotebookPen className="size-8 text-muted-foreground" aria-hidden />
              <div className="text-sm font-medium">Your journal is empty</div>
              <p className="max-w-md text-sm text-muted-foreground">
                Complete a topic, a quiz or a hands-on task and an entry appears here. You can also write your own. What you did before the journal existed isn't filled in later.
              </p>
            </Card>
          )
        ) : entries.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            No entry matches.{" "}
            <button
              type="button"
              className="underline"
              onClick={() => {
                setFilter({});
                setSearch("");
              }}
            >
              Show all entries
            </button>
          </p>
        ) : (
          <div className="flex flex-col gap-6" aria-busy={journal.isPlaceholderData}>
            {filtered && (
              <p role="status" className="-mb-2 text-sm text-muted-foreground">
                {total} {total === 1 ? "entry" : "entries"} found
              </p>
            )}
            {byDay(entries).map((d) => (
              <section key={d.day} aria-label={dayTitle(d.day)} className="relative border-l-2 border-border pl-4 sm:pl-6">
                <span aria-hidden className="absolute -left-[5px] top-1.5 size-2 rounded-full bg-primary" />
                <h2 className="mb-2 text-sm font-semibold">{dayTitle(d.day)}</h2>
                <div className="flex flex-col gap-3">
                  {d.entries.map((e) => (
                    <EntryCard
                      key={e.id}
                      entry={update.isPending && update.variables.id === e.id ? { ...e, ...update.variables } : e}
                      open={e.id === fresh}
                      busy={remove.isPending && remove.variables === e.id}
                      onRate={(understanding) => update.mutate({ id: e.id, understanding })}
                      onDelete={() => remove.mutate(e.id)}
                      onEdit={() => {
                        setPanel(e);
                        window.scrollTo?.({ top: 0 });
                        document.querySelector("main")?.scrollTo?.({ top: 0 });
                      }}
                    />
                  ))}
                </div>
              </section>
            ))}
            {journal.hasNextPage && (
              <Button variant="secondary" className="self-center" disabled={journal.isFetchingNextPage} onClick={() => void journal.fetchNextPage()}>
                Show older entries
              </Button>
            )}
          </div>
        )}
        <AutomaticEntries />
      </div>
    </PageContainer>
  );
}

function Totals({ summary: s }: { summary: JournalSummary }) {
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <StatCard label="Entries" value={String(s.entries)} hint={s.drafts ? `and ${s.drafts} ${s.drafts === 1 ? "draft" : "drafts"}` : undefined} icon={BookOpenText} />
      <StatCard label="Days with entries" value={String(s.journal_days)} icon={CalendarDays} />
      <StatCard label="Topics covered" value={String(s.topics_covered)} icon={Layers} />
      <StatCard
        label="Your understanding"
        value={s.average_understanding === null ? "–" : `${s.average_understanding} of 5`}
        hint={s.rated_entries ? `Your own rating of ${s.rated_entries} ${s.rated_entries === 1 ? "entry" : "entries"}` : "Rate an entry to see it"}
        icon={Gauge}
      />
    </div>
  );
}

function Filters({ summary, filter, onChange, search, onSearch }: {
  summary: JournalSummary;
  filter: JournalFilter;
  onChange: (f: JournalFilter) => void;
  search: string;
  onSearch: (q: string) => void;
}) {
  const set = (change: JournalFilter) => onChange({ ...filter, ...change });
  const select = `${FIELD} h-9`;
  const active = Object.values(filter).filter((v) => v !== undefined).length;
  return (
    <div className="flex flex-col gap-3 text-sm" role="search" aria-label="Journal">
      <SearchInput label="Search the journal" placeholder="Search your entries" value={search} onChange={onSearch} />
      <details open={active > 0 || undefined}>
        <summary className="w-fit cursor-pointer text-muted-foreground hover:text-foreground">Filters{active > 0 && ` (${active})`}</summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label className="flex min-w-0 flex-col gap-1 text-xs text-muted-foreground">
            Type
            <select className={`${select} text-foreground`} value={filter.kind ?? ""} onChange={(e) => set({ kind: (e.target.value || undefined) as EntryKind | undefined })}>
              <option value="">All types</option>
              {Object.entries(KINDS).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex min-w-0 flex-col gap-1 text-xs text-muted-foreground">
            Course
            <select className={`${select} text-foreground`} value={filter.collection_id ?? ""} onChange={(e) => set({ collection_id: Number(e.target.value) || undefined })}>
              <option value="">All courses</option>
              {summary.collections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          </label>
          <label className="flex min-w-0 flex-col gap-1 text-xs text-muted-foreground">
            Topic
            <select className={`${select} text-foreground`} value={filter.topic_id ?? ""} onChange={(e) => set({ topic_id: Number(e.target.value) || undefined })}>
              <option value="">All topics</option>
              {summary.topics.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
              {filter.topic_id && !summary.topics.some((t) => t.id === filter.topic_id) && <option value={filter.topic_id}>This topic</option>}
            </select>
          </label>
          <label className="flex min-w-0 flex-col gap-1 text-xs text-muted-foreground">
            Your understanding
            <select className={`${select} text-foreground`} value={filter.understanding ?? ""} onChange={(e) => set({ understanding: Number(e.target.value) || undefined })}>
              <option value="">Any</option>
              {RATINGS.map((label, i) => (
                <option key={label} value={i + 1}>
                  {i + 1}, {label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex min-w-0 flex-col gap-1 text-xs text-muted-foreground">
            From
            <Input type="date" className="text-foreground" value={filter.start ?? ""} onChange={(e) => set({ start: e.target.value || undefined })} />
          </label>
          <label className="flex min-w-0 flex-col gap-1 text-xs text-muted-foreground">
            To
            <Input type="date" className="text-foreground" value={filter.end ?? ""} onChange={(e) => set({ end: e.target.value || undefined })} />
          </label>
        </div>
        {active > 0 && (
          <Button size="sm" variant="ghost" className="mt-2" onClick={() => onChange({})}>
            Clear filters
          </Button>
        )}
      </details>
    </div>
  );
}

function AutomaticEntries() {
  const { data } = useSettings();
  const update = useUpdateSettings();
  if (!data) return null;
  return (
    <label className="flex items-start gap-2.5 text-sm">
      <input type="checkbox" className="mt-0.5 size-4 accent-primary" checked={data.auto_journal} disabled={update.isPending} onChange={(e) => update.mutate({ auto_journal: e.target.checked })} />
      <span>
        Add entries automatically
        <span className="block text-muted-foreground">
          When you finish a topic, quiz, hands-on task or revision. They are put together from your saved results and use no AI. Entries you edited are never overwritten.
        </span>
        {update.error && <span className="block text-danger">{update.error.message}</span>}
      </span>
    </label>
  );
}
