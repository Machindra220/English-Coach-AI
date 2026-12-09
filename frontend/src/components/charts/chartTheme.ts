/** Chart roles. Series hues follow the validated categorical order (blue, orange, aqua). */
export const CHART = {
  grid: "#e4e4e7",
  axis: "#64748b",
  surface: "#ffffff",
  bar: "#4f46e5",
  series: {
    grammar: "#257de0",
    vocabulary: "#f47230",
    fluency: "#00b894",
  },
} as const;

export const SCORE_SERIES = [
  { key: "grammar", label: "Grammar", color: CHART.series.grammar },
  { key: "vocabulary", label: "Vocabulary", color: CHART.series.vocabulary },
  { key: "fluency", label: "Fluency", color: CHART.series.fluency },
] as const;

export function shortDate(iso: string) {
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso);
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short" });
}
