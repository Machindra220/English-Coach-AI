import { Alert } from "@/components/Alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useVoiceConsent, useVoiceStatus } from "@/hooks/voiceQueries";

/** Shown once recordings are allowed, to take that back. */
export function VoiceConsentCard() {
  const { data: s } = useVoiceStatus();
  const consent = useVoiceConsent();
  if (!s || (!s.consent && !consent.isSuccess)) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2">Recordings in Voice Learning</CardTitle>
        <CardDescription>
          {s.consent
            ? `You allowed sending your recordings to ${s.provider_name}, so that they can be written down. They aren't stored in this app.`
            : "Recordings are switched off. You are asked again before the next one."}
        </CardDescription>
      </CardHeader>
      {s.consent && (
        <CardContent className="flex flex-col items-start gap-3">
          {consent.isError && <Alert tone="error">{consent.error.message}</Alert>}
          <Button variant="secondary" disabled={consent.isPending} onClick={() => consent.mutate(false)}>
            Don't allow recordings any more
          </Button>
        </CardContent>
      )}
    </Card>
  );
}
