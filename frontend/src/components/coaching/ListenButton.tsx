import { useEffect, useRef, useState } from "react";
import { Loader2, Square, Volume2 } from "lucide-react";
import { Button, type ButtonProps } from "@/components/ui/button";

/** Plays a sentence spoken by the coach's voice. The backend generates it once and caches it. */
export function ListenButton({ src, label = "Listen", size = "sm", variant = "secondary" }: { src: string; label?: string } & Pick<ButtonProps, "size" | "variant">) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "playing" | "error">("idle");

  useEffect(
    () => () => {
      audioRef.current?.pause();
      audioRef.current = null;
    },
    [],
  );

  const toggle = () => {
    if (state === "playing" || state === "loading") {
      audioRef.current?.pause();
      if (audioRef.current) audioRef.current.currentTime = 0;
      setState("idle");
      return;
    }
    let audio = audioRef.current;
    if (!audio || audio.dataset.src !== src) {
      audio?.pause();
      audio = new Audio(src);
      audio.dataset.src = src;
      audio.onplaying = () => setState("playing");
      audio.onended = () => setState("idle");
      audio.onerror = () => setState("error");
      audioRef.current = audio;
    }
    setState("loading");
    audio.play().catch(() => setState("error"));
  };

  return (
    <Button type="button" size={size} variant={variant} onClick={toggle} title={state === "error" ? "Couldn't play the audio. Check your API key and try again." : undefined}>
      {state === "loading" ? <Loader2 className="animate-spin" /> : state === "playing" ? <Square /> : <Volume2 />}
      {state === "playing" ? "Stop" : state === "error" ? "Retry audio" : label}
    </Button>
  );
}
