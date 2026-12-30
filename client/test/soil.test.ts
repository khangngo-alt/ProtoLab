import { describe, expect, test } from "vitest";
import { coach } from "../src/circuit/coach";
import { readRig } from "../src/circuit/hardware";
import { solveDoc } from "../src/circuit/solveDoc";
import { boardSpec } from "../src/parts/registry";
import { newProjectDoc } from "../src/lib/starter";
import { Simulation } from "../src/runtime/simulation";
import { part, wiring } from "./fixtures";

const bench = (board: string, wires: string[], code?: string) => { const base = newProjectDoc(board); return { ...base, parts: [part("b", board, 0, 0), part("s", "soil", 60, 0)], wires: wiring(...wires), ...(code && { files: [{ ...base.files[0], content: code }] }) }; };
const PINS: Record<string, string> = { "arduino-uno": "A0", "arduino-nano": "A0", "raspberry-pi-pico": "GP26", "esp32-devkit": "GPIO34" };

describe.each(Object.entries(PINS))("the soil sensor on %s", (board, pin) => {
  const { rails } = boardSpec(board)!, wires = [`s.VCC b.${rails.signal}`, "s.GND b.GND1", `s.AOUT b.${pin}`], d = bench(board, wires, board === "raspberry-pi-pico" ? "x = 1" : "void setup(){} void loop(){}");
  test("gives less voltage as the soil gets wetter, and never more than 3 V", () => {
    const at = (wet: number) => solveDoc(d, { act: { s: { wet } } }).voltage("b", pin), all = [0, 25, 50, 75, 100].map(at);
    expect(all.every((v, i) => !i || v < all[i - 1] - 0.2)).toBe(true); expect(all[0]).toBeLessThan(3); expect(all[4]).toBeGreaterThan(0.8);
  });
  test("is found on its pin, and the Lab TA has nothing to say", () => { expect(readRig(d).dials).toMatchObject([{ id: "s", kind: "soil", rising: false }]); expect(coach(d)).toEqual([]); });
  test("is safe on 5V power too", () => { const five = bench(board, [`s.VCC b.${rails.five}`, ...wires.slice(1)], d.files[0].content); expect(coach(five).filter((a) => a.kind === "danger")).toEqual([]); });
  test("reads nothing without power", () => { const off = bench(board, wires.slice(2), d.files[0].content); expect(readRig(off).dials).toEqual([]); expect(coach(off).map((a) => a.rule)).toContain("part-unpowered"); });
  test("half wired, it is unfinished and not dangerous", () => { for (const gone of [0, 1]) expect(coach(bench(board, wires.filter((_, i) => i !== gone), d.files[0].content)).filter((a) => a.kind === "danger")).toEqual([]); });
  test("the TA stops it when it is backwards", () => { expect(coach(bench(board, [`s.GND b.${rails.signal}`, "s.VCC b.GND1", wires[2]], d.files[0].content)).map((a) => a.rule)).toContain("part-backwards"); });
  test("the TA says when the pin can't measure", () => { const other = board === "raspberry-pi-pico" ? "GP15" : board === "esp32-devkit" ? "GPIO22" : "D2"; expect(coach(bench(board, [...wires.slice(0, 2), `s.AOUT b.${other}`], d.files[0].content)).map((a) => a.rule)).toContain("no-analog"); });
});
test("a Raspberry Pi can't measure it by itself", () => { expect(coach(bench("raspberry-pi-4", ["s.VCC b.3V3", "s.GND b.GND1", "s.AOUT b.GPIO17"], "x = 1")).map((a) => a.rule)).toContain("no-analog"); });
test("a sketch sees the slider move", () => {
  const sim = new Simulation(bench("arduino-uno", ["s.VCC b.5V", "s.GND b.GND1", "s.AOUT b.A0"], "void setup(){ Serial.begin(9600); } void loop(){ Serial.println(analogRead(A0)); delay(50); }"));
  const at = (wet: number) => { sim.interact("s", { wet }); sim.takeSerial(); sim.advance(200); return Number(sim.takeSerial().trim().split("\n").at(-1)); };
  expect(at(0)).toBeGreaterThan(550); expect(at(100)).toBeLessThan(270);
});
