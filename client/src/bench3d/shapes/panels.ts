import type { Hole, Shape, Side } from "@protolab/shared";
import { isOwn, KINDS } from "./kinds";

/** Millimetres: x to the right, y up, z towards you. */
export type V3 = [x: number, y: number, z: number];
export type Outline = { form: "rect"; w: number; h: number } | { form: "disc"; r: number } | /** Straight sides with round ends. */ { form: "slot"; w: number; h: number };
/** A flat piece of a shape, seen from outside: `u` is to the right, `v` is up and `n` comes towards you. Positions are from the middle of the shape. */
export interface Panel { side: Side; at: V3; u: V3; v: V3; n: V3; thick: number; outline: Outline; /** The part of it that holes can use. */ open: Outline; holes: Hole[]; /** Added to a hole's `y` to measure it from the middle of the panel. */ lift: number }

const X: V3 = [1, 0, 0], Y: V3 = [0, 1, 0], Z: V3 = [0, 0, 1], neg = (a: V3): V3 => a.map((n) => (n ? -n : 0)) as V3;
const AXES: Record<Side, [u: V3, v: V3, n: V3]> = { top: [X, neg(Z), Y], bottom: [X, neg(Z), Y], front: [X, Y, Z], back: [neg(X), Y, neg(Z)], right: [neg(Z), Y, X], left: [Z, Y, neg(X)] };
const rect = (w: number, h: number): Outline => ({ form: "rect", w, h });

/** The size of a shape before it's turned. */
export const sizeOf = (s: Shape): V3 => [s.w, s.h, s.kind === "cylinder" || s.kind === "wheel" ? s.w : s.d];
/** The side that every hole of a block goes through. */
export const boreOf = (s: Shape): Side => (s.kind === "block" ? s.holes[0]?.on ?? "top" : "top");

const layout = (s: Shape): Omit<Panel, "holes">[] => {
  const [w, h, d] = sizeOf(s), t = s.wall ?? 2, make = (side: Side, at: V3, thick: number, outline: Outline, open = outline, lift = 0) => { const [u, v, n] = AXES[side]; return { side, at, u, v, n, thick, outline, open, lift }; };
  switch (s.kind) {
    case "model": return [];
    case "cylinder": case "wheel": return [make("top", [0, 0, 0], h, { form: "disc", r: w / 2 })];
    case "arm": return [make("top", [0, 0, 0], h, w > d ? { form: "slot", w, h: d } : { form: "disc", r: d / 2 })];
    case "plate": return [make("top", [0, 0, 0], h, rect(w, d))];
    case "block": { const on = boreOf(s); return [on === "front" ? make(on, [0, 0, 0], d, rect(w, h)) : on === "right" ? make(on, [0, 0, 0], w, rect(d, h)) : make("top", [0, 0, 0], h, rect(w, d))]; }
    case "box": {
      const lid = s.lid !== "none", top = h / 2 - (lid ? t : 0), tall = top - (-h / 2 + t), mid = top - tall / 2, lift = -h / 2 - mid, inside = rect(w - 2 * t, d - 2 * t);
      return [
        make("bottom", [0, -h / 2 + t / 2, 0], t, rect(w, d), inside),
        make("front", [0, mid, d / 2 - t / 2], t, rect(w, tall), rect(w - 2 * t, tall), lift), make("back", [0, mid, -d / 2 + t / 2], t, rect(w, tall), rect(w - 2 * t, tall), lift),
        make("left", [-w / 2 + t / 2, mid, 0], t, rect(d - 2 * t, tall), undefined, lift), make("right", [w / 2 - t / 2, mid, 0], t, rect(d - 2 * t, tall), undefined, lift),
        ...(lid ? [make("top", [0, h / 2 - t / 2, 0], t, rect(w, d))] : []),
      ];
    }
  }
};

/** Material that has to stay between a hole and an edge, or another hole. */
export const RIM = 0.5;
const E = 1e-6;
export interface Spot { round: boolean; x: number; y: number; w: number; h: number }
const corners = (q: Spot) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [q.x + (a * q.w) / 2, q.y + (b * q.h) / 2]);
/** How far a point is from a rectangle. */
const away = (x: number, y: number, q: Spot) => Math.hypot(Math.max(0, Math.abs(x - q.x) - q.w / 2), Math.max(0, Math.abs(y - q.y) - q.h / 2));
/** The empty space between two holes, or less than nothing if they overlap. */
export function gap(a: Spot, b: Spot): number {
  if (a.round && b.round) return Math.hypot(a.x - b.x, a.y - b.y) - (a.w + b.w) / 2;
  if (a.round || b.round) { const [c, q] = a.round ? [a, b] : [b, a]; return away(c.x, c.y, q) - c.w / 2; }
  return Math.max(Math.abs(a.x - b.x) - (a.w + b.w) / 2, Math.abs(a.y - b.y) - (a.h + b.h) / 2);
}
/** Whether a hole lies inside an outline, with `rim` to spare. */
export function inside(q: Spot, o: Outline, rim: number): boolean {
  if (o.form === "rect") return Math.abs(q.x) + q.w / 2 <= o.w / 2 - rim + E && Math.abs(q.y) + q.h / 2 <= o.h / 2 - rim + E;
  const half = o.form === "slot" ? (o.w - o.h) / 2 : 0, r = o.form === "slot" ? o.h / 2 : o.r, off = (x: number, y: number) => Math.hypot(Math.max(0, Math.abs(x) - half), y);
  return q.round ? off(q.x, q.y) + q.w / 2 <= r - rim + E : corners(q).every(([x, y]) => off(x, y) <= r - rim + E);
}
/** A hole as its panel sees it. */
export const spotOf = (h: Hole, p: Pick<Panel, "lift">): Spot => ({ round: h.round, x: h.x, y: h.y + p.lift, w: h.w, h: h.round ? h.w : h.h });

