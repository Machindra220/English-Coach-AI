import { useState } from "react";
import { Link } from "react-router-dom";
import { BookOpen, CheckCircle2, Mic, RotateCcw } from "lucide-react";
import { ListenButton } from "@/components/coaching/ListenButton";
import { PageContainer, PageHeader } from "@/components/PageHeader";
import { LoadError, Loading } from "@/components/QueryState";
import { SearchInput } from "@/components/SearchInput";
import { SegmentedTabs } from "@/components/SegmentedTabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useDebounced } from "@/hooks/useDebounced";
import { useSetVocabularyStatus, useVocabulary } from "@/hooks/queries";
import { api } from "@/services/api/endpoints";
import type { VocabularyNotebookItem, VocabularyStatus } from "@/types/api";
import { formatRelativeDay } from "@/utils/format";

type Tab = VocabularyStatus | "all";
const TABS: { key: Tab; label: string }[] = [
  { key: "new", label: "To learn" },
  { key: "learned", label: "Learned" },
  { key: "all", label: "All" },
];

/** Vocabulary notebook: better words and phrases your coach suggested, from every report. */
export function VocabularyPage() {
  const [tab, setTab] = useState<Tab>("new");
  const [search, setSearch] = useState("");
  const q = useDebounced(search.trim(), 300);
  const { data, isLoading, error } = useVocabulary(tab, q || undefined);

  return (
    <PageContainer>
      <PageHeader
        title="Vocabulary"
        description="Better words and phrases your coach suggested in your feedback reports. Listen to the example, try it in your next conversation, then mark it learned."
      />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <SegmentedTabs label="Word status" tabs={TABS} value={tab} onChange={setTab} counts={data ? data.counts : undefined} />
        <SearchInput value={search} onChange={setSearch} placeholder="Search words" label="Search words" />
      </div>
      {isLoading ? (
        <Loading />
      ) : error ? (
        <LoadError error={error} />
      ) : data!.items.length === 0 ? (
        <Card className="flex flex-col items-center gap-3 px-6 py-14 text-center">
          <BookOpen className="size-8 text-muted-foreground" />
          <div className="text-sm font-medium">
            {q ? "No words match your search" : tab === "learned" ? "No words marked as learned yet" : "No new words yet"}
          </div>
          {!q && tab !== "learned" && (
            <>
              <p className="max-w-sm text-sm text-muted-foreground">After each analysed session, suggested words and phrases appear here.</p>
              <Button asChild className="mt-2">
                <Link to="/practice">
                  <Mic /> Start a voice session
                </Link>
              </Button>
            </>
          )}
        </Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {data!.items.map((v) => (
            <WordCard key={v.id} item={v} />
          ))}
        </div>
      )}
    </PageContainer>
  );
}

function WordCard({ item: v }: { item: VocabularyNotebookItem }) {
  const setStatus = useSetVocabularyStatus();
  return (
    <Card className="flex flex-col gap-2 p-4 text-sm" data-testid="word">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="text-base font-semibold text-primary">{v.suggestion}</div>
          <div className="text-xs text-muted-foreground">
            instead of <span className="line-through">{v.original_phrase}</span>
          </div>
        </div>
        {v.status === "learned" && <Badge variant="success">Learned</Badge>}
      </div>
      <p className="text-muted-foreground">{v.meaning}</p>
      <p className="italic">“{v.example}”</p>
      {v.when_to_use && <p className="text-xs text-muted-foreground">Use it: {v.when_to_use}</p>}
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <ListenButton text={v.example || v.suggestion} src={api.vocabularySpeechUrl(v.id)} label="Listen to example" />
        {v.status === "new" ? (
          <Button size="sm" variant="secondary" onClick={() => setStatus.mutate({ id: v.id, status: "learned" })} disabled={setStatus.isPending}>
            <CheckCircle2 /> Mark as learned
          </Button>
        ) : (
          <Button size="sm" variant="secondary" onClick={() => setStatus.mutate({ id: v.id, status: "new" })} disabled={setStatus.isPending}>
            <RotateCcw /> Learn again
          </Button>
        )}
        <Link to={`/history/${v.session_id}`} className="ml-auto text-xs text-muted-foreground hover:text-foreground">
          {v.session_topic} · {formatRelativeDay(v.session_started_at)}
        </Link>
      </div>
    </Card>
  );
}
