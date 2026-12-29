import { useId, useMemo } from "react";
import type { Diagram } from "@/types/learning";
import { BOX, layout } from "./diagramLayout";

/** Boxes and arrows from checked data. The same content is available as a list for screen readers. */
export function DiagramView({ diagram }: { diagram: Diagram }) {
  const marker = useId();
  const { width, height, boxes, edges } = useMemo(() => layout(diagram), [diagram]);
  const name = new Map(diagram.nodes.map((n) => [n.id, n.label]));
  return (
    <figure className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-3">
      {diagram.title && <figcaption className="text-sm font-medium">{diagram.title}</figcaption>}
      <svg viewBox={`0 0 ${width} ${height}`} style={{ maxWidth: width }} className="mx-auto h-auto w-full" aria-hidden>
        <defs>
          <marker id={marker} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto">
            <path d="M0,0 L8,4 L0,8 z" className="fill-muted-foreground" />
          </marker>
        </defs>
        {edges.map((e, i) => (
          <path key={i} d={e.path} fill="none" strokeWidth={1.5} className="stroke-muted-foreground" markerEnd={`url(#${marker})`} />
        ))}
        {boxes.map((b) => (
          <g key={b.id}>
            <rect x={b.x} y={b.y} width={BOX.width} height={b.height} rx={8} className="fill-primary-soft stroke-primary/50" />
            {b.lines.map((line, i) => (
              <text
                key={i}
                x={b.x + BOX.width / 2}
                y={b.y + b.height / 2 + (i - (b.lines.length - 1) / 2) * BOX.line}
                textAnchor="middle"
                dominantBaseline="central"
                className="fill-foreground text-[13px] font-medium"
              >
                {line}
              </text>
            ))}
          </g>
        ))}
        {edges.map(
          (e, i) =>
            e.label && (
              <text
                key={i}
                x={Math.min(Math.max(e.x, e.label.length * 3.2), width - e.label.length * 3.2)}
                y={e.y}
                textAnchor="middle"
                dominantBaseline="central"
                strokeWidth={5}
                paintOrder="stroke"
                strokeLinejoin="round"
                className="fill-muted-foreground stroke-surface text-[12px]"
              >
                {e.label}
              </text>
            ),
        )}
      </svg>
      <ul className="sr-only">
        {diagram.edges.map((e, i) => (
          <li key={i}>
            {name.get(e.from)} leads to {name.get(e.to)}
            {e.label && `: ${e.label}`}
          </li>
        ))}
      </ul>
    </figure>
  );
}
