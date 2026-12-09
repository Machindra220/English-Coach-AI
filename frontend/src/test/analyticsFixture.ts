import type { Analytics } from "@/types/api";

const week = (i: number, minutes: number, sessions: number) => ({
  week_start: new Date(Date.UTC(2026, 10, 2 + i * 7)).toISOString().slice(0, 10),
  sessions,
  minutes,
  sentences_practised: 0,
  grammar: sessions ? 50 + i : null,
  vocabulary: sessions ? 55 : null,
  fluency: sessions ? 70 : null,
});

export const analyticsFixture: Analytics = {
  total_sessions: 5,
  total_minutes: 42.5,
  analysed_sessions: 4,
  streak: { current_days: 3, longest_days: 5, practiced_today: true, active_days_last_30: 9 },
  weekly: [week(0, 0, 0), week(1, 12, 2), week(2, 30.5, 3)],
  score_history: [1, 2, 3, 4].map((i) => ({
    session_id: i,
    date: new Date(Date.UTC(2026, 11, i)).toISOString(),
    topic_title: "Office Communication",
    overall: 50 + i * 5,
    grammar: 40 + i * 10,
    vocabulary: 55,
    fluency: 70,
  })),
  recurring_mistakes: [
    {
      category: "preposition",
      label: "Prepositions",
      total: 6,
      sessions: 4,
      to_practice: 5,
      learned: 1,
      recent_per_session: 1,
      earlier_per_session: 2,
      trend: "improving",
      example_original: "going office",
      example_corrected: "going to the office",
    },
  ],
  top_mistakes: [],
  mistakes: { total: 10, to_practice: 8, learned: 2, practised: 3, attempts: 6, correct_attempts: 4 },
  vocabulary_total: 7,
  vocabulary_learned: 3,
  improvement: [{ metric: "grammar", label: "Grammar", earlier: 50, recent: 70, change: 20, reports_compared: 2 }],
  recommendations: [
    {
      kind: "focus_category",
      title: "Focus on prepositions",
      detail: "This came up 6 times across 4 sessions.",
      action_label: "Practise these",
      action_url: "/mistakes?category=preposition",
    },
  ],
};
analyticsFixture.top_mistakes = analyticsFixture.recurring_mistakes;
