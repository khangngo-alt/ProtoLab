import type { Part } from "@protolab/shared";
import { describe, expect, test } from "vitest";
import { coach } from "../src/circuit/coach";
import { checkCircuit } from "../src/circuit/rules";
import { Simulation } from "../src/runtime/simulation";
import { doc, part, wiring } from "./fixtures";

const drv = part("d", "uln2003", 60, 0), motor = part("s", "stepper", 90, 0);
const MOTOR = ["d.OUT1 s.1", "d.OUT2 s.2", "d.OUT3 s.3", "d.OUT4 s.4", "d.COM s.5"], ON_UNO = ["u.D8 d.IN1", "u.D9 d.IN2", "u.D10 d.IN3", "u.D11 d.IN4"], POWER = ["u.5V d.+", "u.GND1 d.-"];
const bench = (code: string, wires = [...MOTOR, ...ON_UNO, ...POWER], board = "arduino-uno", more: Part[] = []) =>
  ({ ...doc([part("u", board, 0, 0), drv, motor, ...more], wiring(...wires)), files: [{ name: "x", language: /^#include|void setup/.test(code) ? "cpp" as const : "python" as const, content: code }] });
const run = (d: ReturnType<typeof bench>, ms: number) => { const s = new Simulation(d); s.advance(ms); expect(s.error).toBeNull(); return s; };
const angle = (s: Simulation) => s.snapshot().live.s.angle, live = (s: Simulation) => s.snapshot().findings.map((f) => f.rule);
const lib = (setup: string, pins = "8, 10, 9, 11", loop = "") => `#include <Stepper.h>\nStepper motor(2048, ${pins});\nvoid setup() { Serial.begin(9600); ${setup} }\nvoid loop() { ${loop} }`;

describe("a stepper motor on its driver", () => {
  test("2048 steps are one whole turn, and step() waits for them", () => {
    const s = run(bench(lib('motor.setSpeed(12); motor.step(2048); Serial.println(millis());')), 6000);
    expect(angle(s)).toBeCloseTo(360, -1); expect(Math.abs(angle(s) - 360)).toBeLessThan(0.5);
    expect(Number(s.takeSerial())).toBeGreaterThan(4900); expect(live(s)).toEqual([]);
  });
  test("a minus sign turns it back", () => expect(angle(run(bench(lib("motor.setSpeed(12); motor.step(-512);")), 2500))).toBeCloseTo(-90, 0));
  test("there and back ends where it began", () => expect(angle(run(bench(lib("motor.setSpeed(12); motor.step(300); motor.step(-300);")), 3000))).toBeCloseTo(0, 0));
  test("the pins in plain order only make it hum, and the TA fixes the code", () => {
    const d = bench(lib("motor.setSpeed(12);", "8, 9, 10, 11", "motor.step(100);")), s = run(d, 2000);
    expect(Math.abs(angle(s))).toBeLessThan(1); expect(live(s)).toContain("stepper-order");
    const [a] = coach(d); expect(a.rule).toBe("stepper-order"); expect(a.moves[0].label).toBe("Change the order in the code");
    expect(coach(a.moves[0].doc)).toEqual([]); expect(angle(run(a.moves[0].doc as typeof d, 2000))).toBeGreaterThan(45);
  });
  test("faster than about 17 turns a minute it can't follow", () => {
    const s = run(bench(lib("motor.setSpeed(60);", undefined, "motor.step(100);")), 2000);
    expect(Math.abs(angle(s))).toBeLessThan(20); expect(live(s)).toContain("stepper-fast");
  });
  test("without setSpeed() it is far too fast", () => expect(live(run(bench(lib("motor.step(500);")), 500))).toContain("stepper-fast"));
  test("setSpeed(15) is fine", () => { const s = run(bench(lib("motor.setSpeed(15); motor.step(1024);")), 3000); expect(angle(s)).toBeCloseTo(180, 0); expect(live(s)).toEqual([]); });
  test("the driver shows which coils are on", () => { const s = run(bench("void setup(){ pinMode(8, OUTPUT); pinMode(9, OUTPUT); digitalWrite(8, HIGH); } void loop(){}"), 50); expect(s.snapshot().live.d).toMatchObject({ 1: 1, 2: 0, 3: 0, 4: 0 }); });
  test("without power nothing turns", () => { const s = run(bench(lib("motor.setSpeed(12); motor.step(512);"), [...MOTOR, ...ON_UNO, "u.GND1 d.-"]), 2000); expect(angle(s)).toBe(0); });
  test("on an ESP32", () => expect(angle(run(bench(lib("motor.setSpeed(12); motor.step(512);", "19, 5, 18, 17"), [...MOTOR, "u.GPIO19 d.IN1", "u.GPIO18 d.IN2", "u.GPIO5 d.IN3", "u.GPIO17 d.IN4", "u.VIN d.+", "u.GND1 d.-"], "esp32-devkit"), 2500))).toBeCloseTo(90, 0));
});

const HALF = "[(1,0,0,0),(1,1,0,0),(0,1,0,0),(0,1,1,0),(0,0,1,0),(0,0,1,1),(0,0,0,1),(1,0,0,1)]";
test("half steps from Python on a Pico: 4096 to a turn", () => {
  const code = `from machine import Pin\nimport time\npins = [Pin(n, Pin.OUT) for n in (2, 3, 4, 5)]\nSTEPS = ${HALF}\nfor i in range(1024):\n    for pin, on in zip(pins, STEPS[i % 8]):\n        pin.value(on)\n    time.sleep_ms(2)\n`;
  const s = run(bench(code, [...MOTOR, "u.GP2 d.IN1", "u.GP3 d.IN2", "u.GP4 d.IN3", "u.GP5 d.IN4", "u.VBUS d.+", "u.GND1 d.-"], "raspberry-pi-pico"), 3000);
  expect(angle(s)).toBeCloseTo(90, 0); expect(live(s)).toEqual([]);
});
test("half steps with gpiozero on a Raspberry Pi", () => {
  const code = `from gpiozero import OutputDevice\nfrom time import sleep\npins = [OutputDevice(n) for n in (17, 18, 27, 22)]\nSTEPS = ${HALF}\nfor i in range(1024):\n    for pin, on in zip(pins, STEPS[i % 8]):\n        pin.value = on\n    sleep(0.002)\n`;
  const s = run(bench(code, [...MOTOR, "u.GPIO17 d.IN1", "u.GPIO18 d.IN2", "u.GPIO27 d.IN3", "u.GPIO22 d.IN4", "u.5V d.+", "u.GND1 d.-"], "raspberry-pi-4"), 3500);
  expect(angle(s)).toBeCloseTo(90, 0); expect(live(s)).toEqual(["program-ended"]);
});

describe("mistakes with a stepper", () => {
  const rules = (wires: string[], more: Part[] = []) => checkCircuit(bench("void setup(){} void loop(){}", wires, "arduino-uno", more)).map((f) => f.rule), aa = part("aa", "battery-aa", 120, 0, { cells: "4" });
  test("good wiring has none", () => { expect(rules([...MOTOR, ...ON_UNO, ...POWER])).toEqual([]); expect(rules([...MOTOR, ...ON_UNO, "aa.+ d.+", "aa.- d.-", "u.GND1 d.-"], [aa])).toEqual([]); });
  test("the driver has no power", () => expect(rules([...MOTOR, ...ON_UNO])).toEqual(["part-unpowered"]));
  test("its battery shares no GND with the board", () => {
    const d = bench("void setup(){} void loop(){}", [...MOTOR, ...ON_UNO, "aa.+ d.+", "aa.- d.-"], "arduino-uno", [aa]), [a] = coach(d);
    expect(a.rule).toBe("ground-apart"); expect(coach(a.moves[0].doc)).toEqual([]);
  });
  test("12V is too much for this motor", () => expect(rules([...MOTOR, ...ON_UNO, "ps.+ d.+", "ps.- d.-", "u.GND1 d.-"], [part("ps", "bench-supply", 120, 0, { volts: 12, amps: 1 })])).toEqual(["part-overvolt"]));
  test("wired straight to pins", () => expect(rules(["u.D8 s.1", "u.D9 s.2", "u.D10 s.3", "u.D11 s.4", "u.5V s.5"])).toEqual(["motor-on-pin"]));
  test("the red wire is missing", () => expect(rules([...MOTOR.slice(0, 4), ...ON_UNO, ...POWER])).toEqual(["stepper-red"]));
});
