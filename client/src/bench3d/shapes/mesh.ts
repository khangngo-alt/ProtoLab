import type { Shape } from "@protolab/shared";
import { ShapeUtils, Vector2 } from "three";
import { panelsOf, sizeOf, spotOf, type Outline, type Panel, type Spot, type V3 } from "./panels";

/** Corners of triangles, nine numbers each, in millimetres from the middle of the shape. */
export type Triangles = number[];
type P2 = [u: number, v: number];
const arc = (x: number, y: number, r: number, from: number, to: number, n: number): P2[] => Array.from({ length: n + 1 }, (_, i) => { const a = from + ((to - from) * i) / n; return [x + r * Math.cos(a), y + r * Math.sin(a)]; });
const around = (r: number) => Math.min(96, Math.max(24, Math.round(r * 6)));
const square = (w: number, h: number, x = 0, y = 0): P2[] => [[x - w / 2, y - h / 2], [x + w / 2, y - h / 2], [x + w / 2, y + h / 2], [x - w / 2, y + h / 2]];
/** The points around an outline or a hole, against the clock. */
function ring(o: Outline): P2[] {
  if (o.form === "rect") return square(o.w, o.h);
  if (o.form === "disc") return arc(0, 0, o.r, 0, Math.PI * 2, around(o.r)).slice(0, -1);
  const r = o.h / 2, x = o.w / 2 - r, n = around(r) / 2 | 0; return [...arc(x, 0, r, -Math.PI / 2, Math.PI / 2, n), ...arc(-x, 0, r, Math.PI / 2, (Math.PI * 3) / 2, n)];
}
const bore = (q: Spot): P2[] => (q.round ? arc(q.x, q.y, q.w / 2, 0, Math.PI * 2, around(q.w / 2)).slice(0, -1) : square(q.w, q.h, q.x, q.y));

/** Fills an outline with triangles, around its holes. Every point is used, because the sides are built on the same points. */
function fill(outer: P2[], holes: P2[][]): [P2, P2, P2][] {
  const all = [outer, ...holes].flat(), want = all.length + 2 * holes.length - 2, size = Math.max(...outer.flat().map(Math.abs));
  let best: number[][] = [];
  // Points in a straight line can be skipped by the filler. Moving them by a hair for the sums alone prevents that.
  for (let go = 0; go < 12; go++) {
    let k = 0; const hair = go * size * 2e-7, nudge = ([x, y]: P2) => { k++; return new Vector2(x + hair * Math.sin(k * 12.9898 + go), y + hair * Math.cos(k * 78.233 + go)); };
    best = ShapeUtils.triangulateShape(outer.map(nudge), holes.map((h) => h.map(nudge))); if (best.length === want) break;
  }
  return best.map((t) => { const [a, b, c] = t.map((i) => all[i]); return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) < 0 ? [a, c, b] : [a, b, c]; });
}
const put = (p: Panel, [u, v]: P2, n: number): V3 => [0, 1, 2].map((i) => p.at[i] + p.u[i] * u + p.v[i] * v + p.n[i] * n) as V3;
const face = (out: Triangles, p: Panel, n: number, outer: P2[], holes: P2[][], back = false) => { for (const [a, b, c] of fill(outer, holes)) for (const q of back ? [a, c, b] : [a, b, c]) out.push(...put(p, q, n)); };
/** The wall around a ring, from one height to another. It faces away from the ring's middle, or into it for a hole. */
function band(out: Triangles, p: Panel, points: P2[], from: number, to: number, hole: boolean) {
  points.forEach((a, i) => { const b = points[(i + 1) % points.length], [q, r] = hole ? [b, a] : [a, b]; for (const [x, n] of [[q, from], [r, from], [r, to], [q, from], [r, to], [q, to]] as const) out.push(...put(p, x, n)); });
}
function solid(p: Panel): Triangles {
  const out: Triangles = [], t = p.thick / 2, outer = ring(p.outline), holes = p.holes.map((h) => bore(spotOf(h, p)));
  face(out, p, t, outer, holes); face(out, p, -t, outer, holes, true); band(out, p, outer, -t, t, false); for (const h of holes) band(out, p, h, -t, t, true);
  return out;
}
/** The box without its lid, as one closed skin: the outside, the inside, the rim, and the sides of the holes. */
function shell(s: Shape, panels: Panel[]): Triangles {
  const out: Triangles = [], [w, h, d] = sizeOf(s), t = s.wall ?? 2, floor = panels.find((p) => p.side === "bottom")!, top = h / 2 - (s.lid === "none" ? 0 : t);
  for (const p of panels) {
    if (p.side === "top") continue;
    const holes = p.holes.map((x) => bore(spotOf(x, p))), [iw, ih] = p.open.form === "rect" ? [p.open.w, p.open.h] : [0, 0], half = p.thick / 2;
    if (p === floor) { face(out, p, -half, square(w, d), holes, true); face(out, p, half, square(iw, ih), holes); }
    else {
      // The outside of a wall reaches down past the floor's edge.
      const wide = p.side === "front" || p.side === "back" ? w : d;
      face(out, p, half, square(wide, top + h / 2, 0, (top - h / 2) / 2 - p.at[1]), holes); face(out, p, -half, square(iw, ih), holes, true);
    }
    for (const x of holes) band(out, p, x, -half, half, true);
  }
  face(out, { ...floor, at: [0, top, 0] }, 0, square(w, d), [square(w - 2 * t, d - 2 * t)]);
  return out;
}
/** What a shape is made of. Each piece is closed, so that it can be printed. */
export function meshOf(s: Shape): { body: Triangles; lid: Triangles | null } {
  const panels = panelsOf(s); if (!panels.length) return { body: [], lid: null };
  if (s.kind !== "box") return { body: solid(panels[0]), lid: null };
  const lid = panels.find((p) => p.side === "top"); return { body: shell(s, panels), lid: lid ? solid(lid) : null };
}
