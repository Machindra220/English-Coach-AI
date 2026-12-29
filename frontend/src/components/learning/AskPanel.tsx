import { useEffect, useId, useImperativeHandle, useRef, useState, type FormEvent, type Ref } from "react";
import { Link } from "react-router-dom";
import { Loader2, MessageSquarePlus, Send, Sparkles } from "lucide-react";
import { Alert } from "@/components/Alert";
import { LoadError, Loading } from "@/components/QueryState";
import { Button } from "@/components/ui/button";
import { useAsk, useCollectionMutations, useLearningUsage, useNewConversation } from "@/hooks/learningQueries";
import { cn } from "@/lib/utils";
import { ApiError } from "@/services/api/client";
import type { AskIn, LearningCollection, LearningMessage, LearningSession, LearningTopic } from "@/types/learning";
import { ConsentNotice, SearchModeChoice } from "./ConsentNotice";
import { Markdown } from "./Markdown";
import { formatSmallUsd, formatTokens, titleOf } from "./format";
import { SaveNoteButton } from "./NotesPanel";

export interface AskHandle {
  ask: (question: string) => void;
  focus: () => void;
}

const SUGGESTIONS = [
  { label: "Explain simply", question: "Explain this in simple words" },
  { label: "Real-world example", question: "Give me a real-world example of this" },
  { label: "Key points", question: "What are the key points here?" },
];
const MAX = 8000;

export function AskPanel({
  ref,
  collection: c,
  session,
  sessionError,
  sectionId,
  sectionTitle,
  topic,
  visible,
  onSource,
}: {
  ref?: Ref<AskHandle>;
  collection: LearningCollection;
  session: LearningSession | undefined;
  sessionError: unknown;
  sectionId: number | null;
  sectionTitle: string | null;
  /** The open lesson. Questions are then about this topic. */
  topic?: LearningTopic;
  /** False while another tab is shown on a small screen. */
  visible: boolean;
  onSource: (sectionId: number) => void;
}) {
  if (!c.consent.given) return <ConsentStep collection={c} />;
  if (sessionError) return <LoadError error={sessionError} />;
  if (!session) return <Loading />;
  // A new conversation gets a clean form.
  return (
    <Conversation key={session.id} ref={ref} collection={c} session={session} sectionId={sectionId} sectionTitle={sectionTitle} topic={topic} visible={visible} onSource={onSource} />
  );
}

export function ConsentStep({ collection: c, title = "Ask AI about this material" }: { collection: LearningCollection; title?: string }) {
  const { update } = useCollectionMutations(c.id);
  return (
    <div className="flex flex-col gap-3">
      <h2 className="flex items-center gap-2 text-sm font-semibold">
        <Sparkles className="size-4 text-primary" /> {title}
      </h2>
      <p className="text-sm">Before the AI tutor starts, please check what is sent to {c.consent.provider_name}:</p>
      <ConsentNotice provider={c.consent.provider} providerName={c.consent.provider_name} mode={c.search_mode} />
      <SearchModeChoice value={c.search_mode} disabled={update.isPending} onChange={(search_mode) => update.mutate({ search_mode })} />
      {update.isError && <Alert tone="error">{update.error.message}</Alert>}
      <Button className="self-start" disabled={update.isPending} onClick={() => update.mutate({ consent: true })}>
        Agree and continue
      </Button>
    </div>
  );
}

