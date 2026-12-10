import { useTheme } from "@/theme/useTheme";
import type { ResolvedTheme } from "@/theme/theme";

/**
 * Chart roles per theme. Series hues follow the validated categorical order (blue, orange, aqua);
 * the dark column is the same hues stepped for the dark surface and validated against it
 * (dataviz validate_palette: all checks pass on #171a21).
 */
const PALETTES = {
  light: {
    grid: "#e4e4e7",
    axis: "#64748b",
    surface: "#ffffff",
    bar: "#4f46e5",
    series: { grammar: "#257de0", vocabulary: "#f47230", fluency: "#00b894" },
  },
  dark: {
    grid: "#2c313d",
    axis: "#9aa3b5",
    surface: "#171a21",
    bar: "#818cf8",
    series: { grammar: "#338ced", vocabulary: "#e76624", fluency: "#00a888" },
  },
} as const;

export type ChartPalette = (typeof PALETTES)[ResolvedTheme];

/** Light palette (for code outside React). */
export const CHART: ChartPalette = PALETTES.light;

export function chartPalette(theme: ResolvedTheme): ChartPalette {
  return PALETTES[theme];
}

export function scoreSeries(p: ChartPalette) {
  return [
    { key: "grammar", label: "Grammar", color: p.series.grammar },
    { key: "vocabulary", label: "Vocabulary", color: p.series.vocabulary },
    { key: "fluency", label: "Fluency", color: p.series.fluency },
  ] as const;
}

export const SCORE_SERIES = scoreSeries(PALETTES.light);

/** Colours for the current theme. */
export function useChartTheme() {
  const { theme } = useTheme();
  const palette = PALETTES[theme];
  return { ...palette, scoreSeries: scoreSeries(palette) };
}

export function shortDate(iso: string) {
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso);
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short" });
}
