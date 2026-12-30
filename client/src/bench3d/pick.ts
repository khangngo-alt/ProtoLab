import type { Part, ProjectDoc } from "@protolab/shared";
import { rotate, type Netlist, type PlacedPin } from "../circuit/netlist";
import { defOf, findDef } from "../parts/registry";
import { stacked } from "../workbench/edit";
import { BOARD_TOP, extent, footing, modelOf, tipOf, type V3 } from "./models";
import { MM } from "./shapes/kinds";
import { holdsAt, topOf } from "./shapes/panels";

/** The line from the eye through the pointer. `dir` has a length of 1. */
export interface Ray { from: V3; dir: V3 }
export interface Tip { pin: PlacedPin; at: V3 }
/** Every pin and hole with the point a wire plugs into. Parts on top of others come first. */
export const tipsOf = (doc: ProjectDoc, net: Netlist, foot: Map<string, number>): Tip[] =>
  stacked(doc).reverse().flatMap((p) => defOf(p.type).pins.map((d) => { const pin = net.pin(p.id, d.name)!; return { pin, at: tipOf(doc, foot, pin) }; }));

const REACH = 0.45, /** How far behind a surface a pin may be and still count as on it. */ SLACK = 1.4;
/** The pin or hole under the pointer. `hit` is the first thing the line meets, so pins behind it are left out. With `own`, that part's own pins count even through its body. */
export function pinOnRay(tips: Tip[], ray: Ray, hit: { far: number; part: string | null; own?: boolean } | null): PlacedPin | null {
  let best: PlacedPin | null = null, d = REACH;
  for (const { pin, at } of tips) {
    const v = at.map((n, i) => n - ray.from[i]) as V3, along = v[0] * ray.dir[0] + v[1] * ray.dir[1] + v[2] * ray.dir[2];
    if (along <= 0 || (hit && along > hit.far + SLACK && !(hit.own && hit.part === pin.ref.part))) continue;
    const off = Math.hypot(v[0] - ray.dir[0] * along, v[1] - ray.dir[1] * along, v[2] - ray.dir[2] * along);
    if (off < d - 1e-6) { d = off; best = pin; }
  }
  return best;
}

/** Where the line meets a level surface. Nothing if it points at the sky, or so far away that it would be no use. */
export function onPlane(ray: Ray, y: number): V3 | null {
  const t = (y - ray.from[1]) / ray.dir[1];
  return ray.dir[1] < -1e-6 && t > 0 && t < 3000 ? [ray.from[0] + ray.dir[0] * t, y, ray.from[2] + ray.dir[2] * t] : null;
}
/** How high up an upright line the pointer is. Nothing when looking almost straight down it. */
export function onUpright(ray: Ray, x: number, z: number): number | null {
  const [dx, dy, dz] = ray.dir, wx = ray.from[0] - x, wy = ray.from[1], wz = ray.from[2] - z, flat = 1 - dy * dy; if (flat < 0.12) return null;
  return wy - (dy * (dx * wx + dz * wz)) / flat;
}
/** How far the line passes from a point. */
export function passes(ray: Ray, p: V3): number {
  const v = p.map((n, i) => n - ray.from[i]), along = v[0] * ray.dir[0] + v[1] * ray.dir[1] + v[2] * ray.dir[2]; return along <= 0 ? Infinity : Math.hypot(...v.map((n, i) => n - ray.dir[i] * along));
}
/** Where a new part goes when it's let go under the pointer, with its middle there. */
export function landing(doc: Pick<ProjectDoc, "parts" | "shapes">, type: string, ray: Ray): { x: number; y: number } | null {
  const def = defOf(type), foot = footing(doc), boards = def.isBreadboard ? [] : doc.parts.filter((b) => findDef(b.type)?.isBreadboard);
  const on = (b: Part, x: number, z: number) => { const q = rotate(x - b.x, z - b.y, (360 - b.rotation) % 360), { w, h } = defOf(b.type).box; return q.x >= 0 && q.x <= w && q.y >= 0 && q.y <= h; };
  // The highest surface that the line really meets: a breadboard, a plate, the floor of a box, or the table.
  const tops = [...boards.map((b) => { const y = foot.get(b.id)! + BOARD_TOP; return { y, at: (p: V3) => on(b, p[0], p[2]) }; }), ...(doc.shapes ?? []).map((s) => { const y = topOf(s); return { y: (y ?? 0) / MM, at: (p: V3) => y !== null && holdsAt(s, p[0] * MM, p[2] * MM) !== null }; })].sort((a, b) => b.y - a.y);
  let p = onPlane(ray, 0); for (const t of tops) { const q = onPlane(ray, t.y); if (q && t.at(q)) { p = q; break; } }
  if (!p) return null;
  const e = extent(modelOf({ id: "", type, x: 0, y: 0, rotation: 0, props: def.defaults })), standing = def.pluggable && def.pins.every((q) => q.y === def.pins[0].y);
  // A standing part is held by its legs, because those are what has to meet the holes.
  const xs = def.pins.map((q) => q.x), mid = standing ? [(Math.min(...xs) + Math.max(...xs)) / 2, def.pins[0].y] : [(e.min[0] + e.max[0]) / 2, (e.min[2] + e.max[2]) / 2];
  return { x: Math.round(p[0] - mid[0]), y: Math.round(p[2] - mid[1]) };
}

/** A knob's new position after the pointer moved by this many pixels. Sideways and upwards both work, because a knob can face any way in 3D. */
export const turnFrom = (turn: number, dx: number, dy: number) => Math.min(1, Math.max(0, turn + (dx - dy) / 220));
