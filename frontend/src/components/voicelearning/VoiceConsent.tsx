import { Mic } from "lucide-react";
import { Alert } from "@/components/Alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useVoiceConsent } from "@/hooks/voiceQueries";
import type { VoiceStatusInfo } from "@/types/voice";

/** Asked once per AI provider, before the first recording. */
export function VoiceConsent({ status: s }: { status: VoiceStatusInfo }) {
  const consent = useVoiceConsent();
  return (
    <Card className="flex flex-col gap-3 p-5 text-sm">
      <h2 className="flex items-center gap-2 font-semibold">
        <Mic className="size-4 text-primary" /> Before you speak
      </h2>
      <ul className="flex list-disc flex-col gap-1 pl-5 text-muted-foreground">
        <li>Your recording is sent to {s.provider_name} to be written down. It isn't stored in this app.</li>
        <li>The text is stored on this computer, so you can go on later. You can correct it, and delete it at any time.</li>
        <li>To check an explanation, its text and the key points of the topic are sent to {s.provider_name} once.</li>
        <li>The microphone is on only while you see "Recording". Your accent is never judged.</li>
        {s.provider === "gemini" ? (
          <li>
            With a <b>free-tier</b> Gemini key, Google may use what you send to improve its products and people may review it.
          </li>
        ) : (
          <li>OpenAI doesn't train on API data by default and may keep it for up to 30 days to check for abuse.</li>
        )}
      </ul>
      {consent.isError && <Alert tone="error">{consent.error.message}</Alert>}
      <Button className="self-start" disabled={consent.isPending} onClick={() => consent.mutate(true)}>
        I agree, turn on recording
      </Button>
    </Card>
  );
}
