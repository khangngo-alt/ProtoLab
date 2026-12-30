import type { Hole, Shape, Side } from "@protolab/shared";
import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js";
import { describe, expect, test } from "vitest";
import { makeShape, OWN } from "../../../src/bench3d/shapes/kinds";
import { meshOf, type Triangles } from "../../../src/bench3d/shapes/mesh";
import { boundsOf, holdsAt, problemOf, sizeOf, standing } from "../../../src/bench3d/shapes/panels";
import { stlOf } from "../../../src/bench3d/shapes/stl";

const hole = (on: Side, x: number, y: number, w: number, h = 0): Hole => ({ id: `${on}${x}${y}`, on, round: !h, x, y, w, h: h || w });
const shape = (kind: (typeof OWN)[number], more: Partial<Shape> = {}): Shape => ({ ...makeShape(kind, 0, 0), ...more });
/** Every edge has to be used once in each direction, or a printer sees a gap. */
function open(t: Triangles): number {
  const edges = new Map<string, number>(), at = (i: number) => t.slice(i, i + 3).map((n) => Math.round(n * 1e4) || 0).join();
  for (let i = 0; i < t.length; i += 9) { const p = [at(i), at(i + 3), at(i + 6)]; for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) { const k = `${p[a]}|${p[b]}`; edges.set(k, (edges.get(k) ?? 0) + 1); } }
  let bad = 0; for (const [k, n] of edges) if (n !== 1 || edges.get(k.split("|").reverse().join("|")) !== 1) bad++; return bad;
}
const volume = (t: Triangles) => { let v = 0; for (let i = 0; i < t.length; i += 9) { const [a, b, c, d, e, f, g, h, k] = t.slice(i, i + 9); v += (a * (e * k - f * h) - b * (d * k - f * g) + c * (d * h - e * g)) / 6; } return v; };
const grid = Array.from({ length: 12 }, (_, i) => hole("top", -30 + (i % 4) * 20, -20 + Math.floor(i / 4) * 20, i % 2 ? 4 : 3, i % 3 ? 0 : 6));

