import { useState } from "react";
import { Link } from "react-router-dom";
import { actionLink, dateText, minutesText } from "@/components/learning/actions";
import { LEVEL_ORDER, LEVELS } from "@/components/learning/levels";
import { UnderstandingBadge } from "@/components/learning/UnderstandingBadge";
import { RATINGS } from "@/components/journal/fields";
import { Button } from "@/components/ui/button";
import type { LearningAnalytics, TopicProfile } from "@/types/analytics";
import type { Understanding } from "@/types/learning";

const PAGE = 15;
const FELT = { easy: "easy", ok: "OK", hard: "hard" };

/** Every topic with its evidence. Topics that aren't started are hidden until asked for. */
export function TopicTable({ data: a }: { data: LearningAnalytics }) {
  const [level, setLevel] = useState<Understanding | null>(null);
  const [shown, setShown] = useState(PAGE);
  const rows = a.topics
    .filter((t) => (level ? t.level === level : t.level !== "not_started"))
    .sort((x, y) => (y.last_studied ?? "").localeCompare(x.last_studied ?? ""));
  return (
    <div className="flex flex-col gap-4">
      <div role="group" aria-label="Filter by level" className="flex flex-wrap gap-2">
        {LEVEL_ORDER.map((l) => (
          <Button
            key={l}
            size="sm"
            variant={level === l ? "default" : "secondary"}
            aria-pressed={level === l}
            disabled={a.levels[l] === 0 && level !== l}
            title={LEVELS[l].rule}
            onClick={() => {
              setLevel(level === l ? null : l);
              setShown(PAGE);
            }}
          >
            {LEVELS[l].label} <span className="tabular-nums">{a.levels[l]}</span>
          </Button>
        ))}
      </div>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">You haven't started a topic yet.</p>
      ) : (
        <ul className="divide-y divide-border text-sm">
          {rows.slice(0, shown).map((t) => (
            <Profile key={t.topic_id} topic={t} many={a.collections.length > 1} />
          ))}
        </ul>
      )}
      {rows.length > shown && (
        <Button variant="secondary" size="sm" className="self-center" onClick={() => setShown(shown + PAGE)}>
          Show more ({rows.length - shown})
        </Button>
      )}
      <details className="text-sm">
        <summary className="cursor-pointer font-medium">How the level is calculated</summary>
        <dl className="mt-2 grid gap-x-4 gap-y-1 sm:grid-cols-[10rem_1fr]">
          {LEVEL_ORDER.map((l) => (
            <div key={l} className="contents">
              <dt>{LEVELS[l].label}</dt>
              <dd className="mb-1 text-muted-foreground">{LEVELS[l].rule}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-2 text-muted-foreground">
          The score is the average of your last answer to each question, the last review of each task and your last explanation. Repeating a question on the same day doesn't count, because the
          answer was just shown. English never changes it, and your own rating is shown beside it.
        </p>
      </details>
    </div>
  );
}

function Profile({ topic: t, many }: { topic: TopicProfile; many: boolean }) {
  const change = t.score !== null && t.previous_score !== null ? t.score - t.previous_score : 0;
  const facts = [
    t.quiz_average !== null && `Quiz ${t.quiz_average}% (${t.quizzes} taken)`,
    t.explanations > 0 && `Explained ${t.explanations}×${t.latest_explanation !== null ? `, last ${t.latest_explanation}%` : ""}${t.previous_explanation !== null ? ` (before ${t.previous_explanation}%)` : ""}`,
    t.tasks_reviewed > 0 && `Tasks checked: ${t.tasks_reviewed}`,
    t.minutes > 0 && `${minutesText(t.minutes)} in ${t.sessions} ${t.sessions === 1 ? "session" : "sessions"}`,
    t.last_studied && `Studied ${dateText(t.last_studied)}`,
    t.last_revised && `Revised ${dateText(t.last_revised)}`,
    t.own_rating !== null && `Your rating: ${RATINGS[t.own_rating - 1].toLowerCase()} (${t.own_rating} of 5)`,
    t.felt && `It felt ${FELT[t.felt]}`,
  ].filter(Boolean);
  return (
    <li className="py-3 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Link to={actionLink({ action: "study", ...t })} className="min-w-0 break-words font-medium hover:underline">
          {t.title}
        </Link>
        <UnderstandingBadge level={t.level} average={t.score} />
        {change !== 0 && (
          <span className="text-xs text-muted-foreground">
            {change > 0 ? "up" : "down"} from {t.previous_score}%
          </span>
        )}
        {many && <span className="break-words text-xs text-muted-foreground">{t.collection_title}</span>}
      </div>
      {facts.length > 0 && <p className="mt-1 break-words text-xs text-muted-foreground">{facts.join(" · ")}</p>}
    </li>
  );
}
