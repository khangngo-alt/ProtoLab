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

test("the parking sensor beeps faster up close, and not at all from far away", () => {
  const s = start("Parking sensor"), beeps = (cm: number) => { s.interact("sonar1", { cm }); s.advance(700); let n = 0, was = false; for (let t = 0; t < 2000; t += 10) { s.advance(10); const now = "buzzer1" in s.snapshot().sounds; if (now && !was) n++; was = now; } return was && n === 1 ? Infinity : n; };
  const [far, mid, near, touching] = [300, 80, 20, 5].map(beeps);
  expect(far).toBe(0); expect(mid).toBeGreaterThan(2); expect(near).toBeGreaterThan(mid * 2); expect(touching).toBe(Infinity);
});
test("the servo follows the knob without upsetting the board", () => {
  const s = start("Knob-controlled servo"), at = (turn: number) => { s.interact("knob1", { turn }); s.advance(600); return s.snapshot().live.servo1.angle; };
  expect(at(0)).toBeCloseTo(0, 0); expect(at(0.5)).toBeGreaterThan(85); expect(at(1)).toBeGreaterThan(178); expect(s.snapshot().restarts).toBe(0);
});
test("the alarm goes off for a wave, then calms down", () => {
  const s = start("Motion alarm"); s.advance(5500);
  const lit = () => s.snapshot().leds.led1.brightness > 0.5;
  expect(lit()).toBe(false); s.interact("sensor1", { wave: true }); s.advance(400); expect(lit()).toBe(true); s.advance(4000); expect(lit()).toBe(false);
});
test("the fan runs only when it's hot", () => {
  const s = start("Temperature fan"), at = (temp: number) => { s.interact("climate1", { temp }); s.advance(4500); return s.snapshot().live.fan1.speed; };
  expect(at(22)).toBe(0); expect(at(30)).toBeGreaterThan(0.4); expect(at(20)).toBe(0); expect(s.snapshot().restarts).toBe(0);
});
