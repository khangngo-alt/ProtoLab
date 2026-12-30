import { describe, expect, test } from "vitest";
import { buildNetlist } from "../../src/circuit/netlist";
import { BOARD_TOP, extent, footing, modelOf, tipOf, wireLine, type V3 } from "../../src/bench3d/models";
import { troubles } from "../../src/bench3d/trouble";
import { TEMPLATES } from "../../src/lib/templates";
import { PARTS } from "../../src/parts/registry";
import { Simulation } from "../../src/runtime/simulation";
import { bareLedDoc, doc, part, wiring } from "../fixtures";

describe.each(PARTS.map((p) => [p.type, p] as const))("%s", (type, def) => {
  const p = part("p", type, 0, 0, def.defaults), m = modelOf(p), e = extent(m);
  test("has a body that you can see, made of real numbers", () => { expect(m.slabs.length + m.solids.length).toBeGreaterThan(0); for (const n of [...e.min, ...e.max]) expect(Number.isFinite(n)).toBe(true); expect(e.max[1] - e.min[1]).toBeGreaterThan(0.2); });
  test("takes the space on the bench that the drawing takes", () => {
    const b = def.box, room = 2.5; // the Uno's USB port sticks out 2.4 in the drawing too
    expect(e.min[0]).toBeGreaterThan(b.x - room); expect(e.max[0]).toBeLessThan(b.x + b.w + room); expect(e.min[1]).toBeGreaterThanOrEqual(-0.01);
    if (m.lie === "flat") { expect(e.min[2]).toBeGreaterThan(b.y - room); expect(e.max[2]).toBeLessThan(b.y + b.h + room); } else expect(e.max[1]).toBeLessThan(-b.y + room);
  });
});
test("parts in a breadboard stand on it, and the rest stand on the table", () => {
  const d = doc([part("bb", "breadboard-half", 0, 0), part("r", "resistor", 5, 6), part("far", "resistor", 50, 6), part("u", "arduino-uno", 0, 30)], []), f = footing(d);
  expect([f.get("bb"), f.get("r"), f.get("far"), f.get("u")]).toEqual([0, BOARD_TOP, 0, 0]);
});
test("a turned part keeps its pins where the circuit has them", () => {
  const p = { ...part("r", "resistor", 10, 5), rotation: 90 as const }, d = doc([p], []), net = buildNetlist(d), pin = net.pin("r", "2")!, t = tipOf(d, footing(d), pin); expect([t[0], t[2]]).toEqual([pin.x, pin.y]); expect([pin.x, pin.y]).toEqual([10, 9]);
});
describe("wires", () => {
  test.each(TEMPLATES)("$name: every wire ends exactly at its pins and never dips below them", ({ doc: make }) => {
    const d = make(), net = buildNetlist(d), f = footing(d);
    for (const w of d.wires) {
      const a = net.pin(w.from.part, w.from.pin)!, b = net.pin(w.to.part, w.to.pin)!, line = wireLine(tipOf(d, f, a), tipOf(d, f, b), w.bends), at = (p: V3) => [p[0], p[2]];
      expect(at(line[0])).toEqual([a.x, a.y]); expect(at(line.at(-1)!)).toEqual([b.x, b.y]); expect(line.length).toBeGreaterThanOrEqual(4 + w.bends.length);
      const low = Math.max(line[0][1], line.at(-1)![1]); for (const q of line.slice(1, -1)) expect(q[1]).toBeGreaterThan(Math.min(line[0][1], line.at(-1)![1])); expect(Math.max(...line.map((q) => q[1]))).toBeGreaterThan(low);
    }
  });
});
describe("what goes wrong shows on the part it happens to", () => {
  test("an LED without a resistor smokes once it burns", () => { const d = bareLedDoc(), s = new Simulation(d); s.advance(3000); const t = troubles(d, s.snapshot()); if (!s.snapshot().leds.led1.burned) throw new Error("it should have burned"); expect(t.smoke).toEqual(["led1"]); });
  test("a short circuit sparks", () => { const d = doc([part("bat", "battery-9v", 0, 0)], wiring("bat.+ bat.-")), s = new Simulation(d); s.advance(200); expect(troubles(d, s.snapshot()).sparks.length).toBeGreaterThan(0); });
  test("a working circuit does neither", () => { for (const t of TEMPLATES.slice(0, 8)) { const d = t.doc(), s = new Simulation(d); s.advance(500); expect(troubles(d, s.snapshot())).toEqual({ smoke: [], sparks: [] }); } });
  test("nothing before it runs", () => expect(troubles(bareLedDoc(), null)).toEqual({ smoke: [], sparks: [] }));
});
