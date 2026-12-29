import type { ActionTarget, LearningAction } from "@/types/analytics";

const LABELS: Record<LearningAction, string> = {
  study: "Open the lesson", listen: "Listen to it", explain: "Explain it", practise: "Take a quiz", task: "Do a hands-on task", revise: "Revise it",
};
export const actionLabel = (a: ActionTarget) => LABELS[a.action];

export function actionLink({ action, collection_id: c, topic_id: t }: Pick<ActionTarget, "action" | "collection_id" | "topic_id">): string {
  if (action === "listen" || action === "explain") return `/learning/voice/${c}/${t}/${action}`;
  const tab = { study: "", practise: "&tab=practice", revise: "&tab=practice", task: "&tab=tasks" }[action];
  return `/learning/${c}?topic=${t}${tab}`;
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
export const minutesText = (n: number) => (n > 0 && n < 1 ? "<1 min" : n >= 60 ? `${Math.floor(n / 60)} h ${Math.floor(n % 60)} min` : `${Math.floor(n)} min`);
export const dateText = (day: string) => new Date(`${day}T00:00:00`).toLocaleDateString(undefined, { dateStyle: "medium" });
