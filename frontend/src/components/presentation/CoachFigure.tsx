import { useEffect, useId, useState } from "react";
import type { CoachGender } from "@/types/api";
import { blendPoses, FRAMES, isFramePose, POSES, type FigurePose, type HandShape, type PoseKey, type XY } from "./poses";

/**
 * Flat, original SVG illustration of the coach. Colours come from CSS variables
 * (see styles/index.css) so the figure adapts to the app theme.
 */
export function CoachFigure({
  pose,
  coach,
  title,
  animateTo,
  className,
}: {
  pose: PoseKey;
  coach: CoachGender;
  title: string;
  /** Optional second pose: the figure moves gently between the two. */
  animateTo?: PoseKey;
  className?: string;
}) {
  const t = useOscillation(!!animateTo && !isFramePose(pose) && !isFramePose(animateTo));
  const clip = useId();

  let body: React.ReactNode;
  let viewBox = "0 0 200 260";
  if (isFramePose(pose)) {
    const f = FRAMES[pose];
    body = (
      <>
        <defs>
          <clipPath id={clip}>
            <rect x="14" y="20" width="172" height="200" rx="10" />
          </clipPath>
        </defs>
        <rect x="14" y="20" width="172" height="200" rx="10" fill="var(--coach-frame-bg)" />
        <g clipPath={`url(#${clip})`}>
          <g transform={`translate(${100 + f.dx} ${120 + f.dy}) scale(${f.scale}) translate(-100 -120)`}>
            <Figure pose={POSES[f.pose]} coach={coach} />
          </g>
          {/* rule-of-thirds guide */}
          <line x1="14" x2="186" y1="86.7" y2="86.7" stroke="var(--coach-guide)" strokeDasharray="4 4" />
        </g>
        <rect x="14" y="20" width="172" height="200" rx="10" fill="none" stroke="var(--coach-guide)" strokeWidth="2" />
        <circle cx="100" cy="12" r="4" fill="var(--coach-guide)" />
      </>
    );
  } else {
    const a: FigurePose = POSES[pose];
    const p = animateTo && !isFramePose(animateTo) ? blendPoses(a, POSES[animateTo], t) : a;
    body = <Figure pose={p} coach={coach} />;
    viewBox = a.prop === "slide" ? "28 2 172 256" : a.desk ? "22 6 156 196" : "28 2 144 256";
  }

  return (
    <svg viewBox={viewBox} role="img" aria-label={title} className={className}>
      <title>{title}</title>
      {body}
    </svg>
  );
}

function useOscillation(active: boolean, periodMs = 2600) {
  const [t, setT] = useState(0);
  useEffect(() => {
    if (!active) return;
    const reduce = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) return;
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      setT((1 - Math.cos(((now - start) / periodMs) * 2 * Math.PI)) / 2);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [active, periodMs]);
  return t;
}

