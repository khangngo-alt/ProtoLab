import { ProjectDocSchema, type ProjectDoc, type Shape } from "@protolab/shared";
import { freshId } from "../../circuit/ids";
import { COLORS } from "./kinds";
import type { Packed } from "./simplify";

const text = (a: Uint16Array) => { const b = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); let s = ""; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(s); };
const steps = (s: string) => { const raw = atob(s), b = new Uint8Array(raw.length & ~1); for (let i = 0; i < b.length; i++) b[i] = raw.charCodeAt(i); return new Uint16Array(b.buffer); };

export const UNITS = [["mm", "Millimetres", 1], ["cm", "Centimetres", 10], ["in", "Inches", 25.4]] as const;
export const LARGEST = 1000;
/** Turns an imported model into a shape. `scale` is how many millimetres one of the file's units is. */
export const makeModel = (p: Packed, scale: number, name: string, x: number, z: number): Shape => ({
  id: freshId("shape"), kind: "model", name: name.slice(0, 60), x, z, up: 0, spin: 0, down: "bottom", w: p.size[0] * scale, h: p.size[1] * scale, d: p.size[2] * scale, color: COLORS[0], holes: [], mesh: { points: text(p.points), faces: text(p.faces) },
});
/** The model's triangles in millimetres from its middle. A damaged file gives none. Kept, because reading them again on every move would be slow. */
const read = new WeakMap<NonNullable<Shape["mesh"]>, { size: string; at: Float32Array }>();
export function trianglesOf(s: Shape): Float32Array {
  if (!s.mesh) return new Float32Array();
  const size = `${s.w} ${s.h} ${s.d}`, had = read.get(s.mesh); if (had?.size === size) return had.at;
  let at = new Float32Array();
  try {
    const points = steps(s.mesh.points), faces = steps(s.mesh.faces), n = points.length / 3 | 0, side = [s.w, s.h, s.d];
    if (faces.every((i) => i < n)) { at = new Float32Array((faces.length - (faces.length % 3)) * 3); for (let i = 0; i < at.length; i++) at[i] = (points[faces[i / 3 | 0] * 3 + (i % 3)] / 65_535 - 0.5) * side[i % 3]; }
  } catch { /* It isn't base64. */ }
  read.set(s.mesh, { size, at }); return at;
}

/** An account keeps projects of up to 1 MB. This leaves room for code and wiring. */
const ROOM = 800_000;
/** Why a model can't be added, in words. */
export function noRoom(doc: ProjectDoc, s: Shape): string | null {
  const next = { ...doc, shapes: [...(doc.shapes ?? []), s] };
  if (JSON.stringify(next).length > ROOM) return "This project has no room for another model. Delete one first, or start a new project for it.";
  return ProjectDocSchema.safeParse(next).success ? null : "This model can't be added to the project.";
}
