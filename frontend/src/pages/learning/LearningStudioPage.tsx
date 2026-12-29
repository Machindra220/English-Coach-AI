import { Link } from "react-router-dom";
import { GraduationCap, Plus } from "lucide-react";
import { Alert } from "@/components/Alert";
import { PageContainer, PageHeader } from "@/components/PageHeader";
import { LoadError, Loading } from "@/components/QueryState";
import { formatSmallUsd, formatTokens, latestOf } from "@/components/learning/format";
import { ProgressLine } from "@/components/learning/ProgressLine";
import { StudioTabs } from "@/components/learning/StudioTabs";
import { ContinueCard, RevisionCard } from "@/components/learning/StudioCards";
import { SourceBadge } from "@/components/learning/SourceStatus";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useCollections, useLearningUsage } from "@/hooks/learningQueries";
import { useProviders, useSettings } from "@/hooks/queries";
import type { LearningCollection } from "@/types/learning";
import { formatDuration, formatRelativeDay } from "@/utils/format";

/** My Learning: the collections. */
export function LearningStudioPage() {
  const { data, isLoading, error } = useCollections();
  const settings = useSettings();
  const providers = useProviders();
  const key = providers.data?.find((p) => p.provider === settings.data?.preferred_provider);
  const items = data?.items ?? [];
  const latest = latestOf(items);

  return (
    <PageContainer>
      <PageHeader
        title="AI Learning Studio"
        description="Learn from your own books, notes, slides and code. Read section by section and ask an AI tutor that answers from your material."
        actions={
          items.length > 0 && (
            <Button asChild>
              <Link to="/learning/new">
                <Plus /> New collection
              </Link>
            </Button>
          )
        }
      />
      <StudioTabs />
      {key && key.status !== "valid" && (
        <Alert tone="warning" className="mb-4" title={`No working ${key.name} API key`}>
          You can add and read material, but Ask AI needs a key.{" "}
          <Link to="/settings" className="font-medium underline">
            Open Settings
          </Link>
        </Alert>
      )}
      {isLoading ? (
        <Loading />
      ) : error ? (
        <LoadError error={error} />
      ) : items.length === 0 ? (
        <Card className="flex flex-col items-center gap-3 px-6 py-14 text-center">
          <GraduationCap className="size-8 text-muted-foreground" />
          <div className="text-sm font-medium">No material yet</div>
          <p className="max-w-md text-sm text-muted-foreground">
            Add a PDF, Word, PowerPoint, Markdown or text file, or a public GitHub repository. You get lessons, quizzes and a tutor to ask. You can also start from a goal.
          </p>
          <Button asChild className="mt-2">
            <Link to="/learning/new">
              <Plus /> Add your first material
            </Link>
          </Button>
        </Card>
      ) : (
        <div className="flex flex-col gap-6">
          {latest && <ContinueCard collection={latest} />}
          <RevisionCard />
          <section aria-labelledby="collections">
            <h2 id="collections" className="mb-3 text-sm font-semibold">
              Your collections
            </h2>
            <div className="grid gap-3 md:grid-cols-2">
              {items.map((c) => (
                <CollectionCard key={c.id} collection={c} />
              ))}
            </div>
          </section>
          <UsageCard />
        </div>
      )}
    </PageContainer>
  );
}

function CollectionCard({ collection: c }: { collection: LearningCollection }) {
  return (
    <Card className="flex flex-col gap-3 p-4 text-sm" data-testid="collection">
      <div>
        <Link to={`/learning/${c.id}`} className="break-words text-base font-semibold hover:text-primary">
          {c.title}
        </Link>
        <div className="text-xs text-muted-foreground">
          {c.section_count > 0 && `${c.section_count.toLocaleString()} sections · `}{c.question_count.toLocaleString()} questions
          {c.last_active_at && ` · ${formatRelativeDay(c.last_active_at)}`}
        </div>
      </div>
      {c.topic_count > 0 && <ProgressLine done={c.completed_topic_count} total={c.topic_count} />}
      <ul className="flex flex-col gap-1.5">
        {c.sources.slice(0, 4).map((s) => (
          <li key={s.id} className="flex items-center justify-between gap-2">
            <span className="min-w-0 truncate text-muted-foreground" title={s.title}>
              {s.title}
            </span>
            <span className="shrink-0">
              <SourceBadge source={s} consent={c.consent.given} keywordOnly={c.search_mode === "keyword"} />
            </span>
          </li>
        ))}
        {c.sources.length > 4 && <li className="text-xs text-muted-foreground">and {c.sources.length - 4} more</li>}
        {c.sources.length === 0 && <li className="text-muted-foreground">{c.topic_count > 0 ? "Roadmap for a goal" : "No material yet"}</li>}
      </ul>
    </Card>
  );
}

function UsageCard() {
  const { data } = useLearningUsage();
  if (!data || data.calls === 0) return null;
  const audio = data.rows.some((r) => r.audio_seconds);
  return (
    <Card>
      <CardHeader>
        <CardTitle>AI usage in the Learning Studio</CardTitle>
        <CardDescription>
          {formatTokens(data.total_tokens)} tokens in {data.calls.toLocaleString()} calls, estimated {formatSmallUsd(data.estimated_cost_usd)}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="AI usage by task">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs text-muted-foreground">
                <th className="py-1.5 pr-3 font-medium">Task</th>
                <th className="px-3 font-medium">Model</th>
                <th className="px-3 text-right font-medium">Calls</th>
                {audio && <th className="px-3 text-right font-medium">Audio</th>}
                <th className="px-3 text-right font-medium">Tokens in</th>
                <th className="px-3 text-right font-medium">Tokens out</th>
                <th className="pl-3 text-right font-medium">Est. cost</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={`${r.operation} ${r.model}`} className="border-b border-border last:border-0">
                  <td className="py-1.5 pr-3">{r.label}</td>
                  <td className="whitespace-nowrap px-3 text-muted-foreground">{r.model}</td>
                  <td className="px-3 text-right tabular-nums">{r.calls.toLocaleString()}</td>
                  {audio && <td className="whitespace-nowrap px-3 text-right tabular-nums">{r.audio_seconds ? formatDuration(Math.round(r.audio_seconds)) : ""}</td>}
                  <td className="px-3 text-right tabular-nums">{formatTokens(r.input_tokens)}</td>
                  <td className="px-3 text-right tabular-nums">{formatTokens(r.output_tokens)}</td>
                  <td className="pl-3 text-right tabular-nums">{formatSmallUsd(r.estimated_cost_usd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-muted-foreground">
          {data.note}
          {audio && " Audio is measured in minutes and seconds, not in text tokens."}
          {data.unreported_calls > 0 && ` ${data.unreported_calls} calls had no token count and aren't included.`}
        </p>
      </CardContent>
    </Card>
  );
}
