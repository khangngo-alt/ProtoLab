import { expect, test } from "vitest";
import { coach } from "../src/circuit/coach";
import { TEMPLATES } from "../src/lib/templates";
import { DIGITS } from "../src/parts/lights";
import { Simulation } from "../src/runtime/simulation";

test.each(TEMPLATES.map((t) => [t.name, t] as const))("%s runs cleanly, and the coach has nothing to say", (_n, t) => {
  const d = t.doc(), s = new Simulation(d);
  s.advance(1500);
  expect(s.error).toBeNull();
  expect(s.snapshot().findings).toEqual([]);
  expect(coach(d)).toEqual([]);
});
const start = (name: string) => new Simulation(TEMPLATES.find((t) => t.name === name)!.doc());
test("the dimmer follows its knob", () => {
  const s = start("Dimmer knob"), at = (turn: number) => { s.interact("knob1", { turn }); s.advance(100); return s.snapshot().leds.led1.brightness; };
  expect(at(0)).toBeLessThan(0.05); expect(at(0.5)).toBeGreaterThan(0.4); expect(at(1)).toBeGreaterThan(0.8);
});
test("the night light comes on in the dark", () => {
  const s = start("Night light"), at = (light: number) => { s.interact("sensor1", { light }); s.advance(200); return s.snapshot().leds.led1.brightness > 0.5; };
  expect([at(0.5), at(0.05), at(1)]).toEqual([false, true, false]);
});
test("the counter shows each digit in turn", () => {
  const s = start("Digit counter");
  s.advance(500);
  for (const lit of [...DIGITS, DIGITS[0]]) { const { leds } = s.snapshot(); expect([..."abcdefg"].filter((x) => leds[`digit1.${x}`].brightness > 0.3).join("")).toBe(lit); s.advance(1000); }
});
