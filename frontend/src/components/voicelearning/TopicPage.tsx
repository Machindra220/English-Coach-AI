import type { ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { PageContainer } from "@/components/PageHeader";
import { LoadError, Loading } from "@/components/QueryState";
import { ConsentStep } from "@/components/learning/AskPanel";
import { useCollection, usePlan } from "@/hooks/learningQueries";
import type { LearningCollection, LearningTopic } from "@/types/learning";

/** Loads the topic from the address, and asks for the consent to use its material. */
export function TopicPage({ title, children }: { title: string; children: (collection: LearningCollection, topic: LearningTopic) => ReactNode }) {
  const { id, topicId } = useParams();
  const { data: c, error } = useCollection(Number(id));
  if (!c) return <PageContainer>{error ? <LoadError error={error} /> : <Loading />}</PageContainer>;
  return (
    <WithTopic collection={c} topicId={Number(topicId)} title={title}>
      {children}
    </WithTopic>
  );
}

function WithTopic({ collection: c, topicId, title, children }: { collection: LearningCollection; topicId: number; title: string; children: (c: LearningCollection, t: LearningTopic) => ReactNode }) {
  const plan = usePlan(c);
  const t = plan.data?.topics.find((x) => x.id === topicId);
  return (
    <PageContainer>
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-5">
        <header>
          <Link to={`/learning/${c.id}?topic=${topicId}`} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeft className="size-4" /> Back to the topic
          </Link>
          <p className="mt-3 text-xs font-medium text-primary">{title}</p>
          <h1 className="break-words text-xl font-semibold">{t?.title ?? c.title}</h1>
          <p className="break-words text-sm text-muted-foreground">{c.title}</p>
        </header>
        {plan.error ? (
          <LoadError error={plan.error} />
        ) : !plan.data ? (
          <Loading />
        ) : !t ? (
          <LoadError error={new Error("This topic no longer exists.")} />
        ) : !c.consent.given ? (
          <div className="rounded-xl border border-border bg-surface p-5">
            <ConsentStep collection={c} title="Learn this topic with AI" />
          </div>
        ) : (
          children(c, t)
        )}
      </div>
    </PageContainer>
  );
}
