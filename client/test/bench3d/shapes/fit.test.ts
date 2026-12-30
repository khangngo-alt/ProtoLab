import type { Part, Shape } from "@protolab/shared";
import { describe, expect, test } from "vitest";
import { BOARD_TOP, footing } from "../../../src/bench3d/models";
import { landing } from "../../../src/bench3d/pick";
import { misfits } from "../../../src/bench3d/shapes/fit";
import { bare, dress, makeShape, MM } from "../../../src/bench3d/shapes/kinds";
import { makeModel } from "../../../src/bench3d/shapes/model";
import { readModel } from "../../../src/bench3d/shapes/read";
import { stlOf } from "../../../src/bench3d/shapes/stl";
import { editShape, removeItems } from "../../../src/workbench/edit";
import { doc, part } from "../../fixtures";

const with_ = (parts: Part[], shapes: Shape[]) => ({ ...doc(parts, []), shapes });
/** An Uno is 27 by 21 steps, so its middle is at 34.3 and 26.7 mm. */
const uno = part("uno", "arduino-uno", 0, 0), AT = [13.5 * MM, 10.5 * MM] as const;
const box = (more: Partial<Shape> = {}): Shape => ({ ...makeShape("box", ...AT), lid: "none", ...more }), plate = (more: Partial<Shape> = {}): Shape => ({ ...makeShape("plate", ...AT), ...more });

describe("standing on shapes", () => {
  test("on a plate, in a box, and beside them", () => {
    const f = (s: Shape[]) => footing(with_([uno, part("r", "resistor", 90, 0)], s)); expect(f([plate()]).get("uno")).toBeCloseTo(3 / MM); expect(f([box({ up: 4 })]).get("uno")).toBeCloseTo(6 / MM); expect(f([plate()]).get("r")).toBe(0); expect(f([plate({ holds: false })]).get("uno")).toBe(0);
    expect(f([plate(), box({ up: 3 })]).get("uno")).toBeCloseTo(5 / MM);
  });
  test("a breadboard on a plate lifts what's plugged into it", () => { const f = footing(with_([part("bb", "breadboard-half", 0, 0), part("led", "led", 30, 8)], [plate({ x: 16.5 * MM })])); expect(f.get("bb")).toBeCloseTo(3 / MM); expect(f.get("led")).toBeCloseTo(3 / MM + BOARD_TOP); });
});
describe("what doesn't fit", () => {
  test("an Uno fits in a large box", () => expect(misfits(with_([uno], [box()]))).toEqual([]));
  test("standing on a plate is fine, and hanging into one isn't", () => { expect(misfits(with_([uno], [plate()]))).toEqual([]); const [m] = misfits(with_([uno], [plate({ x: AT[0] + 60 })])); expect(m.text).toBe("The Arduino Uno R3 goes through the plate."); });
  test("a tight box catches the USB port, and cutting a hole lets it through", () => {
    // The board starts 0 mm from the origin and its USB port sticks out 6 mm to the left.
    const s = box({ w: 78, d: 62, x: AT[0] + 2, h: 30 }), d = with_([uno], [s]), all = misfits(d); expect(all.map((m) => m.text)).toEqual(["The Arduino Uno R3 goes through the left side of the project box."]); expect(all[0].marks.length).toBeGreaterThan(0);
    const { fixed } = all[0]; expect(fixed).not.toBeNull(); expect(misfits(with_([uno], [fixed!]))).toEqual([]);
    for (const spin of [90, 180, 270] as const) { const r = with_([{ ...uno, rotation: spin }], [s]); for (const m of misfits(r)) if (m.fixed) expect(misfits(with_(r.parts, [m.fixed])).some((x) => x.key === m.key)).toBe(false); }
  });
  test("a lid that's too low is caught, open or hidden, but not when there's none", () => {
    const tall = part("lcd", "hc-sr04", 13, 10), at = { h: 20 }; for (const lid of ["on", "hidden"] as const) expect(misfits(with_([tall], [box({ ...at, lid })])).map((m) => m.text)).toEqual(["The Ultrasonic sensor goes through the lid of the project box."].map(() => expect.stringContaining("the lid of the project box")));
    expect(misfits(with_([tall], [box({ ...at, lid: "none" })]))).toEqual([]);
  });
  test("an LED fits a round hole its own size in a faceplate, and gets one when it's cut", () => {
    const led = part("led", "led", 13, 10), face = plate({ up: 5, holds: false }), [m] = misfits(with_([led], [face])); expect(m.fixed!.holes).toHaveLength(1); expect(m.fixed!.holes[0].round).toBe(true); expect(misfits(with_([led], [m.fixed!]))).toEqual([]);
    const small = { ...face, holes: [{ ...m.fixed!.holes[0], w: 3, h: 3 }] }, [n] = misfits(with_([led], [small])); expect(n.fixed!.holes).toHaveLength(1); expect(misfits(with_([led], [n.fixed!]))).toEqual([]);
  });
  test("no hole is offered where it would cut an edge", () => { const [m] = misfits(with_([part("led", "led", 13, 10)], [plate({ up: 5, holds: false, x: 13.5 * MM + 50 })])); expect(m.fixed).toBeNull(); });
  test("an imported model is checked against its surface", () => {
    const m = makeModel(readModel("b.stl", stlOf(box({ w: 78, d: 62, h: 30 }))), 1, "Case", AT[0] + 2, AT[1]); m.holdAt = 2; const hit = misfits(with_([uno], [m])); expect(hit.map((x) => x.text)).toEqual(["The Arduino Uno R3 goes through Case."]); expect(hit[0].fixed).toBeNull();
    const big = makeModel(readModel("b.stl", stlOf(box())), 1, "Case", ...AT); big.holdAt = 2; expect(misfits(with_([uno], [big]))).toEqual([]);
  });
});
test("shapes stay out of what the workers get, and come back", () => { const d = with_([uno], [box()]); expect(bare(d)).not.toHaveProperty("shapes"); expect(dress(bare(d), d)).toEqual(d); const old = doc([uno], []); expect(bare(old)).toBe(old); expect(dress(old, old)).toBe(old); });
test("changing and removing shapes", () => { const s = box(), d = with_([uno], [s]); expect(editShape(d, s.id, { w: 50 }).shapes![0].w).toBe(50); expect(removeItems(d, [s.id]).shapes).toEqual([]); expect(removeItems(d, [s.id]).parts).toHaveLength(1); });
test("a part dropped from above lands where the pointer meets a plate, a box's floor, or a breadboard on a plate", () => {
  /** Looks at a point from the corner. */
  const ray = (x: number, y: number, z: number) => { const d = [0.17, 0.8, 0.72], l = Math.hypot(...d), dir = d.map((n) => -n / l) as [number, number, number]; return { dir, from: [x - dir[0] * 100, y - dir[1] * 100, z - dir[2] * 100] as [number, number, number] }; };
  const want = landing(with_([], []), "arduino-uno", ray(14, 0, 11)); for (const [s, y] of [[plate({ up: 20 }), 23], [box({ h: 20 }), 2]] as const) expect(landing(with_([], [s]), "arduino-uno", ray(14, y / MM, 11))).toEqual(want);
  const bb = part("bb", "breadboard-half", 0, 0), flat = landing(with_([bb], []), "led", ray(12, BOARD_TOP, 8)); expect(landing(with_([bb], [plate({ x: 16.5 * MM, up: 20 })]), "led", ray(12, 23 / MM + BOARD_TOP, 8))).toEqual(flat);
});
