import { useState } from "react";
import { WifiOff, X } from "lucide-react";
import { useConnection } from "@/lib/connection";

/** One line at the top of the page while the internet connection is missing or slow. */
export function ConnectionNotice() {
  const state = useConnection();
  const [hidden, setHidden] = useState(false);
  if (state === "ok" || (state === "slow" && hidden)) return null;
  return (
    <div role="status" className="flex items-center gap-2 border-b border-warning/30 bg-warning-soft px-4 py-2 text-sm">
      <WifiOff className="size-4 shrink-0 text-warning" aria-hidden />
      <span className="flex-1">
        {state === "offline"
          ? "No internet connection. What you've typed stays here. Voice and AI answers work again once you're back online."
          : "Your connection is slow. The app now waits longer for answers and sends less voice data."}
      </span>
      {state === "slow" && (
        <button className="rounded p-1 hover:bg-muted" onClick={() => setHidden(true)} aria-label="Hide this notice">
          <X className="size-4" />
        </button>
      )}
    </div>
  );
}
