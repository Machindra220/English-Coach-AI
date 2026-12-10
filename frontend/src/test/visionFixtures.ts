import type { Point } from "@/services/vision/types";

/**
 * Landmark sets for geometry tests. They describe body positions (upright,
 * looking down, tilted...) so the maths and rules can be checked exactly. They
 * are not used anywhere to pretend that detection works.
 */
export function face({ cx = 0.5, cy = 0.35, w = 0.2, roll = 0, yawShift = 0, pitchDz = 0 } = {}): Point[] {
  const pts: Point[] = Array.from({ length: 478 }, () => ({ x: cx, y: cy, z: 0 }));
  const h = w * 1.3 * (16 / 9); // a face is taller than wide; frames are 16:9
  const r = (roll * Math.PI) / 180;
  const rot = (dx: number, dy: number): Point => ({
    // rotate in pixel space (16:9) then back to normalised coordinates
    x: cx + (dx * Math.cos(r) - dy * (9 / 16) * Math.sin(r)),
    y: cy + (dx * (16 / 9) * Math.sin(r) + dy * Math.cos(r)),
    z: 0,
  });
  pts[234] = { ...rot(-w / 2, 0) };
  pts[454] = { ...rot(w / 2, 0) };
  pts[33] = { ...rot(-w * 0.3, -h * 0.1) };
  pts[263] = { ...rot(w * 0.3, -h * 0.1) };
  pts[1] = { ...rot(yawShift * w, 0.05 * h) };
  pts[10] = { ...rot(0, -h / 2), z: -pitchDz / 2 };
  pts[152] = { ...rot(0, h / 2), z: pitchDz / 2 };
  // spread a few other points so the face box has the right size
  pts[0] = rot(-w / 2, -h / 2);
  pts[2] = rot(w / 2, h / 2);
  return pts;
}

export function pose({ leftY = 0.75, rightY = 0.75, noseY = 0.38, noseX = 0.5, cx = 0.5, width = 0.34, vis = 0.95, hips = false, standing = false } = {}): Point[] {
  const pts: Point[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.1 }));
  pts[0] = { x: noseX, y: noseY, z: 0, visibility: vis };
  pts[11] = { x: cx + width / 2, y: leftY, z: 0, visibility: vis };
  pts[12] = { x: cx - width / 2, y: rightY, z: 0, visibility: vis };
  if (hips) {
    pts[23] = { x: cx + 0.1, y: 0.62, z: 0, visibility: 0.9 };
    pts[24] = { x: cx - 0.1, y: 0.62, z: 0, visibility: 0.9 };
    const kneeY = standing ? 0.85 : 0.68;
    pts[25] = { x: cx + 0.1, y: kneeY, z: 0, visibility: 0.9 };
    pts[26] = { x: cx - 0.1, y: kneeY, z: 0, visibility: 0.9 };
    pts[11].y = 0.35;
    pts[12].y = 0.35;
  }
  return pts;
}

export function hand(x: number, y: number): Point[] {
  return Array.from({ length: 21 }, (_, i) => ({ x: x + (i % 5) * 0.005, y: y - Math.floor(i / 5) * 0.01, z: 0 }));
}