/** The flat pieces a shape is made of. Holes that can't be made are left out, so that a damaged file still gives a whole shape. */
export function panelsOf(s: Shape): Panel[] {
  return layout(s).map((p) => {
    const holes: Hole[] = [];
    for (const h of s.holes) if (h.on === p.side && inside(spotOf(h, p), p.open, RIM) && holes.every((o) => gap(spotOf(h, p), spotOf(o, p)) >= RIM - E)) holes.push(h);
    return { ...p, holes };
  });
}
export const SIDE_NAMES: Record<Side, string> = { bottom: "bottom", top: "top", front: "front", back: "back", left: "left side", right: "right side" };
/** Why a shape can't be made this way, in words. Nothing if it can. */
export function problemOf(s: Shape): string | null {
  if (!isOwn(s)) return null;
  for (const f of KINDS[s.kind].fields) { const n = s[f.key]; if (n !== undefined && !(n >= f.min && n <= f.max)) return `${f.label} has to be between ${f.min} and ${f.max} mm.`; }
  if (s.kind === "box" && (s.wall ?? 2) * 2 + 4 > Math.min(s.w, s.d, s.h)) return "The walls are too thick for a box this small.";
  if (s.kind === "arm" && s.w < s.d) return "An arm has to be at least as long as it's wide.";
  const all = layout(s);
  for (const [i, h] of s.holes.entries()) {
    const p = all.find((x) => x.side === h.on); if (!p) return s.kind === "box" ? "There's a hole in the lid. Delete that hole first." : "All the holes of a block go through the same side.";
    const q = spotOf(h, p); if (!inside(q, p.open, RIM)) return `Hole ${i + 1} doesn't fit: it would cut through an edge.`;
    const other = s.holes.findIndex((o, j) => j < i && o.on === h.on && gap(q, spotOf(o, p)) < RIM - E); if (other >= 0) return `Hole ${i + 1} would run into hole ${other + 1}.`;
  }
  return null;
}

// How a shape stands on the bench. Every turn is a quarter turn, so boxes stay square to the bench.
const LIE: Record<Side, (v: V3) => V3> = { bottom: (v) => v, top: ([x, y, z]) => [x, -y, -z], front: ([x, y, z]) => [x, -z, y], back: ([x, y, z]) => [x, z, -y], right: ([x, y, z]) => [y, -x, z], left: ([x, y, z]) => [-y, x, z] };
/** Turns a direction of the shape into one of the bench. */
export function turned(s: Pick<Shape, "down" | "spin">, v: V3): V3 {
  let [x, y, z] = LIE[s.down](v); for (let i = 0; i < s.spin / 90; i++) [x, z] = [-z, x];
  return [x || 0, y || 0, z || 0];
}
/** The size of a shape the way it stands. */
export const standing = (s: Shape): V3 => turned(s, sizeOf(s)).map(Math.abs) as V3;
export const middle = (s: Shape): V3 => [s.x, s.up + standing(s)[1] / 2, s.z];
export const place = (s: Shape, v: V3): V3 => { const m = middle(s); return turned(s, v).map((n, i) => n + m[i]) as V3; };
/** The space a shape takes up on the bench. */
export function boundsOf(s: Shape): { min: V3; max: V3 } { const m = middle(s), h = standing(s).map((n) => n / 2); return { min: m.map((n, i) => n - h[i]) as V3, max: m.map((n, i) => n + h[i]) as V3 }; }

/** How high the surface is that parts stand on, or nothing if this shape holds nothing. */
export function topOf(s: Shape): number | null {
  if (s.holds === false || s.mount) return null;
  if (s.kind === "model") return s.holdAt === undefined ? null : s.up + s.holdAt;
  if (s.kind === "box" && s.down === "bottom") return s.up + (s.wall ?? 2);
  // A round shape on its side has nothing flat on top.
  if (s.kind !== "box" && layout(s)[0].outline.form !== "rect" && Math.abs(turned(s, layout(s)[0].n)[1]) < 0.5) return null;
  return boundsOf(s).max[1];
}
/** How high something stands that has its middle above this point, or nothing if this shape doesn't hold it. */
export function holdsAt(s: Shape, x: number, z: number): number | null {
  const top = topOf(s); if (top === null) return null;
  const b = boundsOf(s); if (x < b.min[0] || x > b.max[0] || z < b.min[2] || z > b.max[2]) return null;
  const p = layout(s)[0]; if (!p || p.outline.form === "rect") return top;
  const m = middle(s), at: V3 = [x - m[0], 0, z - m[2]], along = (a: V3) => { const q = turned(s, a); return q[0] * at[0] + q[2] * at[2]; };
  return inside({ round: true, x: along(p.u), y: along(p.v), w: 0, h: 0 }, p.outline, 0) ? top : null;
}
/** The highest surface under a point that parts can stand on. The table is 0. */
export const surfaceAt = (shapes: Shape[] | undefined, x: number, z: number): number => (shapes ?? []).reduce((top, s) => Math.max(top, holdsAt(s, x, z) ?? 0), 0);
