import type { Mesh } from "three";
import { OBJLoader } from "three/examples/jsm/loaders/OBJLoader.js";
import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js";
import { simplify, type Packed } from "./simplify";

const NONE = "There's no 3D shape in this file.";
/** Reads an STL or OBJ file. Throws an Error whose message can be shown as it is. */
export function readModel(name: string, data: ArrayBuffer): Packed {
  const obj = /\.obj$/i.test(name); let soup: Float32Array;
  try {
    if (obj) {
      const all: ArrayLike<number>[] = []; new OBJLoader().parse(new TextDecoder().decode(data)).traverse((o) => { const m = o as Mesh; if (!m.isMesh) return; const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry; all.push(g.attributes.position?.array ?? []); });
      soup = new Float32Array(all.reduce((n, a) => n + a.length, 0)); let i = 0; for (const a of all) { soup.set(a, i); i += a.length; }
    } else {
      soup = Float32Array.from(new STLLoader().parse(data).attributes.position?.array ?? []);
      // STL files count z upwards.
      for (let i = 0; i < soup.length; i += 3) { const y = soup[i + 1]; soup[i + 1] = soup[i + 2]; soup[i + 2] = -y; }
    }
  } catch { throw new Error(`This file couldn't be read. It may be damaged, or not really an ${obj ? "OBJ" : "STL"} file.`); }
  if (soup.length < 9) throw new Error(NONE);
  const p = simplify(soup); if (!p.faces.length || p.size.some((n) => !(n > 0))) throw new Error("This model is completely flat, so there's nothing to show in 3D.");
  return p;
}
