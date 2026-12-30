import { expect, test } from "vitest";
import { choppy, ENOUGH } from "../../src/bench3d/pace";
const run = (ms: number, n = ENOUGH) => Array<number>(n).fill(ms);
test("a smooth view isn't choppy, on any screen", () => { for (const ms of [7, 8.3, 16.7]) expect(choppy(run(ms))).toBe(false); });
test("below about 30 pictures a second is choppy", () => { expect(choppy(run(45))).toBe(true); expect(choppy(run(200))).toBe(true); });
test("a few slow moments don't count, and neither does a glimpse", () => { expect(choppy([...run(16.7), ...run(300, 5)])).toBe(false); expect(choppy(run(90, ENOUGH - 1))).toBe(false); });