function Conversation({
  ref,
  collection: c,
  session,
  sectionId,
  sectionTitle,
  topic,
  visible,
  onSource,
}: {
  ref?: Ref<AskHandle>;
  collection: LearningCollection;
  session: LearningSession;
  sectionId: number | null;
  sectionTitle: string | null;
  /** The open lesson. Questions are then about this topic. */
  topic?: LearningTopic;
  /** False while another tab is shown on a small screen. */
  visible: boolean;
  onSource: (sectionId: number) => void;
}) {
  const [text, setText] = useState("");
  const [scope, setScope] = useState<AskIn["scope"]>("auto");
  const [deep, setDeep] = useState(false);
  const ask = useAsk(c.id, session.id);
  const fresh = useNewConversation(c.id);
  const end = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const fieldId = useId();
  // A roadmap for a goal has no material; the tutor then answers from general knowledge.
  const hasMaterial = c.section_count > 0 || c.topic_count > 0;

  const send = (question: string) => {
    const q = question.trim();
    if (!q || ask.isPending || !hasMaterial) return;
    setText("");
    // On an error the question goes back into the box, unless something new was typed.
    ask.mutate({ question: q, section_id: topic ? null : sectionId, ...(topic && { topic_id: topic.id }), scope, deep }, { onError: () => setText((now) => now || q) });
  };
  useImperativeHandle(ref, () => ({ ask: send, focus: () => field.current?.focus() }));
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: "nearest" });
  }, [session.messages.length, ask.isPending, visible]);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    send(text);
  };
  const settingsProblem = ask.error instanceof ApiError && ["api_key_missing", "invalid_api_key"].includes(ask.error.code);

  return (
    <div className="flex min-h-full flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <Sparkles className="size-4 text-primary" /> Ask AI
        </h2>
        {session.messages.length > 0 && (
          <Button size="sm" variant="ghost" disabled={fresh.isPending || ask.isPending} onClick={() => fresh.mutate()} title="Starts empty, so earlier questions cost no tokens">
            <MessageSquarePlus /> New conversation
          </Button>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-4" aria-live="polite">
        {session.messages.length === 0 && !ask.isPending && (
          <p className="text-sm text-muted-foreground">
            {c.section_count > 0
              ? "Ask anything about your material. Answers use matching passages from it, and the numbers open the source."
              : "Ask anything about your goal. Answers come from the AI's general knowledge."}
          </p>
        )}
        {session.messages.map((m) => (
          <Message key={m.id} message={m} collectionId={c.id} topicId={topic?.id} onSource={onSource} />
        ))}
        {ask.isPending && (
          <>
            <Question text={ask.variables.question} />
            <div className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
              <Loader2 className="size-4 animate-spin" /> Reading the matching passages…
            </div>
          </>
        )}
        {ask.isError && (
          <Alert tone="error" title="No answer">
            {ask.error?.message} {settingsProblem && <Link to="/settings" className="font-medium underline">Open Settings</Link>}
          </Alert>
        )}
        <div ref={end} className="scroll-mb-52" />
      </div>
      <form onSubmit={onSubmit} className="sticky -bottom-4 -mx-4 -mb-4 flex flex-col gap-2 border-t border-border bg-surface p-4">
        {!ask.isPending && hasMaterial && (
          <div className="flex flex-wrap gap-1.5">
            {SUGGESTIONS.map((s) => (
              <button key={s.label} type="button" title={s.question} onClick={() => send(s.question)} className="rounded-full border border-border px-2.5 py-1 text-xs hover:bg-muted">
                {s.label}
              </button>
            ))}
          </div>
        )}
        <label htmlFor={fieldId} className="sr-only">
          Your question
        </label>
        <div className="flex items-end gap-2">
          <textarea
            id={fieldId}
            ref={field}
            rows={2}
            maxLength={MAX}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                send(text);
              }
            }}
            placeholder={hasMaterial ? "Ask a question, or paste code or an error" : "Add material first"}
            disabled={!hasMaterial}
            className="min-w-0 flex-1 resize-y rounded-md border border-border bg-surface px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
          />
          <Button type="submit" size="icon" aria-label="Send question" disabled={!text.trim() || ask.isPending || !hasMaterial}>
            <Send />
          </Button>
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
          <label className="flex min-w-0 items-center gap-1.5">
            <input
              type="checkbox"
              className="size-3.5 shrink-0 accent-primary"
              checked={scope === "section"}
              disabled={!topic && sectionId === null}
              onChange={(e) => setScope(e.target.checked ? "section" : "auto")}
            />
            <span className="truncate" title={topic?.title ?? sectionTitle ?? undefined}>
              Only the open {topic ? "topic" : "section"}
            </span>
          </label>
          <label className="flex items-center gap-1.5" title="Uses the analysis model from Settings for a longer answer. Costs more.">
            <input type="checkbox" className="size-3.5 accent-primary" checked={deep} onChange={(e) => setDeep(e.target.checked)} />
            Deep dive (costs more)
          </label>
        </div>
        <SessionUsage sessionId={session.id} />
      </form>
    </div>
  );
}

