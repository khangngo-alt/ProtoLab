import type { Part, ProjectDoc, Shape } from "@protolab/shared";
import { ProjectDocSchema } from "@protolab/shared";
import { CatmullRomCurve3, Vector3 } from "three";
import { describe, expect, test } from "vitest";
import { turnedBy } from "../../../src/bench3d/live";
import { extent, footing, modelOf, tipOf, wireLine } from "../../../src/bench3d/models";
import { canRaise, changeShape, fixTo, layDown, mountOn, moveShape, raise, riders, stepOf, turnShape, under } from "../../../src/bench3d/shapes/chassis";
import { misfits } from "../../../src/bench3d/shapes/fit";
import { makeShape, MM } from "../../../src/bench3d/shapes/kinds";
import { freeShafts, holeSpots, settled, shaftOf } from "../../../src/bench3d/shapes/mount";
import { boundsOf, panelsOf, place, spotOf, turned, type V3 } from "../../../src/bench3d/shapes/panels";
import { onUpright, passes } from "../../../src/bench3d/pick";
import { buildNetlist } from "../../../src/circuit/netlist";
import { TEMPLATES } from "../../../src/lib/templates";
import { defOf } from "../../../src/parts/registry";
import { Simulation } from "../../../src/runtime/simulation";
import { removeItems, swapBoard } from "../../../src/workbench/edit";
import { doc, part, wire } from "../../fixtures";

const bench = (parts: Part[], shapes: Shape[], wires: ProjectDoc["wires"] = []): ProjectDoc => ({ ...doc(parts, wires), shapes });
const shape = (kind: Parameters<typeof makeShape>[0], id: string, more: Partial<Shape> = {}): Shape => ({ ...makeShape(kind, 0, 0), id, ...more });
const near = (v: V3) => v.map((n) => expect.closeTo(n, 4));
const MOTORS = ["servo", "stepper", "dc-motor"];

