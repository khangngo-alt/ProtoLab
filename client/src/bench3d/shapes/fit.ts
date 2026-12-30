import type { Hole, Part, ProjectDoc, Shape, Side } from "@protolab/shared";
import { freshId } from "../../circuit/ids";
import { rotate } from "../../circuit/netlist";
import { defOf, findDef } from "../../parts/registry";
import { extent, footing, laid, modelOf, slabBox, type Solid } from "../models";
import { isOwn, MM, shapeNames } from "./kinds";
import { trianglesOf } from "./model";
import { mounted, settled } from "./mount";
import { boundsOf, gap, inside, middle, panelsOf, place, problemOf, RIM, spotOf, turned, type Outline, type Panel, type Spot, type V3 } from "./panels";

/** Less overlap than this is touching, in millimetres. */
const TOUCH = 0.2;
/** Space left around a part when a hole is cut for it. */
const CLEAR = 0.5;
/** A piece of a part on the bench, in millimetres. `round` is the way it looks like a circle from. */
interface Piece { min: V3; max: V3; round: 0 | 1 | 2 | "all" | null }

const rod = (axis: "x" | "y" | "z", at: V3, r: number, long: number): Solid => ({ shape: "rod", axis, at, r, long, color: "" }), box = (at: V3, size: V3): Solid => ({ shape: "box", at, size, color: "" });
/** The pieces that `Moving.tsx` draws, as they are at rest. A propeller takes its whole circle. */
const RESTING: Record<string, Solid[]> = {
  led: [rod("y", [0.5, 2.05, 0], 0.95, 2)], "rgb-led": [rod("y", [1.5, 2.55, 0], 1.2, 2.2)], pushbutton: [rod("y", [1, 1.55, 1.5], 0.85, 0.8)], "slide-switch": [box([1, 0.9, 0.75], [1.9, 0.7, 0.6])], potentiometer: [rod("z", [1, 2.7, 0.9], 1.3, 0.9)],
  servo: [box([2.6, 5.7, -7.8], [0.75, 0.25, 6.4])], "dc-motor": [rod("z", [1, 3.4, 1.4], 3.3, 0.2)], stepper: [box([2, 4.45, -8], [0.55, 0.2, 3.4])], mpu6050: [box([3.5, 1.4, -3.5], [8.6, 0.4, 6.2])],
};
function piecesOf(part: Part, foot: number, taken: boolean): Piece[] {
  const m = modelOf(part), side = part.rotation % 180 !== 0, out: Piece[] = [];
  const add = (at: V3, half: V3, round: 0 | 1 | 2 | "all" | null) => {
    const q = rotate(at[0], at[2], part.rotation), h = side ? [half[2], half[1], half[0]] : half, mid = [part.x + q.x, foot + at[1], part.y + q.y];
    out.push({ min: mid.map((n, i) => (n - h[i]) * MM) as V3, max: mid.map((n, i) => (n + h[i]) * MM) as V3, round: side && typeof round === "number" && round !== 1 ? (round === 0 ? 2 : 0) : round });
  };
  for (const s of m.slabs) { const b = slabBox(m, s); add(b.at, b.size.map((n) => n / 2) as V3, null); }
  for (const s of [...m.solids, ...(taken ? [] : RESTING[part.type] ?? []).map((x) => laid(part, x))]) {
    if (s.shape === "box") add(s.at, s.size.map((n) => n / 2) as V3, null);
    else if (s.shape === "ball") add(s.at, [s.r, s.r, s.r], "all");
    else { const r = Math.max(s.r, s.r2 ?? 0), l = s.long / 2, a = { x: 0, y: 1, z: 2 }[s.axis] as 0 | 1 | 2, half: V3 = [r, r, r]; half[a] = l; add(s.at, half, a); }
  }
  return out;
}

