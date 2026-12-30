import { ProjectDocSchema } from "@protolab/shared";
import { SphereGeometry } from "three";
import { describe, expect, test } from "vitest";
import { makeShape } from "../../../src/bench3d/shapes/kinds";
import { makeModel, noRoom, trianglesOf } from "../../../src/bench3d/shapes/model";
import { readModel } from "../../../src/bench3d/shapes/read";
import { simplify, TRIANGLES } from "../../../src/bench3d/shapes/simplify";
import { stlOf } from "../../../src/bench3d/shapes/stl";
import { doc } from "../../fixtures";

const bytes = (s: string) => new TextEncoder().encode(s).buffer as ArrayBuffer;
const CUBE = `v 0 0 0\nv 2 0 0\nv 2 3 0\nv 0 3 0\nv 0 0 4\nv 2 0 4\nv 2 3 4\nv 0 3 4\nf 1 4 3 2\nf 5 6 7 8\nf 1 2 6 5\nf 2 3 7 6\nf 3 4 8 7\nf 4 1 5 8\n`;
const sizeOfAll = (t: Float32Array) => [0, 1, 2].map((a) => { let lo = Infinity, hi = -Infinity; for (let i = a; i < t.length; i += 3) { lo = Math.min(lo, t[i]); hi = Math.max(hi, t[i]); } return hi - lo; });

test("an OBJ file keeps its size and its corners", () => { const p = readModel("x.obj", bytes(CUBE)); expect(p.size).toEqual([2, 3, 4]); expect(p.was).toBe(12); expect(p.points).toHaveLength(24); const m = makeModel(p, 25.4, "x", 0, 0); expect([m.w, m.h, m.d]).toEqual([2, 3, 4].map((n) => expect.closeTo(n * 25.4))); expect(sizeOfAll(trianglesOf(m))).toEqual([50.8, 76.2, 101.6].map((n) => expect.closeTo(n, 1))); });
test("an STL file stands up the right way", () => expect(readModel("x.STL", stlOf(makeShape("plate", 0, 0))).size).toEqual([100, 3, 70].map((n) => expect.closeTo(n, 3))));
test("an STL written as text is read too", () => expect(readModel("t.stl", bytes("solid t\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 1\nendloop\nendfacet\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 2\nendloop\nendfacet\nendsolid t\n")).was).toBe(2));
test("a large model is simplified and keeps its shape", () => {
  const g = new SphereGeometry(50, 300, 200).toNonIndexed(), p = simplify(Float32Array.from(g.attributes.position.array)); expect(p.was).toBeGreaterThan(100_000); expect(p.faces.length / 3).toBeLessThanOrEqual(TRIANGLES); expect(p.faces.length / 3).toBeGreaterThan(TRIANGLES / 3);
  const m = makeModel(p, 1, "ball", 0, 0), t = trianglesOf(m); let far = 0; for (let i = 0; i < t.length; i += 3) far = Math.max(far, Math.abs(Math.hypot(t[i], t[i + 1], t[i + 2]) - 50)); expect(far).toBeLessThan(1); expect(JSON.stringify(m).length).toBeLessThan(160_000);
});
describe("files that can't be used say why", () => {
  test.each<[string, ArrayBuffer, RegExp]>([["a.stl", new ArrayBuffer(0), /./], ["a.stl", bytes("hello, this is not a model at all, and it goes on for a good while so that it's longer than a header would be, on and on"), /./], ["a.obj", bytes("hello"), /no 3D shape/], ["a.obj", bytes("v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n"), /flat/], ["cut.stl", stlOf(makeShape("plate", 0, 0)).slice(0, 300), /./]])("%s %#", (name, data, why) => { expect(() => readModel(name, data)).toThrow(why); });
});
test("a project has room for a few models, and then says no", () => {
  const p = simplify(Float32Array.from(new SphereGeometry(50, 300, 200).toNonIndexed().attributes.position.array)); let d = doc([], []), n = 0; for (; n < 20; n++) { const m = makeModel(p, 1, "ball", 0, 0); if (noRoom(d, m)) break; d = { ...d, shapes: [...(d.shapes ?? []), m] }; }
  expect(n).toBeGreaterThanOrEqual(4); expect(n).toBeLessThan(12); expect(ProjectDocSchema.safeParse(d).success).toBe(true); expect(JSON.stringify(d).length).toBeLessThan(800_001);
});
test("a damaged model draws nothing and breaks nothing", () => { const m = makeModel(readModel("x.obj", bytes(CUBE)), 1, "x", 0, 0); expect(trianglesOf({ ...m, mesh: { points: "%%", faces: "AAAA" } })).toHaveLength(0); expect(trianglesOf({ ...m, mesh: { points: "", faces: m.mesh!.faces } })).toHaveLength(0); });