describe("mounting on a motor", () => {
  test.each(MOTORS.flatMap((type) => (["up", "sideways"] as const).flatMap((shaft) => ([0, 90, 180, 270] as const).flatMap((rotation) => (["arm", "wheel", "plate", "box", "block"] as const).map((kind) => [type, shaft, rotation, kind] as const)))))("%s pointing %s, turned %i, with a %s", (type, shaftTo, rotation, kind) => {
    const motor = { ...part("m", type, 20, 10, { shaft: shaftTo }), rotation }, d = mountOn(bench([motor], [shape(kind, "s")]), "s", "m"), shaft = shaftOf(motor, 0)!;
    for (let i = 0, now = d; i < 4; i++, now = turnShape(now, "s")) {
      const [s] = settled(now), p = panelsOf(s)[0], h = p.holes.find((x) => x.id === s.mount!.hole), q = h ? spotOf(h, p) : { x: 0, y: 0 };
      const hub = place(s, [0, 1, 2].map((k) => p.at[k] + p.u[k] * q.x + p.v[k] * q.y - (p.n[k] * p.thick) / 2) as V3); expect(hub).toEqual(near(shaft.at)); expect(turned(s, p.n)).toEqual(near(shaft.axis));
    }
    expect(mountOn(d, "s", "m")).toBe(d); const off = mountOn(d, "s", null).shapes![0]; expect(off.mount).toBeUndefined(); expect(off.x).toBeCloseTo(settled(d)[0].x);
  });
  test("a box goes on from outside, whichever wall the shaft goes through", () => {
    const motor = part("m", "dc-motor", 0, 0); for (const on of ["front", "back", "left", "right", "top"] as const) { const s = shape("box", "s", { lid: "on", holes: [{ id: "h", on, round: true, x: 0, y: on === "top" ? 0 : 20, w: 5, h: 5 }] }), b = boundsOf(settled(mountOn(bench([motor], [s]), "s", "m"))[0]); expect(b.min[2]).toBeCloseTo(shaftOf(motor, 0)!.at[2]); }
  });
  test("it follows its motor, and one on a shaft already makes room", () => {
    const d = mountOn(bench([part("m", "servo", 0, 0)], [shape("arm", "a"), shape("wheel", "b")]), "a", "m"), moved = { ...d, parts: [part("m", "servo", 10, 0)] }; expect(settled(moved)[0].x - settled(d)[0].x).toBeCloseTo(10 * MM); expect(settled(moved)[1].x).toBe(0);
    const next = mountOn(d, "b", "m"); expect(next.shapes!.map((s) => s.mount?.part)).toEqual([undefined, "m"]);
  });
  test("taking the motor away leaves the shape where it was", () => { const d = mountOn(bench([part("m", "servo", 5, 5)], [shape("arm", "a")]), "a", "m"), at = settled(d)[0], [s] = removeItems(d, ["m"]).shapes!; expect(s.mount).toBeUndefined(); expect([s.x, s.z, s.up, s.down, s.spin]).toEqual([at.x, at.z, at.up, at.down, at.spin]); });
  test("a motor that isn't there is harmless", () => { const d = bench([], [shape("arm", "a", { mount: { part: "gone" } })]); expect(settled(d)[0].x).toBe(0); expect(misfits(d)).toEqual([]); });
  test("a wheel that's too big for its motor goes through the table, until the motor stands on something", () => {
    const motor = part("m", "dc-motor", 0, 0), d = mountOn(bench([motor], [shape("wheel", "w")]), "w", "m"); expect(misfits(d).map((m) => m.text)).toEqual([expect.stringMatching(/^The wheel goes \d+ mm through the table\.$/)]);
    expect(misfits({ ...d, shapes: [...d.shapes!, shape("block", "b", { x: MM, z: -2.2 * MM, w: 24, d: 14, h: 30 })] })).toEqual([]);
  });
});
describe("a motor on its side", () => {
  test.each(["servo", "stepper"])("%s stands on the table, over its place on the bench, with its wires on its pins", (type) => {
    const flat = part("m", type, 0, 0), p = { ...flat, props: { shaft: "sideways" } }, e = extent(modelOf(p)), box = defOf(type).box; expect(modelOf(p).solids).toHaveLength(modelOf(flat).solids.length);
    expect(e.min[1]).toBeCloseTo(0); expect(e.min[2]).toBeGreaterThanOrEqual(box.y); expect(e.max[2]).toBeLessThanOrEqual(box.y + box.h);
    const d = doc([p], []); for (const pin of buildNetlist(d).pins) { const t = tipOf(d, footing(d), pin); expect([t[0], t[2]]).toEqual([pin.x, pin.y]); }
    // The body rests on its edge, and the shaft comes out of its front.
    const body = modelOf(p).solids.filter((s) => s.shape !== "rod" || s.r > 0.3).map((s) => extent({ lie: "flat", slabs: [], solids: [s] })), shaft = shaftOf(p, 0)!; expect(body.filter((b) => Math.abs(b.min[1]) < 1e-9).length).toBeGreaterThan(1); expect(shaft.axis).toEqual([0, 0, 1]); expect(shaft.at[1]).toBeGreaterThan(5); expect(shaft.at[1]).toBeLessThan(e.max[1] * MM);
  });
});
describe("a chassis", () => {
  const start = () => { const d = bench([part("uno", "arduino-uno", 0, 0), part("bb", "breadboard-half", 0, 25), part("r", "resistor", 5, 31), part("far", "arduino-nano", 200, 0)], [shape("plate", "p", { x: 40, z: 55, w: 160, d: 140 }), shape("block", "b", { x: 90, z: 20 })], [{ ...wire("w", "uno.D13", "bb.a3"), bends: [{ x: 3, y: 22 }] }, { ...wire("x", "uno.D12", "far.D3"), bends: [{ x: 99, y: 5 }] }]); return ["uno", "bb", "b"].reduce((n, id) => fixTo(n, id, "p"), d); };
  const where = (d: ProjectDoc) => [d.parts.map((p) => [p.x, p.y, p.rotation]), d.shapes!.map((s) => [s.x, s.z, s.up, s.spin].map((n) => Math.round(n * 1e6) / 1e6)), d.wires.map((w) => w.bends)];
  test("takes along what's fixed to it, what's plugged in, and the wires between", () => {
    const d = start(); expect([...riders(d, "p").parts].sort()).toEqual(["bb", "r", "uno"]); expect(d.shapes![1].up).toBe(3); const n = moveShape(d, "p", 40 + 25.4, 55 + 1); expect(n.parts.map((p) => [p.x, p.y])).toEqual([[10, 0], [10, 25], [15, 31], [200, 0]]); expect(n.shapes!.map((s) => s.x)).toEqual([65.4, 115.4].map((x) => expect.closeTo(x))); expect(n.wires.map((w) => w.bends[0])).toEqual([{ x: 13, y: 22 }, { x: 99, y: 5 }]);
    expect(moveShape(d, "p", 40.5, 55)).toBe(d); expect(stepOf(d, "p", false)).toBe(MM); expect(stepOf(d, "b", true)).toBe(10);
  });
  test("four turns end where they began, and the circuit stays joined", () => {
    let d = start(); const was = where(d), net = (x: ProjectDoc) => { const n = buildNetlist(x); return ["1", "2"].map((p) => n.pinsOnNet(n.netOf("r", p)).map((q) => `${q.ref.part}.${q.ref.pin}`).sort().join()); }, joined = net(d);
    for (let i = 0; i < 4; i++) { d = turnShape(d, "p"); expect(net(d)).toEqual(joined); expect(d.parts.every((p) => Number.isInteger(p.x) && Number.isInteger(p.y))).toBe(true); for (const id of ["uno", "bb"]) expect(footing(d).get(id)).toBeCloseTo(3 / MM); } expect(where(d)).toEqual(was);
  });
  test("raising or thickening it lifts everything on it", () => { const d = changeShape(changeShape(start(), "p", { up: 20 }), "p", { h: 5 }); expect(d.shapes![1].up).toBe(25); expect(footing(d).get("uno")).toBeCloseTo(25 / MM); });
  test("what can be fixed to what", () => {
    const d = start(); expect(under(d, "uno")?.id).toBe("p"); expect(under(d, "r")).toBeNull(); expect(under(d, "far")).toBeNull(); expect(under(d, "p")).toBeNull(); expect(fixTo(d, "p", "b")).toBe(d); expect(fixTo(d, "p", "p")).toBe(d);
    const free = fixTo(d, "uno", null); expect(riders(free, "p").parts.has("uno")).toBe(false); expect(removeItems(d, ["uno"]).shapes![0].carries).toEqual(["bb", "b"]); expect(removeItems(d, ["p"]).parts).toHaveLength(4);
    const swap = swapBoard(bench([part("uno", "arduino-uno", 0, 0)], [shape("plate", "p", { carries: ["uno"] })]), "raspberry-pi-pico"); expect(swap.doc.shapes![0].carries).toEqual([swap.id]);
  });
  test("a file that says two shapes carry each other doesn't loop", () => { const d = bench([], [shape("plate", "a", { carries: ["b"] }), shape("plate", "b", { carries: ["a"] })]); expect(moveShape(d, "a", 5, 0).shapes!.map((s) => s.x)).toEqual([5, 5]); });
  test("a motor on it takes its wheel along", () => { const d = fixTo(mountOn(bench([part("m", "dc-motor", 0, 0)], [shape("plate", "p", { x: 2.54, z: -10, up: 30 }), shape("wheel", "w")]), "w", "m"), "m", "p"), n = moveShape(d, "p", 2.54 + 25.4, -10); expect(settled(n)[1].x - settled(d)[1].x).toBeCloseTo(25.4); });
});
describe("lifting and attaching", () => {
  test.each([0, 90, 180, 270] as const)("a part turned %i is raised on a block that fits under it, and then the block grows", (rotation) => {
    for (const type of ["servo", "stepper", "dc-motor", "arduino-uno", "battery-aa"]) {
      const d = raise(bench([{ ...part("m", type, 7, 9), rotation }], []), "m", 20), [b] = d.shapes!; expect(footing(d).get("m")).toBeCloseTo(20 / MM); expect(b.carries).toEqual(["m"]); expect(misfits(d)).toEqual([]);
      const higher = raise(d, "m", 5); expect(higher.shapes).toHaveLength(1); expect(footing(higher).get("m")).toBeCloseTo(25 / MM); expect(footing(changeShape(higher, "m", { up: 3 })).get("m")).toBeCloseTo(25 / MM); expect(footing(changeShape(higher, b.id, { up: 3 })).get("m")).toBeCloseTo(28 / MM);
    }
  });
  test("a block on a chassis goes with the chassis", () => { const d = raise(fixTo(bench([part("m", "servo", 0, 0)], [shape("plate", "p", { x: 2, z: -15 })]), "m", "p"), "m", 20); expect([...riders(d, "p").parts]).toEqual(["m"]); expect(riders(d, "p").shapes.size).toBe(1); expect(footing(d).get("m")).toBeCloseTo(23 / MM); });
  test("the warning says how much is enough", () => { const d = mountOn(bench([part("m", "dc-motor", 0, 0)], [shape("wheel", "w")]), "w", "m"), [m] = misfits(d); expect(misfits(raise(d, "m", m.raise!))).toEqual([]); });
  test("what's plugged in stays in its breadboard", () => { const d = bench([part("bb", "breadboard-half", 0, 25), part("r", "resistor", 5, 31)], []); expect(canRaise(d, "r")).toBe(false); expect(raise(d, "r", 20)).toBe(d); expect(canRaise(d, "bb")).toBe(true); });
  test("only free motors can be aimed at, and any hole can go on the shaft", () => {
    const d = bench([part("m", "servo", 0, 0), part("n", "stepper", 40, 0), part("u", "arduino-uno", 0, 50)], [shape("arm", "a", { x: 50 })]); expect(freeShafts(d).map((f) => f.id)).toEqual(["m", "n"]); expect(holeSpots(d.shapes![0]).map((h) => Math.round(h.at[0] * MM))).toEqual([27, 73]);
    const on = mountOn(d, "a", "m", "b"); expect(on.shapes![0].mount).toEqual({ part: "m", hole: "b" }); expect(freeShafts(on).map((f) => f.id)).toEqual(["n"]); const off = layDown(on, "a", 10, 20).shapes![0]; expect(off).toMatchObject({ x: 10, z: 20, up: 0, down: "bottom" }); expect(off.mount).toBeUndefined();
  });
  test("the pointer's height above a spot", () => { const d = Math.SQRT1_2; expect(onUpright({ from: [0, 10, 10], dir: [0, -d, -d] }, 0, 0)).toBeCloseTo(0); expect(onUpright({ from: [3, 10, 10], dir: [0, -d, -d] }, 0, 5)).toBeCloseTo(5); expect(onUpright({ from: [0, 10, 0], dir: [0, -1, 0] }, 0, 0)).toBeNull(); expect(passes({ from: [0, 10, 0], dir: [0, -1, 0] }, [3, 0, 4])).toBeCloseTo(5); });
});
describe("templates", () => {
  const make = (name: string) => TEMPLATES.find((t) => t.name === name)!.doc();
  test.each(TEMPLATES.filter((t) => t.doc().shapes).map((t) => [t.name, t.doc()] as const))("%s can be saved, and everything fits", (_n, d) => { expect(ProjectDocSchema.safeParse(d).success).toBe(true); expect(misfits(d)).toEqual([]); });
  test.each([["Servo gate", [0, -45, -90]], ["Motor with a wheel", [0, 45]]] as const)("%s: no wire is in the way of what turns", (name, angles) => {
    const d = make(name), net = buildNetlist(d), foot = footing(d), s = settled(d).find((x) => x.mount)!, shaft = shaftOf(d.parts.find((p) => p.id === s.mount!.part)!, foot.get(s.mount!.part)!)!, b = boundsOf(s), axis = new Vector3(...shaft.axis), hub = new Vector3(...shaft.at), hits = new Set<string>();
    for (const w of d.wires) {
      const from = net.pin(w.from.part, w.from.pin)!, to = net.pin(w.to.part, w.to.pin)!, line = new CatmullRomCurve3(wireLine(tipOf(d, foot, from), tipOf(d, foot, to), w.bends).map((q) => new Vector3(...q)), false, "centripetal").getSpacedPoints(200);
      for (const a of angles) for (const q of line) { const r = q.clone().multiplyScalar(MM).sub(hub).applyAxisAngle(axis, (-a * Math.PI) / 180).add(hub).toArray(); const near = s.kind !== "wheel" || Math.hypot(...r.map((n, i) => (axis.toArray()[i] ? 0 : n - shaft.at[i]))) < s.w / 2 + 0.8; if (near && r.every((n, i) => n > b.min[i] - 0.8 && n < b.max[i] + 0.8)) hits.add(`${w.from.part}.${w.from.pin} > ${w.to.part}.${w.to.pin}`); }
    }
    expect([...hits]).toEqual([]);
  });
  test("the gate lifts when the button is pressed, and comes down again", () => {
    const d = make("Servo gate"), s = new Simulation(d), servo = d.parts.find((p) => p.type === "servo")!, turn = () => (turnedBy(servo, s.snapshot()) * 180) / Math.PI; s.advance(1000); expect(turn()).toBeCloseTo(0); s.interact("button1", { pressed: true }); s.advance(200); s.interact("button1", { pressed: false }); s.advance(1500); expect(turn()).toBeCloseTo(-90); s.advance(3000); expect(turn()).toBeCloseTo(0);
    const b = boundsOf(settled(d).find((x) => x.mount)!), hub = shaftOf(servo, footing(d).get(servo.id)!)!.at; expect(b.max[0] - b.min[0]).toBeCloseTo(90); expect(b.min[0]).toBeLessThan(hub[0] - 75); expect(b.min[1]).toBeGreaterThan(0);
  });
  test("the wheel follows the knob", () => { const speed = (turn: number) => { const s = new Simulation(make("Motor with a wheel")); s.interact("knob1", { turn }); s.advance(2500); return Math.abs(Number(s.snapshot().live.motor1?.speed)); }; expect(speed(0)).toBeLessThan(0.02); expect(speed(1)).toBeGreaterThan(speed(0.5)); expect(speed(0.6)).toBeGreaterThan(0.1); });
});
