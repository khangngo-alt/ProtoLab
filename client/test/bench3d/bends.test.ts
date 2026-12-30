import { describe, expect, test } from "vitest";
import { bendSpots, withBend } from "../../src/bench3d/bends";
import { wireLine, type V3 } from "../../src/bench3d/models";

const a: V3 = [0, 3, 0], b: V3 = [20, 4, 10];
describe("where a wire can be bent", () => {
  test("a wire without bends offers one place, near its middle", () => { const s = bendSpots(wireLine(a, b, []), 0); expect(s).toHaveLength(1); expect(s[0]).toMatchObject({ index: 0, fresh: true }); expect(Math.abs(s[0].at[0] - 10)).toBeLessThan(1); expect(Math.abs(s[0].at[2] - 5)).toBeLessThan(1); });
  test("each bend can be moved, and new ones go between them", () => {
    const bends = [{ x: 5, y: 9 }, { x: 14, y: -2 }], s = bendSpots(wireLine(a, b, bends), 2); expect(s.filter((h) => !h.fresh).map((h) => [h.index, h.at[0], h.at[2]])).toEqual([[0, 5, 9], [1, 14, -2]]); expect(s.filter((h) => h.fresh).map((h) => h.index)).toEqual([0, 1, 2]);
  });
  test("they all sit above the pins, where they can be reached", () => { for (const n of [[], [{ x: 5, y: 9 }]]) for (const h of bendSpots(wireLine(a, b, n), n.length)) expect(h.at[1]).toBeGreaterThan(4); });
});
test("a new bend goes in at its place, and moving one leaves the rest alone", () => {
  const was = [{ x: 1, y: 1 }, { x: 2, y: 2 }]; expect(withBend(was, 1, true, { x: 9, y: 9 })).toEqual([{ x: 1, y: 1 }, { x: 9, y: 9 }, { x: 2, y: 2 }]); expect(withBend(was, 1, false, { x: 9, y: 9 })).toEqual([{ x: 1, y: 1 }, { x: 9, y: 9 }]);
});
