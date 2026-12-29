import { describe, expect, it } from "vitest";
import { BOX, layout, wrap } from "./diagramLayout";

const node = (id: string, label = id) => ({ id, label });
const edge = (from: string, to: string) => ({ from, to, label: "" });
const rows = (d: ReturnType<typeof layout>) => Object.fromEntries(d.boxes.map((b) => [b.id, b.y]));

describe("diagram layout", () => {
  it("puts every box below the ones that lead to it, also with a loop", () => {
    const y = rows(layout({ title: "", nodes: ["d", "a", "b", "c"].map((n) => node(n)), edges: [edge("a", "b"), edge("b", "c"), edge("a", "c"), edge("c", "d"), edge("d", "a")] }));
    expect(new Set(Object.values(y)).size).toBe(4);
    const ordered = Object.entries(y).sort((p, q) => p[1] - q[1]).map(([id]) => id).join("");
    expect("abcdabc").toContain(ordered); // a loop has no real start, but the order around it is kept
  });

  it("never overlaps boxes or leaves the picture", () => {
    const ids = Array.from({ length: 10 }, (_, i) => String(i));
    const d = layout({ title: "", nodes: ids.map((i) => node(i, "A rather long label with many words in it")), edges: ids.slice(1).map((i) => edge("0", i)) });
    for (const a of d.boxes) {
      expect(a.x).toBeGreaterThanOrEqual(0);
      expect(a.x + BOX.width).toBeLessThanOrEqual(d.width);
      expect(a.y + a.height).toBeLessThanOrEqual(d.height);
      for (const b of d.boxes) if (a !== b) expect(Math.abs(a.x - b.x) >= BOX.width || Math.abs(a.y - b.y) >= Math.min(a.height, b.height)).toBe(true);
    }
  });

  it("wraps labels and cuts very long words", () => {
    expect(wrap("The kubelet starts the pod")).toEqual(["The kubelet starts", "the pod"]);
    expect(wrap("x".repeat(50)).every((l) => l.length <= 21)).toBe(true);
  });
});