const CASES: [string, Shape, number][] = [
  ["plate", shape("plate"), 100 * 70 * 3], ["plate with a square hole", shape("plate", { holes: [hole("top", 5, 5, 10, 20)] }), (7000 - 200) * 3],
  ["cylinder", shape("cylinder"), Math.PI * 100 * 30], ["wheel", shape("wheel"), Math.PI * (900 - 6.25) * 8], ["arm", shape("arm", { holes: [] }), (46 * 14 + Math.PI * 49) * 4],
  ["block bored from the front", shape("block", { holes: [hole("front", 0, 0, 10)] }), 30 * 30 * 20 - Math.PI * 25 * 30], ["block bored from the side", shape("block", { holes: [hole("right", 5, 2, 6, 4)] }), 18000 - 24 * 30],
];
describe("shapes are closed and have the right volume", () => {
  test.each(CASES)("%s", (_n, s, want) => { expect(problemOf(s)).toBeNull(); const { body } = meshOf(s); expect(open(body)).toBe(0); expect(Math.abs(volume(body) / want - 1)).toBeLessThan(0.012); });
  test("holes in rows, which line up with each other", () => { const s = shape("plate", { holes: grid }); expect(problemOf(s)).toBeNull(); expect(open(meshOf(s).body)).toBe(0); });
  test.each(["on", "none"] as const)("a box with its lid %s, and holes in every wall", (lid) => {
    const holes = (["front", "back", "left", "right"] as const).flatMap((w) => [hole(w, -10, 15, 5), hole(w, 10, 15, 8, 6)]).concat(hole("bottom", 0, 0, 10, 10), hole("bottom", 30, 0, 3), ...(lid === "on" ? [hole("top", 53, 0, 3)] : []));
    const empty = shape("box", { lid }), full = { ...empty, holes }; expect(problemOf(full)).toBeNull();
    const outer = 110 * 80 * (lid === "on" ? 38 : 40), hollow = 106 * 76 * (lid === "on" ? 36 : 38), a = meshOf(empty); expect(open(a.body)).toBe(0); expect(volume(a.body)).toBeCloseTo(outer - hollow, 3); expect(!!a.lid).toBe(lid === "on");
    const b = meshOf(full); expect(open(b.body)).toBe(0); const cut = 4 * (48 + Math.PI * 6.25) * 2 + (100 + Math.PI * 2.25) * 2; expect(Math.abs(volume(a.body) - volume(b.body) - cut)).toBeLessThan(5); if (b.lid) expect(open(b.lid)).toBe(0);
  });
  test("random holes that are allowed never leave a gap", () => {
    let seed = 7; const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let n = 0; n < 40; n++) { let s = shape(n % 2 ? "plate" : "box", { lid: n % 4 ? "on" : "none" }); for (let i = 0; i < 25; i++) { const on = n % 2 ? "top" : (["front", "left", "bottom", "back"] as const)[i % 4], next = { ...s, holes: [...s.holes, hole(on, Math.round(r() * 80 - 40), Math.round(r() * 60 - (n % 2 ? 30 : 0)), 1 + Math.round(r() * 8), r() > 0.5 ? 1 + Math.round(r() * 8) : 0)] }; if (!problemOf(next)) s = next; } expect(open(meshOf(s).body)).toBe(0); }
  });
});
describe("what can't be made says why", () => {
  test.each<[Shape, RegExp]>([
    [shape("plate", { holes: [hole("top", 49, 0, 5)] }), /Hole 1.*edge/], [shape("plate", { holes: [hole("top", 0, 0, 5), hole("top", 4, 0, 5)] }), /Hole 2 would run into hole 1/], [shape("wheel", { holes: [hole("top", 20, 20, 5, 5)] }), /edge/],
    [shape("box", { w: 10, wall: 4 }), /walls are too thick/], [shape("box", { lid: "none", holes: [hole("top", 0, 0, 3)] }), /lid/], [shape("plate", { h: 0.5 }), /Thickness/], [shape("block", { holes: [hole("top", 0, 0, 3), hole("front", 0, 0, 3)] }), /same side/], [shape("box", { holes: [hole("front", 0, 2, 3)] }), /edge/],
  ])("%#", (s, why) => { expect(problemOf(s)).toMatch(why); expect(open(meshOf(s).body)).toBe(0); });
  test("what every kind starts as can be made", () => { for (const k of OWN) expect(problemOf(shape(k))).toBeNull(); });
});
test("the STL reads back in millimetres, flat on the bed, with the lid beside the box", () => {
  const g = new STLLoader().parse(stlOf(shape("box", { lid: "on", up: 20, down: "front" }))); g.computeBoundingBox(); const { min, max } = g.boundingBox!;
  expect([max.x - min.x, max.y - min.y, max.z, min.z]).toEqual([225, 80, 38, 0].map((n) => expect.closeTo(n, 3)));
  const p = new STLLoader().parse(stlOf(shape("plate"))); p.computeBoundingBox(); expect(p.boundingBox!.getSize(p.boundingBox!.min.clone()).toArray()).toEqual([100, 70, 3].map((n) => expect.closeTo(n, 3)));
});
test("turning a shape changes the space it takes, and never sinks it", () => {
  const s = shape("block", { w: 10, d: 20, h: 40, up: 5 }); expect(sizeOf(s)).toEqual([10, 40, 20]); expect(standing({ ...s, down: "front" })).toEqual([10, 20, 40]); expect(standing({ ...s, down: "left" })).toEqual([40, 10, 20]); expect(standing({ ...s, down: "left", spin: 90 })).toEqual([20, 10, 40]);
  for (const down of ["bottom", "top", "front", "back", "left", "right"] as const) expect(boundsOf({ ...s, down }).min[1]).toBe(5);
});
test("what holds a part up", () => {
  expect(holdsAt(shape("plate", { up: 10 }), 0, 0)).toBe(13); expect(holdsAt(shape("plate"), 60, 0)).toBeNull(); expect(holdsAt(shape("plate", { holds: false }), 0, 0)).toBeNull(); expect(holdsAt(shape("box"), 0, 0)).toBe(2);
  expect(holdsAt(shape("cylinder"), 0, 0)).toBe(30); expect(holdsAt(shape("cylinder"), 9, 9)).toBeNull(); expect(holdsAt(shape("cylinder", { down: "front" }), 0, 0)).toBeNull();
});
