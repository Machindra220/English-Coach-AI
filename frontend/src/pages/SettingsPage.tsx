import { useState, type FormEvent } from "react";
import { ExternalLink, KeyRound, Loader2, RefreshCw, ShieldCheck, Trash2 } from "lucide-react";
import { Alert } from "@/components/Alert";
import { PageContainer, PageHeader } from "@/components/PageHeader";
import { LoadError, Loading } from "@/components/QueryState";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ReadingVoiceCard } from "@/components/settings/ReadingVoiceCard";
import { VoiceConsentCard } from "@/components/settings/VoiceConsentCard";
import { UsageCard } from "@/components/settings/UsageCard";
import type { ThemePreference } from "@/theme/theme";
import { useTheme } from "@/theme/useTheme";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useCatalog, useProviderKeyMutations, useProviders, useSettings, useUpdateSettings } from "@/hooks/queries";
import type { Catalog, ModelOption, ProviderStatus, UserSettings } from "@/types/api";
import { formatDateTime } from "@/utils/format";
import { ComparisonCard, ProviderChoiceCard } from "@/components/settings/ProviderCards";

export function SettingsPage() {
  const catalog = useCatalog();
  const settings = useSettings();
  const providers = useProviders();

  if (catalog.isLoading || settings.isLoading || providers.isLoading)
    return (
      <PageContainer>
        <Loading />
      </PageContainer>
    );
  const err = catalog.error ?? settings.error ?? providers.error;
  if (err)
    return (
      <PageContainer>
        <LoadError error={err} />
      </PageContainer>
    );

  const providerCatalog = catalog.data!.providers.find((p) => p.id === settings.data!.preferred_provider) ?? catalog.data!.providers[0];
  const statusOf = (id: string) => providers.data!.find((p) => p.provider === id)!;

  return (
    <PageContainer>
      <PageHeader title="Settings" description="Choose your AI provider, connect your keys and choose how your coach sounds." />
      <div className="flex flex-col gap-6">
        <ProviderChoiceCard providers={catalog.data!.providers} statuses={providers.data!} preferred={providerCatalog.id} />
        {catalog.data!.providers.map((p) => (
          <ApiKeyCard key={p.id} status={statusOf(p.id)} helpUrl={p.key_help_url} />
        ))}
        <VoicePreferencesCard
          key={providerCatalog.id}
          providerId={providerCatalog.id}
          settings={settings.data!}
          realtimeModels={providerCatalog.realtime_models}
          transcriptionModels={providerCatalog.transcription_models}
          voices={providerCatalog.voices}
          durations={catalog.data!.durations_min}
        />
        <ReadingVoiceCard />
        <VoiceConsentCard />
        <FeedbackCard settings={settings.data!} analysisModels={providerCatalog.analysis_models} />
        <AppearanceCard />
        <ComparisonCard />
        <UsageCard />
        <CostCard pricing={catalog.data!.pricing} />
      </div>
    </PageContainer>
  );
}

function StatusBadge({ status }: { status: ProviderStatus["status"] }) {
  if (status === "valid") return <Badge variant="success">Connected</Badge>;
  if (status === "invalid") return <Badge variant="danger">Key rejected</Badge>;
  if (status === "unchecked") return <Badge variant="warning">Not verified</Badge>;
  return <Badge variant="neutral">Not connected</Badge>;
}

const KEY_COPY: Record<string, { intro: string; prefix: string; placeholder: string }> = {
  openai: {
    intro: "You use your own OpenAI account; usage is billed by OpenAI. API access is separate from a ChatGPT subscription.",
    prefix: "sk-",
    placeholder: "sk-...",
  },
  gemini: {
    intro:
      "You use your own Google AI Studio key; usage is billed by Google (a free tier is available, and Google may use free-tier data to improve its products).",
    prefix: "AIza",
    placeholder: "AIza...",
  },
};