/** How deep a piece reaches into an outline. */
function into(q: Spot, o: Outline): number {
  if (o.form === "rect") return -gap(q, { round: false, x: 0, y: 0, w: o.w, h: o.h });
  const r = o.form === "disc" ? o.r : o.h / 2, half = o.form === "slot" ? (o.w - o.h) / 2 : 0, w = q.round ? 0 : q.w / 2, h = q.round ? 0 : q.h / 2;
  return r + (q.round ? q.w / 2 : 0) - Math.hypot(Math.max(0, Math.abs(q.x) - half - w), Math.max(0, Math.abs(q.y) - h));
}
/** Whether a piece passes through a hole without touching it. */
function clears(q: Spot, h: Spot): boolean {
  if (!h.round) return Math.abs(q.x - h.x) + q.w / 2 <= h.w / 2 + TOUCH && Math.abs(q.y - h.y) + q.h / 2 <= h.h / 2 + TOUCH;
  return inside({ ...q, x: q.x - h.x, y: q.y - h.y }, { form: "disc", r: h.w / 2 }, -TOUCH);
}
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
interface Clash { spot: Spot; min: V3; max: V3 }
function clash(piece: Piece, s: Shape, p: Panel): Clash | null {
  const at = place(s, p.at), [u, v, n] = [p.u, p.v, p.n].map((a) => turned(s, a)), mid = piece.min.map((x, i) => (x + piece.max[i]) / 2 - at[i]) as V3, half = piece.min.map((x, i) => (piece.max[i] - x) / 2) as V3, reach = (a: V3) => dot(half, a.map(Math.abs) as V3);
  if (p.thick / 2 + reach(n) - Math.abs(dot(mid, n)) <= TOUCH) return null;
  const spot: Spot = { round: piece.round === "all" || (piece.round !== null && Math.abs(n[piece.round]) > 0.5), x: dot(mid, u), y: dot(mid, v), w: 2 * reach(u), h: 2 * reach(v) };
  if (into(spot, p.outline) <= TOUCH || p.holes.some((h) => clears(spot, spotOf(h, p)))) return null;
  // What's inside the wall is what gets marked.
  const o = p.outline, size = o.form === "disc" ? [o.r * 2, o.r * 2] : [o.w, o.h], wall = [0, 1, 2].map((i) => (Math.abs(u[i]) * size[0] + Math.abs(v[i]) * size[1] + Math.abs(n[i]) * p.thick) / 2);
  return { spot, min: piece.min.map((x, i) => Math.max(x, at[i] - wall[i])) as V3, max: piece.max.map((x, i) => Math.min(x, at[i] + wall[i])) as V3 };
}

const holds = (a: Spot, b: Spot) => (a.round ? inside({ ...b, x: b.x - a.x, y: b.y - a.y }, { form: "disc", r: a.w / 2 }, 0) : inside({ ...b, x: b.x - a.x, y: b.y - a.y }, { form: "rect", w: a.w, h: a.h }, 0));
const both = (all: Spot[]): Spot => { const x0 = Math.min(...all.map((q) => q.x - q.w / 2)), x1 = Math.max(...all.map((q) => q.x + q.w / 2)), y0 = Math.min(...all.map((q) => q.y - q.h / 2)), y1 = Math.max(...all.map((q) => q.y + q.h / 2)); return { round: false, x: (x0 + x1) / 2, y: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0 }; };
/** The shape with a hole that lets these pieces through, or nothing if there's no room for one. */
function cut(s: Shape, p: Panel, spots: Spot[]): Shape | null {
  const near = (n: number) => Math.round(n * 100) / 100, outer = spots.filter((q, i) => !spots.some((o, j) => j !== i && holds(o, q) && (!holds(q, o) || j < i)));
  const grow = (q: Spot): Spot => {
    const more = { ...q, w: q.w + 2 * CLEAR, h: q.h + 2 * CLEAR }; if (q.round || p.open.form !== "rect") return more;
    // Close to an edge there may be less space to leave.
    const clip = (c: number, size: number, open: number) => [Math.max(c - size / 2, RIM - open / 2), Math.min(c + size / 2, open / 2 - RIM)], [x0, x1] = clip(q.x, more.w, p.open.w), [y0, y1] = clip(q.y, more.h, p.open.h);
    return { round: false, x: (x0 + x1) / 2, y: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0 };
  };
  const make = (found: Spot[]): Shape | null => {
    let left = s.holes, all = found;
    // A hole that was too small becomes part of the new one.
    for (;;) { const hit = left.filter((h) => h.on === p.side && all.some((q) => gap(q, spotOf(h, p)) < RIM)); if (!hit.length) break; left = left.filter((h) => !hit.includes(h)); all = all.map((q) => { const mine = hit.map((h) => spotOf(h, p)).filter((h) => gap(q, h) < RIM && !holds(q, h)); return mine.length ? both([q, ...mine]) : q; }); }
    const next = { ...s, holes: [...left, ...all.map((q): Hole => ({ id: freshId("hole"), on: p.side, round: q.round, x: near(q.x), y: near(q.y - p.lift), w: near(q.w), h: near(q.round ? q.w : q.h) }))] };
    if (next.holes.length > 60 || next.holes.some((h) => !(h.w > 0 && h.h > 0)) || problemOf(next)) return null;
    return spots.every((q) => next.holes.some((h) => h.on === p.side && clears(q, spotOf(h, p)))) ? next : null;
  };
  return (outer.every((q) => q.round) && make(outer.map(grow))) || make([grow(both(outer))]);
}

const WALLS: Record<Side, string> = { front: "the front of ", back: "the back of ", left: "the left side of ", right: "the right side of ", bottom: "the bottom of ", top: "the lid of " };
export interface Misfit { key: string; part: string; shape: string; text: string; /** What to do about it, if it isn't the usual advice. */ help?: string; /** How much higher the motor has to be, in millimetres. */ raise?: number; marks: { min: V3; max: V3 }[]; /** The shape with a hole cut for the part. */ fixed: Shape | null }

