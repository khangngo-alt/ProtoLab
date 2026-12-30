/** A model with this many triangles still draws smoothly, and takes about 120 KB in a project. */
export const TRIANGLES = 10_000;
const TOP = 65_535, STEP = 65_536;
export interface Packed { /** Three steps for each corner, from 0 to 65535 across the model's size. */ points: Uint16Array; faces: Uint16Array; /** In the file's own units. */ size: [number, number, number]; /** How many triangles the file had. */ was: number }

/** Joins corners that are at the same place, and merges ones close together until there are few enough triangles. `soup` has nine numbers for each triangle. */
export function simplify(soup: Float32Array, limit = TRIANGLES): Packed {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity], was = soup.length / 9 | 0;
  for (let i = 0; i < was * 9; i++) { const n = soup[i], a = i % 3; if (!Number.isFinite(n)) throw new Error("This file is damaged: some of its corners have no place."); if (n < min[a]) min[a] = n; if (n > max[a]) max[a] = n; }
  const size = max.map((n, i) => n - min[i]) as Packed["size"], ids = new Map<number, number>(), at: number[] = [];
  const corner = (i: number) => {
    const q = [0, 1, 2].map((a) => (size[a] ? Math.round(((soup[i + a] - min[a]) / size[a]) * TOP) : 0)), key = (q[0] * STEP + q[1]) * STEP + q[2]; let id = ids.get(key);
    if (id === undefined) { ids.set(key, (id = at.length / 3)); at.push(q[0], q[1], q[2]); } return id;
  };
  const tris: number[] = [];
  for (let i = 0; i < was; i++) { const a = corner(i * 9), b = corner(i * 9 + 3), c = corner(i * 9 + 6); if (a !== b && b !== c && a !== c) tris.push(a, b, c); }
  if (tris.length / 3 <= limit) return { points: Uint16Array.from(at), faces: Uint16Array.from(tris), size, was };

  // Corners in the same small cube become one. The cubes are as small as the limit allows.
  const longest = Math.max(...size), scale = size.map((n) => n / longest / TOP), count = at.length / 3;
  const merge = (cells: number) => {
    const seen = new Map<number, number>(), of = new Uint32Array(count);
    for (let i = 0; i < count; i++) { const [x, y, z] = [0, 1, 2].map((a) => Math.min(cells - 1, Math.floor(at[i * 3 + a] * scale[a] * cells))), key = (x * STEP + y) * STEP + z; let id = seen.get(key); if (id === undefined) seen.set(key, (id = seen.size)); of[i] = id; }
    const faces: number[] = [], once = new Set<string>();
    for (let i = 0; i < tris.length; i += 3) {
      const a = of[tris[i]], b = of[tris[i + 1]], c = of[tris[i + 2]]; if (a === b || b === c || a === c) continue;
      const low = Math.min(a, b, c), key = a === low ? `${a} ${b} ${c}` : b === low ? `${b} ${c} ${a}` : `${c} ${a} ${b}`; if (once.has(key)) continue; once.add(key); faces.push(a, b, c);
      if (faces.length / 3 > limit) return null;
    }
    return { of, faces, groups: seen.size };
  };
  let low = 2, high = 1024, best = merge(low)!;
  while (high - low > 1) { const mid = (low + high) >> 1, m = merge(mid); if (m) { best = m; low = mid; } else high = mid; }

  // Each merged corner goes where the flat faces around it meet, so that edges stay sharp.
  const { of, faces, groups } = best, mean = new Float64Array(groups * 4), quad = new Float64Array(groups * 9), p = (i: number, a: number) => at[i * 3 + a] * scale[a];
  for (let i = 0; i < count; i++) { const g = of[i] * 4; for (let a = 0; a < 3; a++) mean[g + a] += p(i, a); mean[g + 3]++; }
  for (let g = 0; g < groups; g++) for (let a = 0; a < 3; a++) mean[g * 4 + a] /= mean[g * 4 + 3];
  for (let i = 0; i < tris.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => [0, 1, 2].map((x) => p(tris[i + k], x))), e = b.map((n, k) => n - a[k]), f = c.map((n, k) => n - a[k]), n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], l = Math.hypot(...n); if (!l) continue;
    const u = n.map((x) => x / l);
    for (let k = 0; k < 3; k++) {
      const g = of[tris[i + k]], q = g * 9, off = u[0] * (a[0] - mean[g * 4]) + u[1] * (a[1] - mean[g * 4 + 1]) + u[2] * (a[2] - mean[g * 4 + 2]);
      [u[0] * u[0], u[0] * u[1], u[0] * u[2], u[1] * u[1], u[1] * u[2], u[2] * u[2], u[0] * off, u[1] * off, u[2] * off].forEach((x, j) => { quad[q + j] += x * l; });
    }
  }
  const points = new Uint16Array(groups * 3), reach = 1 / low;
  for (let g = 0; g < groups; g++) {
    const [xx, xy, xz, yy, yz, zz, bx, by, bz] = quad.subarray(g * 9, g * 9 + 9), soft = (xx + yy + zz) * 0.01 || 1, A = xx + soft, B = yy + soft, C = zz + soft;
    const det = A * (B * C - yz * yz) - xy * (xy * C - yz * xz) + xz * (xy * yz - B * xz);
    const d = [bx * (B * C - yz * yz) - xy * (by * C - yz * bz) + xz * (by * yz - B * bz), A * (by * C - yz * bz) - bx * (xy * C - yz * xz) + xz * (xy * bz - by * xz), A * (B * bz - by * yz) - xy * (xy * bz - by * xz) + bx * (xy * yz - B * xz)];
    for (let a = 0; a < 3; a++) { const move = Math.max(-reach, Math.min(reach, det ? d[a] / det : 0)); points[g * 3 + a] = scale[a] ? Math.max(0, Math.min(TOP, Math.round((mean[g * 4 + a] + move) / scale[a]))) : 0; }
  }
  return { points, faces: Uint16Array.from(faces), size, was };
}