function ApiKeyCard({ status, helpUrl }: { status: ProviderStatus; helpUrl: string }) {
  const { save, test, remove } = useProviderKeyMutations(status.provider);
  const [key, setKey] = useState("");
  const [editing, setEditing] = useState(!status.configured);
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const busy = save.isPending || test.isPending || remove.isPending;

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setMessage(null);
    try {
      await save.mutateAsync(key);
      setKey("");
      setEditing(false);
      setMessage({ tone: "success", text: "Key verified and saved. You're ready to practise." });
    } catch (err) {
      setMessage({ tone: "error", text: (err as Error).message });
    }
  };

  const onTest = async () => {
    setMessage(null);
    try {
      await test.mutateAsync();
      setMessage({ tone: "success", text: "Connection works." });
    } catch (err) {
      setMessage({ tone: "error", text: (err as Error).message });
    }
  };

  const onRemove = async () => {
    setMessage(null);
    try {
      await remove.mutateAsync();
      setEditing(true);
      setMessage({ tone: "success", text: "Key removed from this computer." });
    } catch (err) {
      setMessage({ tone: "error", text: (err as Error).message });
    }
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-3">
          <CardTitle as="h2" className="flex items-center gap-2">
            <KeyRound className="size-4" /> {status.name} API key
          </CardTitle>
          <StatusBadge status={status.status} />
        </div>
        <CardDescription>
          {KEY_COPY[status.provider]?.intro ?? `You use your own ${status.name} account; usage is billed by ${status.name}.`}{" "}
          <a href={helpUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
            Create a key <ExternalLink className="size-3" />
          </a>
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {status.configured && !editing && (
          <div className="flex flex-col gap-3 rounded-lg border border-border bg-muted/50 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-sm">
              <div className="font-mono">
                {KEY_COPY[status.provider]?.prefix ?? ""}
                {status.key_hint}
              </div>
              <div className="mt-0.5 text-xs text-muted-foreground">
                {status.last_validated_at ? `Last checked ${formatDateTime(status.last_validated_at)}` : "Not checked yet"}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" size="sm" onClick={() => void onTest()} disabled={busy}>
                {test.isPending ? <Loader2 className="animate-spin" /> : <RefreshCw />} Test
              </Button>
              <Button variant="secondary" size="sm" onClick={() => setEditing(true)} disabled={busy}>
                Replace
              </Button>
              <Button variant="ghost" size="sm" onClick={() => void onRemove()} disabled={busy} className="text-danger hover:bg-danger-soft">
                <Trash2 /> Remove
              </Button>
            </div>
          </div>
        )}

        {status.status === "invalid" && status.last_error && !message && (
          <Alert tone="error" title="The saved key no longer works">
            {status.last_error}
          </Alert>
        )}

        {editing && (
          <form onSubmit={(e) => void onSubmit(e)} className="flex flex-col gap-2">
            <Label htmlFor={`api-key-${status.provider}`}>{status.name} API key</Label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                id={`api-key-${status.provider}`}
                type="password"
                autoComplete="off"
                spellCheck={false}
                placeholder={KEY_COPY[status.provider]?.placeholder ?? ""}
                value={key}
                onChange={(e) => setKey(e.target.value)}
                className="font-mono"
              />
              <div className="flex gap-2">
                <Button type="submit" disabled={busy || key.trim().length < 20} aria-label={`Verify & save ${status.name} key`}>
                  {save.isPending && <Loader2 className="animate-spin" />} {save.isPending ? "Verifying…" : "Verify & save"}
                </Button>
                {status.configured && (
                  <Button type="button" variant="ghost" onClick={() => setEditing(false)} disabled={busy}>
                    Cancel
                  </Button>
                )}
              </div>
            </div>
            <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
              <ShieldCheck className="mt-px size-3.5 shrink-0" />
              The key is checked with {status.name} first, then stored encrypted on this computer's backend. It is never sent to or
              kept in the browser.
            </p>
          </form>
        )}

        {message && <Alert tone={message.tone}>{message.text}</Alert>}
      </CardContent>
    </Card>
  );
}

