import { useEffect, useRef, type RefObject } from "react";
import { faceBox } from "@/services/vision/signals";
import type { Conditions, FrameObservation } from "@/services/vision/types";

const POSE_LINKS: [number, number][] = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [24, 26], [25, 27], [26, 28],
];

/**
 * Draws what the coach can see (skeleton, face box, hands) over the mirrored
 * video. Reads the latest landmarks from a ref in its own animation frame, so it
 * never re-renders React.
 */
export function LandmarkOverlay({
  latest,
  enabled,
}: {
  latest: RefObject<{ obs: FrameObservation | null; conditions: Conditions | null }>;
  enabled: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!enabled) return;
    const el = canvas.current;
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const c = canvas.current;
      const obs = latest.current?.obs;
      if (!c) return;
      const ctx = c.getContext("2d");
      if (!ctx) return;
      const w = c.clientWidth, h = c.clientHeight;
      if (c.width !== w || c.height !== h) {
        c.width = w;
        c.height = h;
      }
      ctx.clearRect(0, 0, w, h);
      if (!obs) return;
      // The video uses object-cover: map normalised coordinates the same way.
      const s = Math.max(w / obs.width, h / obs.height);
      const ox = (w - obs.width * s) / 2, oy = (h - obs.height * s) / 2;
      const X = (x: number) => ox + x * obs.width * s;
      const Y = (y: number) => oy + y * obs.height * s;

      if (obs.pose) {
        ctx.strokeStyle = "rgba(129, 140, 248, 0.9)";
        ctx.lineWidth = 3;
        for (const [a, b] of POSE_LINKS) {
          const p = obs.pose[a], q = obs.pose[b];
          if (!p || !q || (p.visibility ?? 1) < 0.6 || (q.visibility ?? 1) < 0.6) continue;
          ctx.beginPath();
          ctx.moveTo(X(p.x), Y(p.y));
          ctx.lineTo(X(q.x), Y(q.y));
          ctx.stroke();
        }
      }
      if (obs.face && obs.face.length) {
        const b = faceBox(obs.face);
        const bad = latest.current?.conditions?.looking_down || latest.current?.conditions?.head_tilt;
        ctx.strokeStyle = bad ? "rgba(251, 191, 36, 0.9)" : "rgba(52, 211, 153, 0.9)";
        ctx.lineWidth = 2;
        ctx.strokeRect(X(b.x), Y(b.y), b.w * obs.width * s, b.h * obs.height * s);
      }
      if (obs.hands) {
        ctx.fillStyle = "rgba(244, 114, 182, 0.9)";
        for (const hand of obs.hands) {
          for (const p of hand) {
            ctx.beginPath();
            ctx.arc(X(p.x), Y(p.y), 2.5, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    };
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      el?.getContext("2d")?.clearRect(0, 0, el.width, el.height);
    };
  }, [enabled, latest]);

  return <canvas ref={canvas} aria-hidden="true" className="pointer-events-none absolute inset-0 size-full -scale-x-100" />;
}