const overlaps = (a: { min: V3; max: V3 }, b: { min: V3; max: V3 }) => a.min.every((n, i) => n < b.max[i] - TOUCH && a.max[i] > b.min[i] + TOUCH);
/** Whether a triangle reaches into a box. A plane that separates them can only lie along a face of either one, or along a pair of edges. */
function crosses(t: Float32Array, i: number, mid: V3, half: V3): boolean {
  const p = [0, 3, 6].map((k) => [t[i + k] - mid[0], t[i + k + 1] - mid[1], t[i + k + 2] - mid[2]] as V3);
  for (let a = 0; a < 3; a++) if (Math.min(p[0][a], p[1][a], p[2][a]) > half[a] || Math.max(p[0][a], p[1][a], p[2][a]) < -half[a]) return false;
  const e = [0, 1, 2].map((k) => p[(k + 1) % 3].map((n, a) => n - p[k][a]) as V3), n: V3 = [e[0][1] * e[1][2] - e[0][2] * e[1][1], e[0][2] * e[1][0] - e[0][0] * e[1][2], e[0][0] * e[1][1] - e[0][1] * e[1][0]];
  const apart = (axis: V3) => { const d = p.map((q) => dot(q, axis)), r = dot(half, axis.map(Math.abs) as V3); return Math.min(...d) > r || Math.max(...d) < -r; };
  if (apart(n)) return false;
  for (const [x, y, z] of e) if (apart([0, -z, y]) || apart([z, 0, -x]) || apart([-y, x, 0])) return false;
  return true;
}
/** The pieces that an imported model runs through. */
function through(s: Shape, pieces: Piece[], own: { min: V3; max: V3 }): { min: V3; max: V3 }[] {
  const t = trianglesOf(s), m = middle(s), axes = ([[1, 0, 0], [0, 1, 0], [0, 0, 1]] as V3[]).map((a) => turned(s, a)), near: number[] = [];
  for (let i = 0; i < t.length; i += 9) {
    const p: number[] = []; for (let k = 0; k < 9; k += 3) for (let a = 0; a < 3; a++) p.push(m[a] + t[i + k] * axes[0][a] + t[i + k + 1] * axes[1][a] + t[i + k + 2] * axes[2][a]);
    if ([0, 1, 2].every((a) => Math.min(p[a], p[a + 3], p[a + 6]) < own.max[a] && Math.max(p[a], p[a + 3], p[a + 6]) > own.min[a])) near.push(...p);
  }
  const at = Float32Array.from(near);
  return pieces.filter((q) => { const mid = q.min.map((n, i) => (n + q.max[i]) / 2) as V3, half = q.min.map((n, i) => (q.max[i] - n) / 2 - TOUCH) as V3; if (half.some((n) => n <= 0)) return false; for (let i = 0; i < at.length; i += 9) if (crosses(at, i, mid, half)) return true; return false; });
}

/** Every part that goes through a shape. Wires aren't checked, and neither are shapes against each other. */
export function misfits(doc: Pick<ProjectDoc, "parts" | "shapes">): Misfit[] {
  if (!doc.shapes?.length) return [];
  const all = settled(doc), on = mounted(doc), names = shapeNames(doc.shapes), called = (s: Shape) => (isOwn(s) && !s.name ? `the ${names.get(s.id)!.toLowerCase()}` : names.get(s.id)!), foot = footing(doc), out: Misfit[] = [], ready = all.map((s) => ({ s, box: boundsOf(s), panels: panelsOf(s) }));
  for (const s of on.values()) { const low = boundsOf(s).min[1]; if (low < -TOUCH) { const c = called(s); out.push({ key: `${s.id} table`, part: s.mount!.part, shape: s.id, text: `${c[0].toUpperCase()}${c.slice(1)} goes ${Math.ceil(-low)} mm through the table.`, help: "Stand the motor on something higher, such as a block.", raise: Math.ceil(-low) + 2, marks: [], fixed: null }); } }
  for (const part of doc.parts) {
    if (!findDef(part.type) || !Number.isFinite(extent(modelOf(part)).min[0])) continue;
    const pieces = piecesOf(part, foot.get(part.id)!, on.has(part.id)), own = { min: [0, 1, 2].map((i) => Math.min(...pieces.map((p) => p.min[i]))) as V3, max: [0, 1, 2].map((i) => Math.max(...pieces.map((p) => p.max[i]))) as V3 }, name = defOf(part.type).name;
    for (const { s, box: room, panels } of ready) {
      if (s.mount?.part === part.id || !overlaps(own, room)) continue;
      const add = (side: string, where: string, marks: Misfit["marks"], fixed: Shape | null) => out.push({ key: `${part.id} ${s.id} ${side}`, part: part.id, shape: s.id, text: `The ${name} goes through ${where}${called(s)}.`, marks, fixed });
      if (!isOwn(s)) { const hit = through(s, pieces, own); if (hit.length) add("", "", hit.map(({ min, max }) => ({ min, max })), null); continue; }
      for (const p of panels) { const hit = pieces.flatMap((q) => clash(q, s, p) ?? []); if (hit.length) add(p.side, s.kind === "box" ? WALLS[p.side] : "", hit.map(({ min, max }) => ({ min, max })), cut(s, p, hit.map((h) => h.spot))); }
    }
  }
  return out;
}