function AppearanceCard() {
  const { preference, setPreference } = useTheme();
  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2">Appearance</CardTitle>
        <CardDescription>Saved in this browser. You can also switch with the sun/moon button in the menu.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-5 sm:grid-cols-2">
        <OptionSelect
          id="theme"
          label="Theme"
          value={preference}
          options={[
            { value: "system", label: "Same as my system", hint: "Follows your computer's light or dark setting." },
            { value: "light", label: "Light" },
            { value: "dark", label: "Dark" },
          ]}
          onChange={(v) => setPreference(v as ThemePreference)}
        />
      </CardContent>
    </Card>
  );
}

function OptionSelect({
  id,
  label,
  value,
  options,
  onChange,
  disabled,
}: {
  id: string;
  label: string;
  value: string;
  options: { value: string; label: string; hint?: string }[];
  onChange: (v: string) => void;
  disabled?: boolean;
}) {
  const current = options.find((o) => o.value === value);
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      <Select value={value} onValueChange={onChange} disabled={disabled}>
        <SelectTrigger id={id} aria-label={label}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {current?.hint && <p className="text-xs text-muted-foreground">{current.hint}</p>}
    </div>
  );
}

function VoicePreferencesCard({
  providerId,
  settings,
  realtimeModels,
  transcriptionModels,
  voices,
  durations,
}: {
  providerId: string;
  settings: UserSettings;
  realtimeModels: ModelOption[];
  transcriptionModels: ModelOption[];
  voices: ModelOption[];
  durations: number[];
}) {
  const update = useUpdateSettings();
  const set = (patch: Partial<UserSettings>) => update.mutate(patch);
  const toOpts = (list: ModelOption[]) => list.map((m) => ({ value: m.id, label: m.label, hint: m.description }));

  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2">Coach preferences</CardTitle>
        <CardDescription>
          Options for {providerId === "gemini" ? "Google Gemini" : "OpenAI"}. Changes apply to your next practice session.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-5 sm:grid-cols-2">
        <OptionSelect id="realtime-model" label="Conversation model" value={settings.realtime_model} options={toOpts(realtimeModels)} onChange={(v) => set({ realtime_model: v })} disabled={update.isPending} />
        <OptionSelect id="voice" label="Coach voice" value={settings.voice} options={toOpts(voices)} onChange={(v) => set({ voice: v })} disabled={update.isPending} />
        <OptionSelect id="transcription-model" label="Transcription model (your speech)" value={settings.transcription_model} options={toOpts(transcriptionModels)} onChange={(v) => set({ transcription_model: v })} disabled={update.isPending} />
        <OptionSelect
          id="default-duration"
          label="Default session length"
          value={String(settings.default_duration_min)}
          options={Array.from(new Set([...durations, settings.default_duration_min])).sort((a, b) => a - b).map((d) => ({ value: String(d), label: `${d} minutes` }))}
          onChange={(v) => set({ default_duration_min: Number(v) })}
          disabled={update.isPending}
        />
        <OptionSelect
          id="default-level"
          label="Your English level"
          value={settings.default_level}
          options={[
            { value: "beginner", label: "Beginner" },
            { value: "intermediate", label: "Intermediate" },
            { value: "advanced", label: "Advanced" },
          ]}
          onChange={(v) => set({ default_level: v as UserSettings["default_level"] })}
          disabled={update.isPending}
        />
        <OptionSelect
          id="mic-type"
          label="Microphone and noise reduction"
          value={settings.mic_type}
          options={[
            { value: "auto", label: "Automatic", hint: "Recognises a headset or a laptop microphone and reduces background noise to match. Recommended." },
            { value: "laptop", label: "Laptop or desk microphone", hint: "Noise reduction tuned for built-in and desk mics." },
            { value: "headset", label: "Headset or earbuds", hint: "Noise reduction tuned for a mic close to your mouth. Best accuracy." },
            { value: "off", label: "Browser noise suppression", hint: "Uses your browser's noise suppression instead. Try this if words get cut off." },
          ]}
          onChange={(v) => set({ mic_type: v as UserSettings["mic_type"] })}
          disabled={update.isPending}
        />
        <OptionSelect
          id="presentation-coach"
          label="Presentation coach"
          value={settings.presentation_coach}
          options={[
            { value: "female", label: "Female coach", hint: "Illustrated coach shown in the AI Presentation Coach." },
            { value: "male", label: "Male coach", hint: "Illustrated coach shown in the AI Presentation Coach." },
          ]}
          onChange={(v) => set({ presentation_coach: v as UserSettings["presentation_coach"] })}
          disabled={update.isPending}
        />
        <div className="flex flex-col gap-2">
          <Label>Audio recording</Label>
          <p className="text-sm text-muted-foreground">Off. Audio is never stored; only the text transcript is saved locally.</p>
        </div>
        {update.error && (
          <Alert tone="error" className="sm:col-span-2">
            {(update.error as Error).message}
          </Alert>
        )}
      </CardContent>
    </Card>
  );
}

