import { expect, test } from "vitest";
import { emptyPlot, feed, MAX_SERIES, parseLine, ticks } from "../src/editor/plot";

test.each([
  ["512", [["Value 1", 512]]], ["-3.5", [["Value 1", -3.5]]], ["20.5, 61", [["Value 1", 20.5], ["Value 2", 61]]], ["1\t2 3", [["Value 1", 1], ["Value 2", 2], ["Value 3", 3]]],
  ["knob:512 light:80", [["knob", 512], ["light", 80]]], ["Light: 80", [["Light", 80]]], ["temp:21.5,hum:40", [["temp", 21.5], ["hum", 40]]],
  ["hello", null], ["pressed 3", null], ["", null], ["12:", null], [":5", null], ["nan", null],
])("reads %j", (line, want) => expect(parseLine(line)).toEqual(want));

test("joins lines that arrive in pieces, and skips messages", () => {
  let p = feed(emptyPlot, "Starting up\r\n1\r\n2");
  expect(p.samples.map((s) => s.at["Value 1"])).toEqual([1]);
  p = feed(p, "5\nready\n3\n");
  expect(p.samples).toEqual([{ n: 0, at: { "Value 1": 1 } }, { n: 1, at: { "Value 1": 25 } }, { n: 2, at: { "Value 1": 3 } }]);
});
test("keeps the newest 500 readings and the first few series", () => {
  const p = feed(emptyPlot, Array.from({ length: 700 }, (_, i) => `${i}\n`).join(""));
  expect(p.samples).toHaveLength(500); expect(p.samples[0].n).toBe(200);
  const many = feed(emptyPlot, "1 2 3 4 5 6 7 8\n");
  expect(many.names).toHaveLength(MAX_SERIES); expect(many.dropped).toBe(true);
});
test("axis marks are round and cover the data", () => {
  expect(ticks(0, 1023)).toEqual([0, 500, 1000, 1500]);
  expect(ticks(5, 5).length).toBeGreaterThan(1);
  for (const [a, b] of [[-3, 7], [0.001, 0.002], [100, 101]]) { const t = ticks(a, b); expect(t[0]).toBeLessThanOrEqual(a); expect(t.at(-1)).toBeGreaterThanOrEqual(b); }
});
