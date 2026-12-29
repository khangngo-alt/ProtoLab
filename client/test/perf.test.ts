import { expect, test } from "vitest";
import { TEMPLATES } from "../src/lib/templates";
import { Simulation } from "../src/runtime/simulation";
import { doc, part, wire } from "./fixtures";

/** The page always records, so that is what has to be fast. */
const recorded = (s: Simulation) => { s.record(); return s; };
/** Milliseconds to simulate one second. The best of three, so another program using the computer can't fail the test. */
function secondsWorth(make: () => Simulation): number {
  const runs = [0, 1, 2].map(() => {
    const s = make(), t = performance.now();
    s.advance(1000);
    expect(s.error).toBeNull();
    return performance.now() - t;
  });
  return Math.min(...runs);
}

test("a busy sketch simulates faster than real time", () => {
  expect(secondsWorth(() => recorded(new Simulation(doc([part("uno", "arduino-uno", 0, 0), part("b", "pushbutton", 40, 0)], [wire("1", "uno.D2", "b.1a"), wire("2", "b.2a", "uno.GND1")],
    "void setup(){ pinMode(2, INPUT_PULLUP); pinMode(13, OUTPUT); } int n; void loop(){ n++; digitalWrite(13, !digitalRead(2)); digitalWrite(12, n % 2); }"))))).toBeLessThan(700);
}, 15_000);

test("PWM smoothed by a capacitor keeps up with real time", () => {
  expect(secondsWorth(() => recorded(new Simulation(doc([part("uno", "arduino-uno", 0, 0), part("r", "resistor", 40, 0, { ohms: 1000 }), part("c", "capacitor", 50, 0, { uf: 1, volts: 16 }), part("r2", "resistor", 60, 0, { ohms: 220 }), part("led", "led", 70, 0)],
    [wire("1", "uno.D6", "r.1"), wire("2", "r.2", "c.P"), wire("3", "c.N", "uno.GND1"), wire("4", "uno.D9", "r2.1"), wire("5", "r2.2", "led.A"), wire("6", "led.K", "uno.GND1"), wire("7", "c.P", "uno.A0")],
    "void setup(){ analogWrite(6, 100); analogWrite(9, 60); } void loop(){ analogRead(A0); delay(1); }"))))).toBeLessThan(700);
}, 15_000);

test("a screen redrawn as fast as it goes keeps up, with every byte recorded", () => {
  const d = TEMPLATES.find((t) => t.name === "Tilt level")!.doc();
  expect(secondsWorth(() => recorded(new Simulation({ ...d, files: [{ ...d.files[0], content: d.files[0].content.replace("delay(50);", "") }] })))).toBeLessThan(700);
}, 15_000);