function FeedbackCard({ settings, analysisModels }: { settings: UserSettings; analysisModels: ModelOption[] }) {
  const update = useUpdateSettings();
  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2">Feedback reports</CardTitle>
        <CardDescription>
          After a session, your transcript (text only) is sent to your AI provider to check grammar, vocabulary and fluency. In Sentence
          Practice, your recording is sent for transcription and then discarded.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-5 sm:grid-cols-2">
        <OptionSelect
          id="analysis-model"
          label="Analysis model"
          value={settings.analysis_model}
          options={analysisModels.map((m) => ({ value: m.id, label: m.label, hint: m.description }))}
          onChange={(v) => update.mutate({ analysis_model: v })}
          disabled={update.isPending}
        />
        <OptionSelect
          id="auto-analyze"
          label="Create a report"
          value={settings.auto_analyze ? "auto" : "manual"}
          options={[
            { value: "auto", label: "Automatically after each session", hint: "Sessions where you said very little are skipped." },
            { value: "manual", label: "Only when I ask", hint: "Use “Analyse this session” in Practice History." },
          ]}
          onChange={(v) => update.mutate({ auto_analyze: v === "auto" })}
          disabled={update.isPending}
        />
        {update.error && (
          <Alert tone="error" className="sm:col-span-2">
            {(update.error as Error).message}
          </Alert>
        )}
      </CardContent>
    </Card>
  );
}

function CostCard({ pricing }: { pricing: Catalog["pricing"] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2">Usage cost estimates</CardTitle>
        <CardDescription>{pricing.note}</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs text-muted-foreground">
                <th className="py-2 pr-4 font-medium">Model (per 1M tokens)</th>
                <th className="py-2 pr-4 font-medium">Audio in</th>
                <th className="py-2 pr-4 font-medium">Audio out</th>
                <th className="py-2 pr-4 font-medium">Text in</th>
                <th className="py-2 font-medium">Text out</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(pricing.realtime).map(([model, p]) => (
                <tr key={model} className="border-b border-border last:border-0">
                  <td className="py-2 pr-4 font-mono text-xs">{model}</td>
                  <td className="py-2 pr-4">${p.audio_in}</td>
                  <td className="py-2 pr-4">${p.audio_out}</td>
                  <td className="py-2 pr-4">${p.text_in}</td>
                  <td className="py-2">${p.text_out}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {pricing.text && Object.keys(pricing.text).length > 0 && (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th className="py-2 pr-4 font-medium">Analysis model (per 1M tokens)</th>
                  <th className="py-2 pr-4 font-medium">Input</th>
                  <th className="py-2 pr-4 font-medium">Cached input</th>
                  <th className="py-2 font-medium">Output</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(pricing.text).map(([model, p]) => (
                  <tr key={model} className="border-b border-border last:border-0">
                    <td className="py-2 pr-4 font-mono text-xs">{model}</td>
                    <td className="py-2 pr-4">${p.text_in}</td>
                    <td className="py-2 pr-4">${p.text_cached_in}</td>
                    <td className="py-2">${p.text_out}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-3 text-xs text-muted-foreground">
          Price table dated {pricing.version}. Models not listed show no estimate. Each session's estimate appears in Practice History.
        </p>
      </CardContent>
    </Card>
  );
}
