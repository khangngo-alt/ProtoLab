import type { Part, ProjectDoc, Shape } from "@protolab/shared";
import { findDef } from "../../parts/registry";
import { editShape, moveParts, pluggedInto } from "../../workbench/edit";
import { centre } from "../models";
import { MM } from "./kinds";
import { mounted, settled, takeOff } from "./mount";
import { boundsOf, holdsAt, topOf } from "./panels";

/** What moves with a shape: everything fixed to it, what's fixed to that, and what's plugged into its breadboards. */
export function riders(doc: ProjectDoc, id: string): { parts: Set<string>; shapes: Set<string> } {
  const parts = new Set<string>(), shapes = new Set<string>(), go = (s: Shape | undefined) => {
    for (const x of s?.carries ?? []) {
      const part = doc.parts.find((p) => p.id === x), shape = doc.shapes!.find((o) => o.id === x);
      if (part) { parts.add(x); if (findDef(part.type)?.isBreadboard) for (const p of pluggedInto(doc, x)) parts.add(p); }
      else if (shape && x !== id && !shapes.has(x)) { shapes.add(x); go(shape); }
    }
  };
  go(doc.shapes?.find((s) => s.id === id)); return { parts, shapes };
}
export const carrierOf = (doc: Pick<ProjectDoc, "shapes">, id: string) => doc.shapes?.find((s) => s.carries?.includes(id));
/** How far one press of an arrow key moves a shape. Parts have to stay in line with the holes of a breadboard. */
export const stepOf = (doc: ProjectDoc, id: string, far: boolean) => (riders(doc, id).parts.size ? MM : 1) * (far ? 10 : 1);

/** Puts a shape somewhere else, with everything fixed to it. */
export function moveShape(doc: ProjectDoc, id: string, x: number, z: number): ProjectDoc {
  const s = doc.shapes?.find((o) => o.id === id); if (!s || s.mount) return doc;
  const { parts, shapes } = riders(doc, id), snap = (n: number) => (parts.size ? Math.round(n / MM) : n / MM), dx = snap(x - s.x), dz = snap(z - s.z); if (!dx && !dz) return doc;
  const next = parts.size ? moveParts(doc, parts, dx, dz) : doc;
  return { ...next, shapes: next.shapes!.map((o) => (o.id === id || shapes.has(o.id) ? { ...o, x: o.x + dx * MM, z: o.z + dz * MM } : o)) };
}
const quarter = (n: number) => ((n + 90) % 360) as Part["rotation"];
/** Turns a shape by a quarter, with everything fixed to it. One on a motor is turned on its shaft. */
export function turnShape(doc: ProjectDoc, id: string): ProjectDoc {
  const s = doc.shapes?.find((o) => o.id === id); if (!s) return doc;
  const { parts, shapes } = riders(doc, id); if (!parts.size && !shapes.size) return editShape(doc, id, { spin: quarter(s.spin) });
  // Turning around a whole step keeps parts on whole steps, and four turns end where they began.
  const near = (n: number) => (parts.size ? Math.round(n / MM) : n / MM), qx = near(s.x), qz = near(s.z), turn = (x: number, z: number) => ({ x: qx - (z - qz), z: qz + (x - qx) });
  return {
    ...doc, shapes: doc.shapes!.map((o) => { if (o.id !== id && !shapes.has(o.id)) return o; const p = turn(o.x / MM, o.z / MM); return { ...o, x: p.x * MM, z: p.z * MM, spin: quarter(o.spin) }; }),
    parts: doc.parts.map((o) => { if (!parts.has(o.id)) return o; const p = turn(o.x, o.y); return { ...o, x: p.x, y: p.z, rotation: quarter(o.rotation) }; }),
    wires: doc.wires.map((w) => (parts.has(w.from.part) && parts.has(w.to.part) ? { ...w, bends: w.bends.map((b) => { const p = turn(b.x, b.y); return { x: p.x, y: p.z }; }) } : w)),
  };
}
/** Changes a shape. Shapes fixed on top of it go up and down with its surface. Parts do that by themselves. */
export function changeShape(doc: ProjectDoc, id: string, change: Partial<Shape>): ProjectDoc {
  const was = doc.shapes?.find((s) => s.id === id), next = editShape(doc, id, change), now = next.shapes?.find((s) => s.id === id); if (!was || !now) return doc;
  const a = topOf(was), b = topOf(now), up = a !== null && b !== null ? b - a : now.up - was.up; if (!up) return next;
  const { shapes } = riders(doc, id); return shapes.size ? { ...next, shapes: next.shapes!.map((s) => (shapes.has(s.id) ? { ...s, up: Math.max(0, s.up + up) } : s)) } : next;
}

/** The shape that something stands on or over, which it could be fixed to. */
export function under(doc: ProjectDoc, id: string): Shape | null {
  const part = doc.parts.find((p) => p.id === id), shape = doc.shapes?.find((s) => s.id === id); if ((!part && !shape) || shape?.mount || !doc.shapes?.length) return null;
  // What's plugged into a breadboard already moves with it.
  if (part && !findDef(part.type)?.isBreadboard && doc.parts.some((b) => findDef(b.type)?.isBreadboard && pluggedInto(doc, b.id).has(id))) return null;
  const mid = part && centre(part), [x, z] = mid ? [mid.x * MM, mid.y * MM] : [shape!.x, shape!.z], mine = shape ? riders(doc, id).shapes : new Set<string>();
  let best: Shape | null = null, top = -1;
  for (const s of doc.shapes) { if (s.id === id || mine.has(s.id)) continue; const y = holdsAt(s, x, z); if (y !== null && y > top) { best = s; top = y; } }
  return best;
}
/** Lets go of something, and with `to` fixes it there. A shape is lifted onto the surface if it was below it. */
export function fixTo(doc: ProjectDoc, id: string, to: string | null): ProjectDoc {
  const top = to === null ? null : topOf(doc.shapes!.find((s) => s.id === to)!), self = doc.shapes?.find((s) => s.id === id);
  if (to !== null && (to === id || self?.mount || riders(doc, id).shapes.has(to))) return doc;
  const next = { ...doc, shapes: doc.shapes?.map((s) => { const had = s.carries?.includes(id); return s.id === to ? (had ? s : { ...s, carries: [...(s.carries ?? []), id] }) : had ? { ...s, carries: s.carries!.filter((x) => x !== id) } : s; }) };
  return self && top !== null && boundsOf(self).min[1] < top ? changeShape(next, id, { up: top }) : next;
}
/** Puts a shape on a motor's shaft, or takes it off. */
export function mountOn(doc: ProjectDoc, id: string, motor: string | null): ProjectDoc {
  const s = settled(doc).find((o) => o.id === id); if (!s) return doc;
  if (motor === null) return { ...doc, shapes: doc.shapes!.map((o) => (o.id === id ? takeOff(s) : o)) };
  if (mounted(doc).get(motor)?.id === id) return doc;
  const hole = s.holes.find((h) => h.id === s.mount?.hole) ?? s.holes.find((h) => h.round), at = settled(doc), free = fixTo(doc, id, null).shapes!;
  return { ...doc, shapes: free.map((o, i) => {
    if (o.id !== id) return o.mount?.part === motor ? takeOff(at[i]) : o;
    const { carries: _left, ...rest } = o; return { ...rest, spin: 0, down: "bottom", mount: { part: motor, ...(hole && { hole: hole.id }) } };
  }) };
}
