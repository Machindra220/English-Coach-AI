import type { Diagram } from "@/types/learning";

export const BOX = { width: 168, gapX: 28, gapY: 58, line: 17, padY: 11 };
const SIDE = 46;

export interface PlacedBox {
  id: string;
  lines: string[];
  x: number;
  y: number;
  height: number;
}
export interface PlacedEdge {
  path: string;
  label: string;
  x: number;
  y: number;
}

/** Breaks a label into lines of about 20 characters; a very long word is cut. */
export function wrap(text: string, max = 21): string[] {
  const lines: string[] = [];
  for (const word of text.split(/\s+/).flatMap((w) => w.match(new RegExp(`.{1,${max}}`, "gu")) ?? [])) {
    const last = lines[lines.length - 1];
    if (last !== undefined && last.length + word.length < max) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines;
}

/** Rows from top to bottom: every box is below the ones that point to it. Arrows that close a loop are ignored for this. */
function rowsOf(d: Diagram): string[][] {
  const next = new Map<string, string[]>(d.nodes.map((n) => [n.id, []]));
  for (const e of d.edges) next.get(e.from)?.push(e.to);
  const row = new Map<string, number>();
  const order: string[] = [];
  const state = new Map<string, "open" | "done">();
  const forward: [string, string][] = [];
  const visit = (id: string) => {
    state.set(id, "open");
    for (const to of next.get(id) ?? []) {
      if (state.get(to) === "open") continue;
      forward.push([id, to]);
      if (!state.has(to)) visit(to);
    }
    state.set(id, "done");
    order.unshift(id);
  };
  const targets = new Set(d.edges.map((e) => e.to));
  for (const n of [...d.nodes.filter((x) => !targets.has(x.id)), ...d.nodes]) if (!state.has(n.id)) visit(n.id);
  for (const id of order) {
    row.set(id, Math.max(row.get(id) ?? 0, 0));
    for (const [from, to] of forward) if (from === id) row.set(to, Math.max(row.get(to) ?? 0, row.get(id)! + 1));
  }
  const rows: string[][] = [];
  for (const n of d.nodes) (rows[row.get(n.id)!] ??= []).push(n.id);
  // Not more than three boxes side by side, so it stays readable on a phone.
  return rows.filter(Boolean).flatMap((r) => Array.from({ length: Math.ceil(r.length / 3) }, (_, i) => r.slice(i * 3, i * 3 + 3)));
}

export function layout(d: Diagram): { width: number; height: number; boxes: PlacedBox[]; edges: PlacedEdge[] } {
  const rows = rowsOf(d);
  const inner = Math.max(...rows.map((r) => r.length * (BOX.width + BOX.gapX) - BOX.gapX));
  const width = inner + SIDE * 2;
  const labels = new Map(d.nodes.map((n) => [n.id, wrap(n.label)]));
  const boxes = new Map<string, PlacedBox>();
  const rowAt = new Map<string, number>();
  let y = 2;
  rows.forEach((r, n) => {
    const height = Math.max(...r.map((id) => labels.get(id)!.length)) * BOX.line + BOX.padY * 2;
    let x = (width - (r.length * (BOX.width + BOX.gapX) - BOX.gapX)) / 2;
    for (const id of r) {
      boxes.set(id, { id, lines: labels.get(id)!, x, y, height });
      rowAt.set(id, n);
      x += BOX.width + BOX.gapX;
    }
    y += height + BOX.gapY;
  });
  let around = 0;
  const edges = d.edges.map((e): PlacedEdge => {
    const a = boxes.get(e.from)!;
    const b = boxes.get(e.to)!;
    const step = rowAt.get(e.to)! - rowAt.get(e.from)!;
    const ax = a.x + BOX.width / 2;
    const bx = b.x + BOX.width / 2;
    if (step === 1) {
      const [y1, y2] = [a.y + a.height, b.y - 3];
      const mid = (y1 + y2) / 2;
      return { path: `M${ax},${y1} C${ax},${mid} ${bx},${mid} ${bx},${y2}`, label: e.label, x: (ax + bx) / 2, y: mid };
    }
    if (step === 0) {
      const right = bx > ax;
      const [x1, x2] = right ? [a.x + BOX.width, b.x - 3] : [a.x, b.x + BOX.width + 3];
      const [y1, y2] = [a.y + a.height / 2, b.y + b.height / 2];
      // The label doesn't fit between neighbours; it goes above the arrow.
      return { path: `M${x1},${y1} L${x2},${y2}`, label: e.label, x: (x1 + x2) / 2, y: Math.min(a.y, b.y) - 9 };
    }
    // Back to an earlier row, or over a row: around the outside, alternating sides.
    const right = around++ % 2 === 0;
    const edge = right ? width - 6 : 6;
    const [x1, x2] = right ? [a.x + BOX.width, b.x + BOX.width + 3] : [a.x, b.x - 3];
    const [y1, y2] = [a.y + a.height / 2, b.y + b.height / 2];
    return { path: `M${x1},${y1} C${edge},${y1} ${edge},${y2} ${x2},${y2}`, label: e.label, x: (x1 + x2 + 6 * edge) / 8, y: (y1 + y2) / 2 };
  });
  return { width, height: y - BOX.gapY + 2, boxes: [...boxes.values()], edges };
}
