import type { Hole, Part, ProjectDoc, Shape, Side } from "@protolab/shared";
import { rotate } from "../../circuit/netlist";
import { footing, lay, sideways } from "../models";
import { MM } from "./kinds";
import { panelsOf, place, sizeOf, spotOf, standing, turned, type Panel, type V3 } from "./panels";

type Bench = Pick<ProjectDoc, "parts" | "shapes">;
/** Where a shape meets each motor's shaft, in the motor's own steps, and which way the shaft points. */
const SHAFTS: Record<string, { at: V3; axis: V3 }> = { servo: { at: [2.6, 5.1, -5.2], axis: [0, 1, 0] }, stepper: { at: [2, 3.7, -6.5], axis: [0, 1, 0] }, "dc-motor": { at: [1, 3.4, 0.6], axis: [0, 0, 1] } };
export const isMotor = (type: string) => type in SHAFTS;
export interface Shaft { /** In millimetres. */ at: V3; axis: V3; /** Points to the right of the shaft, seen from its end. */ right: V3 }
export function shaftOf(part: Part, foot: number): Shaft | null {
  const s = SHAFTS[part.type]; if (!s) return null;
  const at = lay(part, s.at), way = (v: V3): V3 => { const q = rotate(v[0], v[2], part.rotation); return [q.x || 0, v[1], q.y || 0]; }, p = way(at);
  return { at: [(part.x + p[0]) * MM, (foot + p[1]) * MM, (part.y + p[2]) * MM], axis: way(sideways(part) ? [0, 0, 1] : s.axis), right: way([1, 0, 0]) };
}

const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], neg = (a: V3) => a.map((n) => -n || 0) as V3;
const TURNS = (["bottom", "top", "front", "back", "left", "right"] as Side[]).flatMap((down) => ([0, 90, 180, 270] as const).map((spin) => ({ down, spin })));
/** The hole that a shaft goes through, or nothing for the middle. */
export const hubOf = (s: Shape): Hole | undefined => s.holes.find((h) => h.id === s.mount?.hole);
/** A shape on a shaft, as it is while the motor rests. `spin` says how far it was turned on the shaft. */
function onShaft(s: Shape, shaft: Shaft): Shape {
  const [, h] = sizeOf(s), hole = hubOf(s), panels = panelsOf(s), found = panels.find((p) => p.side === hole?.on);
  const p: Pick<Panel, "at" | "u" | "v" | "n" | "thick" | "lift"> = found ?? panels[0] ?? { at: [0, 0, 0], u: [1, 0, 0], v: [0, 0, -1], n: [0, 1, 0], thick: h, lift: 0 }, q = hole && found ? spotOf(hole, p) : { x: 0, y: 0 };
  // A box is pushed onto the shaft from outside, so that the motor isn't inside it.
  const out = s.kind === "box" && !!found && found.side !== "bottom", n = out ? neg(p.n) : p.n, u = out ? neg(p.u) : p.u, base = [0, 1, 2].map((i) => p.at[i] + p.u[i] * q.x + p.v[i] * q.y - (n[i] * p.thick) / 2) as V3;
  let right = shaft.right; for (let i = 0; i < s.spin / 90; i++) right = cross(shaft.axis, right);
  const t = TURNS.find((x) => dot(turned(x, n), shaft.axis) > 0.5 && dot(turned(x, u), right) > 0.5)!, off = turned(t, base), mid = shaft.at.map((a, i) => a - off[i]) as V3, next = { ...s, ...t };
  return { ...next, x: mid[0], z: mid[2], up: mid[1] - standing(next)[1] / 2 };
}

/** Shapes that go on a shaft when they are dragged to it. Others only go on when asked, because plates and boxes are often put around a motor. */
export const goesOn = (s: Shape) => s.kind === "arm" || s.kind === "wheel" || (s.kind === "model" && s.holdAt === undefined);
/** The motors without a shape on their shaft, and where to aim for each. */
export function freeShafts(doc: Bench): { id: string; at: V3 }[] {
  const foot = footing(doc), taken = mounted(doc); return doc.parts.flatMap((p) => { const s = taken.has(p.id) ? null : shaftOf(p, foot.get(p.id)!); return s ? [{ id: p.id, at: s.at.map((n) => n / MM) as V3 }] : []; });
}
/** Where the holes of a shape are, in steps of the bench. */
export const holeSpots = (s: Shape): { id: string; at: V3 }[] => panelsOf(s).flatMap((p) => s.holes.filter((h) => h.on === p.side && h.round).map((h) => { const q = spotOf(h, p); return { id: h.id, at: place(s, [0, 1, 2].map((i) => p.at[i] + p.u[i] * q.x + p.v[i] * q.y) as V3).map((n) => n / MM) as V3 }; }));

const kept = new WeakMap<Shape[], { parts: Part[]; out: Shape[] }>(), NONE: Shape[] = [];
/** Every shape where it really is. The place of one on a motor follows from the motor, so it isn't saved. */
export function settled(doc: Bench): Shape[] {
  if (!doc.shapes?.length) return NONE; if (!doc.shapes.some((s) => s.mount)) return doc.shapes;
  const had = kept.get(doc.shapes); if (had?.parts === doc.parts) return had.out;
  const foot = footing(doc), out = doc.shapes.map((s) => { const motor = s.mount && doc.parts.find((p) => p.id === s.mount!.part), shaft = motor && shaftOf(motor, foot.get(motor.id)!); return shaft ? onShaft(s, shaft) : s; });
  kept.set(doc.shapes, { parts: doc.parts, out }); return out;
}
/** Leaves a shape where it is, but no longer on its motor. */
export const takeOff = (settledShape: Shape): Shape => { const { mount: _gone, ...s } = settledShape; return { ...s, up: Math.min(2000, Math.max(0, s.up)) }; };
/** The shape on each motor. */
export const mounted = (doc: Bench): Map<string, Shape> => new Map(settled(doc).filter((s) => s.mount).map((s) => [s.mount!.part, s]));
