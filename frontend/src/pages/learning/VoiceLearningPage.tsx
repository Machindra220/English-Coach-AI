import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { GraduationCap, Mic, Volume2 } from "lucide-react";
import { Alert } from "@/components/Alert";
import { PageContainer, PageHeader } from "@/components/PageHeader";
import { LoadError, Loading } from "@/components/QueryState";
import { FIELD } from "@/components/journal/fields";
import { ConfirmButton } from "@/components/learning/ConfirmButton";
import { StudioTabs } from "@/components/learning/StudioTabs";
import { latestOf } from "@/components/learning/format";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useCollections, usePlan } from "@/hooks/learningQueries";
import { useRemoveVoiceSession, useVoiceOverview } from "@/hooks/voiceQueries";
import type { LearningCollection } from "@/types/learning";
import type { LearningVoiceSession } from "@/types/voice";
import { formatRelativeDay } from "@/utils/format";

const pathOf = (s: LearningVoiceSession) => `/learning/voice/${s.collection_id}/${s.topic_id}/${s.mode === "learn" ? "listen" : "explain"}`;

/** Choose a topic, then listen to it or explain it. */
export function VoiceLearningPage() {
  const collections = useCollections();
  const overview = useVoiceOverview();
  const remove = useRemoveVoiceSession();
  const error = collections.error ?? overview.error;
  const items = collections.data?.items.filter((c) => c.topic_count > 0) ?? [];
  return (
    <PageContainer>
      <PageHeader title="Voice Learning" description="Listen to a lesson, or explain a topic in your own words and see what you really understood." />
      <StudioTabs />
      {error ? (
        <LoadError error={error} />
      ) : !collections.data || !overview.data ? (
        <Loading />
      ) : (
        <div className="flex max-w-3xl flex-col gap-6 text-sm">
          {items.length === 0 ? (
            <Card className="flex flex-col items-start gap-3 p-5">
              <p>You need a learning plan first. Add your material and let the tutor make a plan, or start from a goal.</p>
              <Button asChild>
                <Link to="/learning">Go to your learning</Link>
              </Button>
            </Card>
          ) : (
            <Chooser collections={items} />
          )}
          {remove.isError && <Alert tone="error">{remove.error.message}</Alert>}
          {overview.data.unfinished.length > 0 && (
            <section aria-labelledby="unfinished">
              <h2 id="unfinished" className="mb-2 font-semibold">
                Not finished
              </h2>
              <ul className="divide-y divide-border rounded-xl border border-border bg-surface">
                {overview.data.unfinished.map((s) => (
                  <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 p-3.5">
                    <div className="min-w-0">
                      <div className="break-words font-medium">{s.topic_title}</div>
                      <div className="text-xs text-muted-foreground">
                        {s.mode === "learn" ? "Listening" : "Your explanation, not checked yet"} · {formatRelativeDay(s.updated_at)}
                      </div>
                    </div>
                    <span className="flex gap-2">
                      <Button size="sm" asChild>
                        <Link to={pathOf(s)}>Go on</Link>
                      </Button>
                      <ConfirmButton label={`Delete the session about ${s.topic_title}`} question="Delete this session and its text?" pending={remove.isPending} onConfirm={() => remove.mutate(s.id)}>
                        Delete
                      </ConfirmButton>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {overview.data.explanations.length > 0 && (
            <section aria-labelledby="explained">
              <h2 id="explained" className="mb-2 font-semibold">
                Your last explanations
              </h2>
              <ul className="divide-y divide-border rounded-xl border border-border bg-surface">
                {overview.data.explanations.map((x) => (
                  <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 p-3.5">
                    <div className="min-w-0">
                      {x.topic_id ? (
                        <Link to={`/learning/voice/${x.collection_id}/${x.topic_id}/explain`} className="break-words font-medium hover:text-primary">
                          {x.topic_title}
                        </Link>
                      ) : (
                        <span className="break-words font-medium">{x.topic_title}</span>
                      )}
                      <div className="text-xs text-muted-foreground">
                        Attempt {x.number} · {formatRelativeDay(x.created_at)}
                      </div>
                    </div>
                    <span className="font-semibold tabular-nums">{x.overall}%</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </PageContainer>
  );
}

function Chooser({ collections }: { collections: LearningCollection[] }) {
  const [id, setId] = useState(() => latestOf(collections)?.id ?? collections[0].id);
  const c = collections.find((x) => x.id === id) ?? collections[0];
  return (
    <Card className="flex flex-col gap-4 p-5">
      <div className="flex flex-col gap-1.5">
        <label htmlFor="voice-collection" className="font-medium">
          Learning collection
        </label>
        <select id="voice-collection" className={`${FIELD} h-9`} value={c.id} onChange={(e) => setId(Number(e.target.value))}>
          {collections.map((x) => (
            <option key={x.id} value={x.id}>
              {x.title}
            </option>
          ))}
        </select>
      </div>
      <TopicChoice key={c.id} collection={c} />
    </Card>
  );
}

function TopicChoice({ collection: c }: { collection: LearningCollection }) {
  const navigate = useNavigate();
  const plan = usePlan(c);
  const [chosen, setChosen] = useState(c.current_topic_id);
  const topics = plan.data?.topics ?? [];
  const topic = topics.find((t) => t.id === chosen) ?? topics[0];
  if (plan.error) return <LoadError error={plan.error} />;
  if (!plan.data) return <Loading />;
  if (!topic) return <p>This collection has no topics.</p>;
  const go = (mode: "listen" | "explain") => navigate(`/learning/voice/${c.id}/${topic.id}/${mode}`);
  return (
    <>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="voice-topic" className="font-medium">
          Topic
        </label>
        <select id="voice-topic" className={`${FIELD} h-9`} value={topic.id} onChange={(e) => setChosen(Number(e.target.value))}>
          {topics.map((t) => (
            <option key={t.id} value={t.id}>
              {t.title}
              {t.status === "completed" ? " (completed)" : ""}
            </option>
          ))}
        </select>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Mode Icon={Volume2} title="Teach me" text="The lesson is read to you section by section, with questions in between. Free with your browser's voice." onClick={() => go("listen")} />
        <Mode Icon={Mic} title="Let me explain" text="You explain the topic in your own words. The tutor shows what is right, missing or wrong." onClick={() => go("explain")} />
      </div>
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <GraduationCap className="size-4 shrink-0" aria-hidden /> What you understand and how you speak English are judged separately.
      </p>
    </>
  );
}

const Mode = ({ Icon, title, text, onClick }: { Icon: typeof Mic; title: string; text: string; onClick: () => void }) => (
  <button type="button" onClick={onClick} className="flex flex-col items-start gap-1.5 rounded-lg border border-border p-4 text-left transition-colors hover:border-primary hover:bg-primary-soft">
    <Icon className="size-5 text-primary" aria-hidden />
    <span className="font-semibold">{title}</span>
    <span className="text-muted-foreground">{text}</span>
  </button>
);
