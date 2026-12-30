import type { ProjectDoc } from "@protolab/shared";
import { placePin } from "../circuit/netlist";
import { MM } from "./shapes/kinds";
import { settled } from "./shapes/mount";
import { boundsOf } from "./shapes/panels";
import { extent, footing, modelOf, type V3 } from "./models";

/** How wide the camera sees, in degrees from top to bottom. */
export const FOV = 35;
/** Which way each view looks from. "corner" is what you see first. Straight down needs a hair of tilt, so that "up" is still known. */
export const VIEWS = { corner: [0.17, 0.8, 0.72], top: [0, 1, 0.0005], front: [0, 0.16, 1], side: [1, 0.16, 0] } as const satisfies Record<string, V3>;
export interface Room { min: V3; max: V3 }

/** The space that everything on the bench takes up. */
export function room(doc: Pick<ProjectDoc, "parts" | "shapes">): Room {
  const min: V3 = [Infinity, 0, Infinity], max: V3 = [-Infinity, 6, -Infinity], foot = footing(doc);
  for (const p of doc.parts) {
    const e = extent(modelOf(p)); if (!Number.isFinite(e.min[0])) continue;
    for (const x of [e.min[0], e.max[0]]) for (const y of [e.min[2], e.max[2]]) { const q = placePin(p, { name: "", about: "", x, y }); min[0] = Math.min(min[0], q.x); max[0] = Math.max(max[0], q.x); min[2] = Math.min(min[2], q.y); max[2] = Math.max(max[2], q.y); }
    max[1] = Math.max(max[1], foot.get(p.id)! + e.max[1]);
  }
  for (const s of settled(doc)) { const b = boundsOf(s); for (const i of [0, 1, 2]) { min[i] = Math.min(min[i], b.min[i] / MM); max[i] = Math.max(max[i], b.max[i] / MM); } }
  return Number.isFinite(min[0]) ? { min, max } : { min: [0, 0, 0], max: [60, 6, 30] };
}

const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: V3): V3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
/** Where the camera goes to see the whole room from one side, with a little space around it. */
export function cameraFor(from: Readonly<V3>, r: Room, aspect: number, space = 1.1): { position: V3; target: V3 } {
  const back = unit([...from]), right = unit([back[2], 0, -back[0]]), up: V3 = [back[1] * right[2] - back[2] * right[1], back[2] * right[0] - back[0] * right[2], back[0] * right[1] - back[1] * right[0]];
  const mid = r.min.map((n, i) => (n + r.max[i]) / 2) as V3, tall = Math.tan((FOV * Math.PI) / 360) / space, wide = tall * aspect;
  let far = 1;
  for (const x of [r.min[0], r.max[0]]) for (const y of [r.min[1], r.max[1]]) for (const z of [r.min[2], r.max[2]]) { const p: V3 = [x - mid[0], y - mid[1], z - mid[2]]; far = Math.max(far, dot(p, back) + Math.max(Math.abs(dot(p, right)) / wide, Math.abs(dot(p, up)) / tall)); }
  return { position: [mid[0] + back[0] * far, mid[1] + back[1] * far, mid[2] + back[2] * far], target: mid };
}
