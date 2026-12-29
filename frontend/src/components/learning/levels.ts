import type { Understanding } from "@/types/learning";

/** From low to high, with the rule in words. The rules themselves are in backend/app/learning/mastery.py. */
export const LEVELS: Record<Understanding, { variant: "neutral" | "primary" | "success" | "warning" | "danger"; label: string; rule: string }> = {
  not_started: { variant: "neutral", label: "Not started", rule: "No lesson opened and nothing answered yet." },
  learning: { variant: "neutral", label: "Learning", rule: "Started, but too few checked results to say more. One result alone is never enough." },
  needs_practice: { variant: "danger", label: "Needs practice", rule: "Your latest results average below 60%." },
  developing: { variant: "warning", label: "Developing", rule: "60% to 79%, or higher with too few results or only one kind of result." },
  proficient: { variant: "primary", label: "Proficient", rule: "At least 80% from 5 or more results of two kinds: quiz, hands-on task, explanation." },
  strong: { variant: "success", label: "Strong understanding", rule: "Proficient, and right in your own words on at least two different days." },
};
export const LEVEL_ORDER = Object.keys(LEVELS) as Understanding[];
