import type { ReactElement } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { vi } from "vitest";

export function renderWithProviders(ui: ReactElement, { route = "/" } = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[route]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

type Handler = (init: RequestInit | undefined) => { status?: number; body?: unknown };

/** Installs a fetch mock keyed by "METHOD /api/path". */
export function mockBackend(routes: Record<string, Handler | object>) {
  const calls: { key: string; url: string; body: unknown; headers: Record<string, string> }[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    const key = `${(init?.method ?? "GET").toUpperCase()} ${url.split("?")[0]}`;
    const raw = init?.body;
    const body = raw == null ? undefined : typeof raw === "string" ? JSON.parse(raw) : raw;
    calls.push({ key, url, body, headers: Object.fromEntries(new Headers(init?.headers).entries()) });
    const route = routes[key];
    if (!route) return new Response(JSON.stringify({ error: { code: "not_found", message: key } }), { status: 404 });
    const res = typeof route === "function" ? (route as Handler)(init) : { body: route };
    return new Response(res.status === 204 ? null : JSON.stringify(res.body), { status: res.status ?? 200 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return { fetchMock, calls };
}

export const catalogFixture = {
  topics: [
    { key: "daily", title: "Daily English Conversation", description: "Everyday small talk" },
    { key: "office", title: "Office Communication", description: "Workplace talk" },
  ],
  levels: [
    { key: "beginner", title: "Beginner", description: "Simple words" },
    { key: "intermediate", title: "Intermediate", description: "Longer conversations" },
    { key: "advanced", title: "Advanced", description: "Complex discussions" },
  ],
  durations_min: [5, 10, 15],
  providers: [
    {
      id: "openai",
      name: "OpenAI",
      realtime_voice: true,
      pronunciation_assessment: false,
      realtime_models: [{ id: "gpt-realtime-2.1-mini", label: "GPT Realtime 2.1 mini", description: "Lower cost" }],
      transcription_models: [{ id: "gpt-4o-mini-transcribe", label: "GPT-4o mini Transcribe", description: "" }],
      voices: [{ id: "marin", label: "Marin", description: "" }],
      default_realtime_model: "gpt-realtime-2.1-mini",
      default_transcription_model: "gpt-4o-mini-transcribe",
      default_voice: "marin",
      analysis_models: [
        { id: "gpt-6.1-terra", label: "GPT-6.1 Terra", description: "Recommended" },
        { id: "gpt-6-luna", label: "GPT-6 Luna", description: "Cheaper" },
      ],
      default_analysis_model: "gpt-6.1-terra",
      key_help_url: "https://platform.openai.com/api-keys",
    },
    {
      id: "gemini",
      name: "Google Gemini",
      realtime_voice: true,
      pronunciation_assessment: false,
      realtime_models: [{ id: "gemini-4-live", label: "Gemini 4 Live", description: "" }],
      transcription_models: [{ id: "gemini-live-builtin", label: "Built into Gemini Live", description: "" }],
      voices: [
        { id: "Kore", label: "Kore", description: "Firm" },
        { id: "Puck", label: "Puck", description: "Upbeat" },
      ],
      default_realtime_model: "gemini-4-live",
      default_transcription_model: "gemini-live-builtin",
      default_voice: "Kore",
      analysis_models: [{ id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash-Lite", description: "" }],
      default_analysis_model: "gemini-3.5-flash-lite",
      key_help_url: "https://aistudio.google.com/app/apikey",
    },
  ],
  pricing: { version: "2026-12-08", note: "Estimates only.", realtime: {}, transcription_per_minute: {} },
};

export const settingsFixture = {
  preferred_provider: "openai",
  realtime_model: "gpt-realtime-2.1-mini",
  transcription_model: "gpt-4o-mini-transcribe",
  voice: "marin",
  default_level: "intermediate",
  default_duration_min: 10,
  mic_type: "laptop",
  analysis_model: "gpt-6.1-terra",
  auto_analyze: true,
  store_audio: false,
  presentation_coach: "female",
};

export const providerStatus = (status: string, extra: object = {}) => [
  {
    provider: "openai",
    name: "OpenAI",
    configured: status !== "not_configured",
    key_hint: status !== "not_configured" ? "…abcd" : null,
    status,
    last_validated_at: null,
    last_error: null,
    ...extra,
  },
  { provider: "gemini", name: "Google Gemini", configured: false, key_hint: null, status: "not_configured", last_validated_at: null, last_error: null },
];

export const comparisonFixture = {
  price_note: "Estimates only.",
  providers: [
    {
      id: "openai",
      name: "OpenAI",
      key_status: "valid",
      is_preferred: true,
      realtime_transport: "WebRTC (browser to OpenAI)",
      default_realtime_model: "gpt-realtime-2.1-mini",
      default_analysis_model: "gpt-6.1-terra",
      voices: 8,
      built_in_transcription: false,
      pronunciation_assessment: false,
      audio_in_per_million: 10,
      audio_out_per_million: 20,
      notes: ["Noise reduction for laptop or headset microphones."],
      usage: { sessions: 4, speaking_minutes: 31.5, estimated_cost_usd: 1.234, average_overall_score: 71.5, reports: 3, writing_submissions: 2, last_used_at: null },
    },
    {
      id: "gemini",
      name: "Google Gemini",
      key_status: "not_configured",
      is_preferred: false,
      realtime_transport: "WebSocket (browser to Google)",
      default_realtime_model: "gemini-4-live",
      default_analysis_model: "gemini-3.5-flash-lite",
      voices: 10,
      built_in_transcription: true,
      pronunciation_assessment: false,
      audio_in_per_million: 3,
      audio_out_per_million: 12,
      notes: ["Lower audio price per token than OpenAI's models."],
      usage: { sessions: 0, speaking_minutes: 0, estimated_cost_usd: 0, average_overall_score: null, reports: 0, writing_submissions: 0, last_used_at: null },
    },
  ],
};
