import type { Shape } from "@protolab/shared";
import { meshOf, type Triangles } from "./mesh";

/** Space between a box and its lid on the printer. */
const APART = 5;
/** Lies on the printer's bed. Printers count z upwards, where the bench counts y. */
function bed(t: Triangles, x: number): number[] {
  let low = Infinity; for (let i = 1; i < t.length; i += 3) low = Math.min(low, t[i]);
  const out: number[] = new Array(t.length); for (let i = 0; i < t.length; i += 3) { out[i] = t[i] + x; out[i + 1] = -t[i + 2]; out[i + 2] = t[i + 1] - low; }
  return out;
}
/** A shape as an STL file in millimetres, lying flat. The lid of a box lies beside it. */
export function stlOf(s: Shape): ArrayBuffer {
  const { body, lid } = meshOf(s), t = [...bed(body, 0), ...(lid ? bed(lid, s.w + APART) : [])], count = t.length / 9;
  const buffer = new ArrayBuffer(84 + count * 50), v = new DataView(buffer); new TextEncoder().encodeInto("ProtoLab, millimetres", new Uint8Array(buffer, 0, 80)); v.setUint32(80, count, true);
  for (let i = 0; i < count; i++) {
    const p = t.slice(i * 9, i * 9 + 9), a = [p[3] - p[0], p[4] - p[1], p[5] - p[2]], b = [p[6] - p[0], p[7] - p[1], p[8] - p[2]], n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], l = Math.hypot(...n) || 1;
    [...n.map((x) => x / l), ...p].forEach((x, j) => v.setFloat32(84 + i * 50 + j * 4, x, true));
  }
  return buffer;
}
