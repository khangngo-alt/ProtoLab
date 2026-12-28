import { describe, expect, test } from "vitest";
import { insertResistor } from "../src/circuit/fixes";
import { checkCircuit } from "../src/circuit/rules";
import { formatOhms, parseOhms } from "../src/parts/resistor";
import { bareLedDoc, doc, part, wire } from "./fixtures";

describe("insert-resistor fix", () => {
  test("clears the warning on a directly wired LED without touching the original", () => {
    const before = bareLedDoc();
    const copy = structuredClone(before);
    const after = insertResistor(before, "led1", 220)!;
    expect(checkCircuit(after)).toEqual([]);
    expect(before).toEqual(copy);
    expect(after.wires).toHaveLength(3);
  });
  test("works when the LED sits in a breadboard", () => {
    const d = doc([part("uno", "arduino-uno", 0, 0), part("bb", "breadboard-half", 0, 25), part("led1", "led", 11, 34, { color: "red" })],
      [wire("w1", "uno.D13", "bb.a10"), wire("w2", "bb.a11", "uno.GND1")]);
    expect(checkCircuit(d).map((f) => f.rule)).toEqual(["led-no-resistor"]);
    expect(checkCircuit(insertResistor(d, "led1", 220)!)).toEqual([]);
  });
  test("returns null when there is no wire to splice into", () => {
    const d = bareLedDoc();
    d.wires = [];
    expect(insertResistor(d, "led1", 220)).toBeNull();
  });
});

describe("resistance text", () => {
  test.each([["220", 220], ["4.7k", 4700], ["4k7", 4700], ["1M", 1e6], ["10 kΩ", 10000], ["abc", null], ["", null], ["0", null], ["-5", null]])("%s", (t, v) => expect(parseOhms(t)).toBe(v));
  test("formats back", () => expect([220, 4700, 1e6].map(formatOhms)).toEqual(["220 Ω", "4.7 kΩ", "1 MΩ"]));
});
