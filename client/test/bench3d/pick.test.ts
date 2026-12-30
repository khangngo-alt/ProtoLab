import { describe, expect, test } from "vitest";
import { buildNetlist, placePin } from "../../src/circuit/netlist";
import { BOARD_TOP, footing, tipOf, type V3 } from "../../src/bench3d/models";
import { landing, onPlane, pinOnRay, tipsOf, turnFrom, type Ray } from "../../src/bench3d/pick";
import { addPart } from "../../src/workbench/edit";
import { defOf, PARTS } from "../../src/parts/registry";
import { doc, part } from "../fixtures";

/** A ray from an eye up and in front, through a point. */
const EYE: V3 = [12, 80, 90];
const through = (p: V3, from: V3 = EYE): Ray => { const d = p.map((n, i) => n - from[i]) as V3, l = Math.hypot(...d); return { from, dir: d.map((n) => n / l) as V3 }; };
const far = (r: Ray, p: V3) => Math.hypot(...p.map((n, i) => n - r.from[i]));
const setup = (parts: ReturnType<typeof part>[]) => { const d = doc(parts, []), net = buildNetlist(d), foot = footing(d); return { d, net, foot, tips: tipsOf(d, net, foot), tip: (id: string, pin: string) => tipOf(d, foot, net.pin(id, pin)!) }; };

describe("which pin the pointer is on", () => {
  const { tips, tip } = setup([part("bb", "breadboard-half", 0, 0), part("uno", "arduino-uno", 0, 30), part("r", "resistor", 5, 6)]);
  test.each([["bb", "a1"], ["bb", "j30"], ["bb", "tp5"], ["uno", "D13"], ["uno", "A5"]])("%s %s", (id, pin) => { const r = through(tip(id, pin)); expect(pinOnRay(tips, r, { far: far(r, tip(id, pin)), part: id })?.ref).toEqual({ part: id, pin }); });
  test("near a hole counts, and between two rows does not", () => { const a = tip("bb", "c10"), near = through([a[0] + 0.3, a[1], a[2]]), gap = through([a[0], BOARD_TOP, 10.5]); expect(pinOnRay(tips, near, { far: 1e3, part: "bb" })?.ref.pin).toBe("c10"); expect(pinOnRay(tips, gap, { far: 1e3, part: "bb" })).toBeNull(); });
  test("a part's leg wins over the hole it's in", () => { const t = tip("r", "1"), r = through(t); expect(pinOnRay(tips, r, { far: far(r, t), part: "bb" })?.ref).toEqual({ part: "r", pin: "1" }); });
  test("a pin behind something can't be picked, unless it's the part's own and that is allowed", () => {
    const t = tip("bb", "a1"), r = through(t), d = far(r, t); expect(pinOnRay(tips, r, { far: d - 6, part: "uno" })).toBeNull(); expect(pinOnRay(tips, r, { far: d - 6, part: "bb" })).toBeNull(); expect(pinOnRay(tips, r, { far: d - 6, part: "bb", own: true })?.ref.pin).toBe("a1");
  });
  test("nothing in the way still finds a pin", () => expect(pinOnRay(tips, through(tip("uno", "D7")), null)?.ref.pin).toBe("D7"));
});
describe("where things land", () => {
  test("a point on the table, and none above the horizon", () => { const p = onPlane(through([7, 0, 9]), 0)!; expect(p[0]).toBeCloseTo(7); expect(p[2]).toBeCloseTo(9); expect(onPlane({ from: EYE, dir: [0, 0.2, -1] }, 0)).toBeNull(); expect(onPlane({ from: EYE, dir: [0, -0.0001, -1] }, 0)).toBeNull(); });
  test.each(PARTS.map((p) => p.type))("%s lands on the table around the pointer", (type) => {
    const at = landing(doc([], []), type, through([40, 0, 50]))!, b = defOf(type).box; expect(Number.isInteger(at.x) && Number.isInteger(at.y)).toBe(true); expect(at.x + b.x).toBeLessThan(41); expect(at.x + b.x + b.w).toBeGreaterThan(39); expect(Math.abs(at.y - 50)).toBeLessThan(b.h / 2 + 8);
  });
  test("over a breadboard it lands in the holes under the pointer", () => {
    const d = doc([part("bb", "breadboard-half", 0, 0)], []), hole = buildNetlist(d).pin("bb", "c10")!, at = landing(d, "led", through([hole.x + 0.5, BOARD_TOP, hole.y]))!, r = addPart(d, "led", at.x, at.y), led = r.doc.parts.at(-1)!;
    expect(defOf("led").pins.map((p) => [placePin(led, p).x, placePin(led, p).y])).toEqual([[hole.x, hole.y], [hole.x + 1, hole.y]]);
    expect(buildNetlist(r.doc).netOf(r.id, "A")).toBe(buildNetlist(r.doc).netOf("bb", "a10"));
  });
  test("nowhere, when the pointer is above the horizon", () => expect(landing(doc([], []), "led", { from: EYE, dir: [0, 0.3, -1] })).toBeNull());
});
test("dragging right or up turns a knob up, and it stops at both ends", () => { expect(turnFrom(0.5, 50, 0)).toBeGreaterThan(0.5); expect(turnFrom(0.5, 0, -50)).toBeGreaterThan(0.5); expect(turnFrom(0.5, -50, 0)).toBeLessThan(0.5); expect(turnFrom(0.9, 900, 0)).toBe(1); expect(turnFrom(0.1, -900, 0)).toBe(0); });