const line = (a: XY, b: XY) => ({ x1: a[0], y1: a[1], x2: b[0], y2: b[1] });
const deg = (a: XY, b: XY) => (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;

function Figure({ pose: p, coach }: { pose: FigurePose; coach: CoachGender }) {
  const jacket = coach === "female" ? "var(--coach-jacket-alt)" : "var(--coach-jacket)";
  const [sl, sr] = p.shoulders;
  const [hl, hr] = p.hips;
  const neckBase: XY = [(sl[0] + sr[0]) / 2, (sl[1] + sr[1]) / 2 - 4];
  // Heads sit slightly lower than the pose point so the neck stays short.
  const hx = p.head[0];
  const hy = p.head[1] + 7;
  const roll = p.roll ?? 0;
  const scale = p.scale ?? 1;
  const upper = scale !== 1 ? `translate(100 ${neckBase[1]}) scale(${scale}) translate(-100 ${-neckBase[1]})` : undefined;
  const hands = p.hands ?? (["relaxed", "relaxed"] as const);
  const waist: XY = [(hl[0] + hr[0]) / 2, (hl[1] + hr[1]) / 2];

  return (
    <g strokeLinecap="round" strokeLinejoin="round">
      {p.prop === "slide" && (
        <g>
          <rect x="146" y="30" width="48" height="36" rx="3" fill="var(--coach-desk)" stroke="var(--coach-guide)" strokeWidth="1.5" />
          <g stroke="var(--coach-guide)" strokeWidth="2.5">
            <line x1="154" x2="176" y1="40" y2="40" />
            <line x1="154" x2="184" y1="48" y2="48" />
            <line x1="154" x2="170" y1="56" y2="56" />
          </g>
        </g>
      )}

      {/* chair back (seated poses) */}
      {p.desk && p.chair !== false && (
        <rect x={waist[0] - 38} y={Math.min(sl[1], sr[1]) - 6} width="76" height="110" rx="12" fill="var(--coach-chair)" />
      )}

      {/* legs (standing poses only; seated legs are behind the desk) */}
      {p.knees && p.ankles && (
        <g stroke="var(--coach-trousers)" strokeWidth="15" fill="none">
          <polyline points={`${hl[0]},${hl[1]} ${p.knees[0][0]},${p.knees[0][1]} ${p.ankles[0][0]},${p.ankles[0][1]}`} />
          <polyline points={`${hr[0]},${hr[1]} ${p.knees[1][0]},${p.knees[1][1]} ${p.ankles[1][0]},${p.ankles[1][1]}`} />
          <path d={`M ${p.ankles[0][0] - 13} ${p.ankles[0][1] + 10} q 2 -8 12 -7 l 3 7 z`} fill="var(--coach-shoes)" stroke="var(--coach-shoes)" strokeWidth="3" />
          <path d={`M ${p.ankles[1][0] + 13} ${p.ankles[1][1] + 10} q -2 -8 -12 -7 l -3 7 z`} fill="var(--coach-shoes)" stroke="var(--coach-shoes)" strokeWidth="3" />
        </g>
      )}

      <g transform={upper}>
        {/* hair behind the head (female coach), partly hidden by the shoulders */}
        {coach === "female" && (
          <g transform={`rotate(${roll} ${hx} ${hy + 18})`}>
            <path d={`M ${hx - 20} ${hy - 6} Q ${hx - 26} ${hy + 30} ${hx - 18} ${hy + 40} Q ${hx} ${hy + 44} ${hx + 18} ${hy + 40} Q ${hx + 26} ${hy + 30} ${hx + 20} ${hy - 6} Z`} fill="var(--coach-hair)" />
          </g>
        )}

        {/* neck */}
        <line {...line(neckBase, [hx, hy + 14])} stroke="var(--coach-skin)" strokeWidth="11" />
        <line {...line([neckBase[0], neckBase[1] - 2], [hx, hy + 13])} stroke="var(--coach-shade)" strokeWidth="11" strokeDasharray="0 6 12" />

        {/* torso: jacket with a soft shade on one side */}
        <polygon
          points={`${sl[0]},${sl[1]} ${sr[0]},${sr[1]} ${hr[0] + 2},${hr[1]} ${hl[0] - 2},${hl[1]}`}
          fill={jacket}
          stroke={jacket}
          strokeWidth="10"
        />
        <polygon points={`${neckBase[0] + 4},${neckBase[1] + 4} ${sr[0]},${sr[1]} ${hr[0] + 2},${hr[1]} ${waist[0] + 4},${waist[1]}`} fill="var(--coach-shade)" />
        {/* shirt, collar and lapels */}
        <polygon points={`${neckBase[0] - 10},${neckBase[1] + 1} ${neckBase[0] + 10},${neckBase[1] + 1} ${neckBase[0]},${neckBase[1] + 30}`} fill="var(--coach-shirt)" />
        <polygon points={`${neckBase[0] - 10},${neckBase[1] + 1} ${neckBase[0] - 3},${neckBase[1] + 8} ${neckBase[0] - 6},${neckBase[1] + 10}`} fill="var(--coach-shirt)" stroke="var(--coach-outline)" strokeWidth="0.8" />
        <polygon points={`${neckBase[0] + 10},${neckBase[1] + 1} ${neckBase[0] + 3},${neckBase[1] + 8} ${neckBase[0] + 6},${neckBase[1] + 10}`} fill="var(--coach-shirt)" stroke="var(--coach-outline)" strokeWidth="0.8" />
        <path d={`M ${neckBase[0] - 11} ${neckBase[1] + 1} L ${neckBase[0] - 1} ${neckBase[1] + 32} L ${neckBase[0] - 14} ${neckBase[1] + 16} Z`} fill="var(--coach-lapel)" />
        <path d={`M ${neckBase[0] + 11} ${neckBase[1] + 1} L ${neckBase[0] + 1} ${neckBase[1] + 32} L ${neckBase[0] + 14} ${neckBase[1] + 16} Z`} fill="var(--coach-lapel)" />
        {coach === "male" && (
          <path d={`M ${neckBase[0] - 2.5} ${neckBase[1] + 7} L ${neckBase[0] + 2.5} ${neckBase[1] + 7} L ${neckBase[0] + 3} ${neckBase[1] + 24} L ${neckBase[0]} ${neckBase[1] + 28} L ${neckBase[0] - 3} ${neckBase[1] + 24} Z`} fill="var(--coach-tie)" />
        )}
        <circle cx={neckBase[0]} cy={neckBase[1] + 40} r="1.6" fill="var(--coach-outline)" />

        {/* head */}
        <g transform={`rotate(${roll} ${hx} ${hy + 18})`}>
          <ellipse cx={hx - 16.5} cy={hy + 2} rx="3" ry="5" fill="var(--coach-skin)" />
          <ellipse cx={hx + 16.5} cy={hy + 2} rx="3" ry="5" fill="var(--coach-skin)" />
          <ellipse cx={hx} cy={hy} rx="16.5" ry="20" fill="var(--coach-skin)" />
          <Face hx={hx} hy={hy} gaze={p.gaze ?? "camera"} />
          {coach === "male" ? (
            <path d={`M ${hx - 17.5} ${hy - 2} Q ${hx - 19} ${hy - 25} ${hx + 1} ${hy - 24} Q ${hx + 19} ${hy - 24} ${hx + 17.5} ${hy - 2} Q ${hx + 15} ${hy - 13} ${hx + 6} ${hy - 15} Q ${hx - 4} ${hy - 11} ${hx - 13} ${hy - 13} Q ${hx - 16} ${hy - 9} ${hx - 17.5} ${hy - 2} Z`} fill="var(--coach-hair)" />
          ) : (
            <path d={`M ${hx - 19} ${hy + 4} Q ${hx - 20} ${hy - 26} ${hx} ${hy - 25} Q ${hx + 20} ${hy - 26} ${hx + 19} ${hy + 4} Q ${hx + 15} ${hy - 12} ${hx + 2} ${hy - 15} Q ${hx - 10} ${hy - 13} ${hx - 15} ${hy - 6} Q ${hx - 17} ${hy - 2} ${hx - 19} ${hy + 4} Z`} fill="var(--coach-hair)" />
          )}
        </g>

        {/* arms: a thin outline keeps them readable against the jacket */}
        {([0, 1] as const).map((i) => {
          const pts = `${p.shoulders[i][0]},${p.shoulders[i][1] + 2} ${p.elbows[i][0]},${p.elbows[i][1]} ${p.wrists[i][0]},${p.wrists[i][1]}`;
          const shape = hands[i];
          return (
            <g key={i}>
              <polyline points={pts} fill="none" stroke="var(--coach-outline)" strokeWidth="15" />
              <polyline points={pts} fill="none" stroke={jacket} strokeWidth="12" />
              {shape !== "hidden" && (
                <>
                  <circle cx={p.wrists[i][0]} cy={p.wrists[i][1]} r="5.5" fill="var(--coach-shirt)" />
                  <Hand at={p.wrists[i]} angle={deg(p.elbows[i], p.wrists[i])} shape={shape} mirror={i === 1} />
                </>
              )}
            </g>
          );
        })}
      </g>

      {p.desk && (
        <g>
          <rect x="18" y="172" width="164" height="10" rx="3" fill="var(--coach-desk-top)" />
          <rect x="26" y="182" width="148" height="70" fill="var(--coach-desk)" />
        </g>
      )}

      {p.motion && (
        <g stroke="var(--coach-guide)" strokeWidth="2.5" fill="none">
          <path d="M 44 70 q -8 14 0 28" />
          <path d="M 36 64 q -10 20 0 40" />
          <path d="M 156 70 q 8 14 0 28" />
          <path d="M 164 64 q 10 20 0 40" />
        </g>
      )}
    </g>
  );
}

/** A simple hand: palm along the forearm direction, thumb on the inner side, optional fingers. */
function Hand({ at, angle, shape, mirror }: { at: XY; angle: number; shape: Exclude<HandShape, "hidden">; mirror: boolean }) {
  const thumbSide = mirror ? 1 : -1;
  const skin = "var(--coach-skin)";
  return (
    <g transform={`translate(${at[0]} ${at[1]}) rotate(${angle - 90})`}>
      {shape === "open" ? (
        <>
          <ellipse cx="0" cy="7" rx="6.5" ry="7" fill={skin} />
          <g stroke={skin} strokeWidth="3">
            <line x1="-4" y1="11" x2="-5.5" y2="17" />
            <line x1="-1.3" y1="12" x2="-1.5" y2="19" />
            <line x1="1.5" y1="12" x2="1.8" y2="19" />
            <line x1="4.2" y1="11" x2="5.5" y2="16.5" />
          </g>
          <line x1={6 * thumbSide} y1="5" x2={10 * thumbSide} y2="9" stroke={skin} strokeWidth="3.2" />
        </>
      ) : (
        <>
          <ellipse cx="0" cy="6.5" rx="5.8" ry="6.8" fill={skin} />
          <line x1={4.5 * thumbSide} y1="3.5" x2={6.5 * thumbSide} y2="9" stroke={skin} strokeWidth="3.2" />
          {shape === "point" && <line x1="0" y1="11" x2="0" y2="21" stroke={skin} strokeWidth="3" />}
          {shape === "count" && (
            <g stroke={skin} strokeWidth="3">
              <line x1="-1.6" y1="11" x2="-2.6" y2="20" />
              <line x1="1.6" y1="11" x2="2.6" y2="20" />
            </g>
          )}
          {shape === "pen" && <line x1="-9" y1="9" x2="9" y2="5" stroke="var(--coach-tie)" strokeWidth="2.4" />}
        </>
      )}
    </g>
  );
}

function Face({ hx, hy, gaze }: { hx: number; hy: number; gaze: "camera" | "down" | "turned" }) {
  const dy = gaze === "down" ? 7 : 0;
  const dx = gaze === "turned" ? 7 : 0;
  return (
    <g fill="var(--coach-features)">
      {/* eyebrows */}
      <path d={`M ${hx - 9 + dx} ${hy - 4 + dy} q 3 -2 6 0`} stroke="var(--coach-features)" strokeWidth="1.4" fill="none" />
      <path d={`M ${hx + 3 + dx} ${hy - 4 + dy} q 3 -2 6 0`} stroke="var(--coach-features)" strokeWidth="1.4" fill="none" />
      <circle cx={hx - 6 + dx} cy={hy + 1 + dy} r="1.8" />
      <circle cx={hx + 6 + dx} cy={hy + 1 + dy} r="1.8" />
      {/* nose hint */}
      <path d={`M ${hx + dx * 1.2} ${hy + 3 + dy} q 1.6 3 -0.6 4`} stroke="var(--coach-shade-strong)" strokeWidth="1.3" fill="none" />
      {gaze !== "down" && <path d={`M ${hx - 4 + dx} ${hy + 11} q 4 2.5 8 0`} stroke="var(--coach-features)" strokeWidth="1.5" fill="none" />}
    </g>
  );
}
