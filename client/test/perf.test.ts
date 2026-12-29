import { expect, test } from "vitest";
import { Simulation } from "../src/runtime/simulation";
import { doc, part, wire } from "./fixtures";

test("a busy sketch simulates faster than real time", () => {
  const s = new Simulation(doc([part("uno", "arduino-uno", 0, 0), part("b", "pushbutton", 40, 0)], [wire("1", "uno.D2", "b.1a"), wire("2", "b.2a", "uno.GND1")],
    "void setup(){ pinMode(2, INPUT_PULLUP); pinMode(13, OUTPUT); } int n; void loop(){ n++; digitalWrite(13, !digitalRead(2)); digitalWrite(12, n % 2); }"));
  const t = performance.now();
  s.advance(1000);
  expect(s.error).toBeNull();
  expect(performance.now() - t).toBeLessThan(700);
});
