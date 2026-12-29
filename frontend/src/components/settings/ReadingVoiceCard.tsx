import { useEffect, useRef, useState } from "react";
import { Square, Volume2 } from "lucide-react";
import { Alert } from "@/components/Alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TEST_SENTENCE, englishVoices, pickVoice, readAloud, savedVoice, saveVoice, useVoices } from "@/lib/deviceVoice";

const AUTOMATIC = "automatic";

/** Which voice of this browser the Listen buttons use. */
export function ReadingVoiceCard() {
  const voices = useVoices();
  const english = englishVoices(voices);
  const [chosen, setChosen] = useState(savedVoice);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const stopRef = useRef<(() => void) | null>(null);
  useEffect(() => () => stopRef.current?.(), []);

  const voice = pickVoice(voices, chosen);
  const known = english.some((v) => v.voiceURI === chosen);

  const choose = (value: string) => {
    const id = value === AUTOMATIC ? "" : value;
    stopRef.current?.();
    saveVoice(id);
    setChosen(id);
    setError(null);
  };

  const test = () => {
    if (playing) return stopRef.current?.();
    setError(null);
    setPlaying(true);
    stopRef.current = readAloud(TEST_SENTENCE, {
      end: () => setPlaying(false),
      error: (message) => {
        setPlaying(false);
        setError(message);
      },
    }).stop;
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2">Reading voice</CardTitle>
        <CardDescription>
          The Listen buttons use a computer-generated voice of this browser. It is free and uses no AI tokens. With Gemini, the coach's
          AI voice is used and this one takes over if it isn't available. Saved in this browser.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {english.length === 0 ? (
          <Alert tone="info" title="No English voice found">
            On Windows, add one under Settings → Time &amp; language → Speech → Add voices, then restart the browser.
          </Alert>
        ) : (
          <div className="flex flex-col gap-2 sm:max-w-md">
            <Label htmlFor="reading-voice">Voice</Label>
            <div className="flex gap-2">
              <Select value={known ? chosen : AUTOMATIC} onValueChange={choose}>
                <SelectTrigger id="reading-voice" aria-label="Voice">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={AUTOMATIC}>Automatic</SelectItem>
                  {english.map((v) => (
                    <SelectItem key={v.voiceURI} value={v.voiceURI}>
                      {v.name}
                      {v.localService ? "" : " (online)"}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button type="button" variant="secondary" onClick={test}>
                {playing ? <Square /> : <Volume2 />} {playing ? "Stop" : "Test"}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              {!voice
                ? "Only online voices were found. Choose one to use it: the text is then sent to the maker of your browser."
                : voice.localService
                  ? `Uses ${voice.name}. The text stays on this computer.`
                  : "Online voice: the text is sent to the maker of your browser, not to your AI provider."}
            </p>
          </div>
        )}
        {error && <Alert tone="error">{error}</Alert>}
      </CardContent>
    </Card>
  );
}