function SessionUsage({ sessionId }: { sessionId: number }) {
  const { data } = useLearningUsage({ sessionId });
  if (!data || data.calls === 0) return null;
  return (
    <p className="text-xs text-muted-foreground" title={data.note}>
      This conversation: {formatTokens(data.total_tokens)} tokens, est. {formatSmallUsd(data.estimated_cost_usd)}
      {data.unreported_calls > 0 && ` (${data.unreported_calls} calls without token counts)`}
    </p>
  );
}

const Question = ({ text }: { text: string }) => (
  <div className="ml-6 self-end whitespace-pre-wrap break-words rounded-lg bg-primary-soft px-3 py-2 text-sm">{text}</div>
);

function Message({
  message: m,
  collectionId,
  topicId,
  onSource,
}: {
  message: LearningMessage;
  collectionId: number;
  topicId?: number;
  onSource: (sectionId: number) => void;
}) {
  if (m.role === "user") return <Question text={m.content} />;
  const open = (n: number) => {
    const target = m.citations.find((c) => c.number === n)?.section_id;
    if (target) onSource(target);
  };
  const u = m.usage;
  return (
    <div className="flex flex-col gap-2 text-sm" data-testid="answer">
      {m.coverage === "none" && <Alert tone="warning">Your material doesn't cover this question.</Alert>}
      <Markdown text={m.content} onSource={open} />
      {m.coverage === "partial" && <p className="text-xs text-muted-foreground">Your material covers this only partly.</p>}
      {m.general_knowledge && (
        <div className="rounded-lg border border-border p-3">
          <div className="mb-1 text-xs font-medium text-muted-foreground">Not from your material (general knowledge)</div>
          <Markdown text={m.general_knowledge} />
        </div>
      )}
      {m.citations.length > 0 && (
        <ul className="flex flex-col gap-1" aria-label="Sources">
          {m.citations.map((c) => (
            <li key={c.number}>
              <button
                type="button"
                title={c.excerpt}
                disabled={!c.section_id}
                onClick={() => open(c.number)}
                className={cn("flex w-full gap-2 rounded px-1.5 py-1 text-left text-xs text-muted-foreground", c.section_id && "hover:bg-muted hover:text-foreground")}
              >
                <span className="font-semibold text-primary">{c.number}</span>
                <span className="min-w-0 break-words">{c.label}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-muted-foreground">
        {m.coverage === null && "From general knowledge"}
        {m.passages_sent !== null && m.coverage !== null && `${m.passages_sent} ${m.passages_sent === 1 ? "passage" : "passages"} sent`}
        {u &&
          (u.input_tokens === null
            ? ` · ${u.model} · token count not reported`
            : ` · ${formatTokens(u.input_tokens)} in, ${formatTokens(u.output_tokens ?? 0)} out · est. ${formatSmallUsd(u.estimated_cost_usd)} · ${u.model}`)}
      </p>
      <div className="-ml-3">
        <SaveNoteButton
          collectionId={collectionId}
          note={{ kind: "explanation", title: titleOf(m.content), body: [m.content, m.general_knowledge].filter(Boolean).join("\n\n"), topic_id: topicId }}
          sources={m.citations}
        />
      </div>
    </div>
  );
}
