import type { GoalActivity, GoalIn, GoalMetric, LearningGoal } from "@/types/analytics";
import { plural } from "@/components/learning/actions";

export const METRICS: Record<GoalMetric, { label: string; one: string; many: string }> = {
  minutes: { label: "minutes of study", one: "minute", many: "minutes" },
  topics: { label: "topics completed", one: "topic", many: "topics" },
  explanations: { label: "topics explained aloud", one: "explanation", many: "explanations" },
  quizzes: { label: "quizzes", one: "quiz", many: "quizzes" },
  revisions: { label: "revisions by reading", one: "revision", many: "revisions" },
};
export const ACTIVITIES: Record<GoalActivity, string> = {
  lesson: "Reading lessons", listen: "Listening to lessons", explain: "Explaining aloud", quiz: "Quizzes", task: "Hands-on tasks", revision: "Revision",
};
export const targetText = (g: Pick<LearningGoal, "metric" | "target" | "period">) =>
  g.metric && g.target ? `${plural(g.target, METRICS[g.metric].one, METRICS[g.metric].many)} a ${g.period}` : "";

export function toInput(g: LearningGoal): GoalIn {
  const { title, period, metric, target, collection_id, topic_scope, topic_ids, target_date, activity } = g;
  return { title, period, metric, target, collection_id, topic_scope, topic_ids, target_date, activity };
}
