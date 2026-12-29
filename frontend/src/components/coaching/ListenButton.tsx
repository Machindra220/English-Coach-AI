import { useEffect, useRef, useState } from "react";
import { Loader2, Square, Volume2 } from "lucide-react";
import { Button, type ButtonProps } from "@/components/ui/button";
import { useSettings } from "@/hooks/queries";
import { readAloud } from "@/lib/deviceVoice";

interface Props extends Pick<ButtonProps, "size" | "variant"> {
  /** The sentence to read. */
  text: string;
  /** The same sentence in the coach's voice. Only Gemini offers that; the backend generates it once and caches it. */
  src: string;
  label?: string;
}

/** Reads a sentence aloud: with Gemini in the coach's voice, otherwise (or if that fails) with the browser's voice. */
export function ListenButton({ text, src, label = "Listen", size = "sm", variant = "secondary" }: Props) {
  const coachVoice = useSettings().data?.preferred_provider === "gemini";
  const stopRef = useRef<(() => void) | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "playing">("idle");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => () => stopRef.current?.(), []);

  const withBrowserVoice = () => {
    stopRef.current = readAloud(text, {
      start: () => setState("playing"),
      end: () => setState("idle"),
      error: (message) => {
        setState("idle");
        setError(message);
      },
    }).stop;
  };

  const withCoachVoice = () => {
    const audio = new Audio(src);
    let over = false;
    const failed = () => {
      if (over) return;
      over = true;
      withBrowserVoice();
    };
    audio.onplaying = () => setState("playing");
    audio.onended = () => setState("idle");
    audio.onerror = failed;
    stopRef.current = () => {
      over = true;
      audio.pause();
      setState("idle");
    };
    audio.play().catch(failed);
  };

  const toggle = () => {
    if (state !== "idle") return stopRef.current?.();
    setError(null);
    setState("loading");
    if (coachVoice) withCoachVoice();
    else withBrowserVoice();
  };

  return (
    <>
      <Button type="button" size={size} variant={variant} onClick={toggle}>
        {state === "loading" ? <Loader2 className="animate-spin" /> : state === "playing" ? <Square /> : <Volume2 />}
        {state === "playing" ? "Stop" : label}
      </Button>
      {error && (
        <span role="alert" className="text-xs text-danger">
          {error}
        </span>
      )}
    </>
  );
}
