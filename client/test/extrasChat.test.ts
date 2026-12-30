import type { ProjectDoc } from "@protolab/shared";
import { describe, expect, test } from "vitest";
import { readRig } from "../src/circuit/hardware";
import { newProjectDoc, speak } from "../src/lib/starter";
import { ask } from "./benches";
import { part, wiring } from "./fixtures";

/** A stepper motor on its driver, a remote's receiver and a red LED, on any board. */
const BOARDS: [name: string, board: string, language: "cpp" | "python", pins: { in: string[]; ir: string; led: string; five: string; v: string }][] = [
  ["Uno", "arduino-uno", "cpp", { in: ["D8", "D9", "D10", "D11"], ir: "D2", led: "D6", five: "5V", v: "5V" }],
  ["Nano", "arduino-nano", "cpp", { in: ["D8", "D9", "D10", "D11"], ir: "D2", led: "D6", five: "5V", v: "5V" }],
  ["ESP32 in C++", "esp32-devkit", "cpp", { in: ["GPIO16", "GPIO17", "GPIO18", "GPIO19"], ir: "GPIO27", led: "GPIO23", five: "VIN", v: "3V3" }],
  ["ESP32 in Python", "esp32-devkit", "python", { in: ["GPIO16", "GPIO17", "GPIO18", "GPIO19"], ir: "GPIO27", led: "GPIO23", five: "VIN", v: "3V3" }],
  ["Pico", "raspberry-pi-pico", "python", { in: ["GP2", "GP3", "GP4", "GP5"], ir: "GP16", led: "GP15", five: "VBUS", v: "3V3" }],
  ["Pi", "raspberry-pi-4", "python", { in: ["GPIO17", "GPIO18", "GPIO27", "GPIO22"], ir: "GPIO23", led: "GPIO24", five: "5V", v: "3V3" }],
];
const kit = ([, board, language, p]: (typeof BOARDS)[number], without: string[] = []): ProjectDoc => {
  const parts = [part("u", board, 0, 0), part("d", "uln2003", 60, 0), part("s", "stepper", 90, 0), part("ir", "ir-receiver", 120, 0), part("r", "resistor", 60, 40, { ohms: 220 }), part("led", "led", 80, 40, { color: "red" })].filter((x) => !without.includes(x.id));
  const wires = [...p.in.map((x, i) => `u.${x} d.IN${i + 1}`), `u.${p.five} d.+`, "u.GND1 d.-", ...[1, 2, 3, 4].map((n) => `d.OUT${n} s.${n}`), "d.COM s.5", `u.${p.ir} ir.OUT`, `u.${p.v} ir.VCC`, "u.GND1 ir.GND", `u.${p.led} r.1`, "r.2 led.A", "led.K u.GND1"].filter((w) => !w.split(" ").some((e) => without.includes(e.split(".")[0])));
  return { ...speak(newProjectDoc(board), language), parts, wires: wiring(...wires) };
};
const job = (d: ProjectDoc, ...lines: string[]) => { const r = ask(d, ...lines); expect(r.sketch, r.say).toBeDefined(); return r.memory.plan!.gadget!; };

const PHRASES: [string, object][] = [
  ["turn the stepper motor", { do: "turn", degrees: 0, back: false }], ["spin the stepper", { do: "turn", degrees: 0 }], ["turn the stepper backwards", { do: "turn", degrees: 0, way: -1 }],
  ["turn the stepper 90 degrees", { do: "turn", degrees: 90, back: false }], ["turn the stepper motor half a turn", { do: "turn", degrees: 180 }], ["make the stepper do one full turn", { do: "turn", degrees: 360 }],
  ["turn the stepper 180 degrees and back", { do: "turn", degrees: 180, back: true }], ["turn the stepper slowly", { do: "turn", rpm: 5 }], ["move the stepper back and forth", { do: "turn", degrees: 180, back: true }],
  ["turn on the LED with the remote", { do: "remote", key: 0x45 }], ["toggle the red LED when I press 1 on the remote", { do: "remote", key: 0x0c }], ["use the remote to control the LED", { do: "remote", key: 0x45 }],
  ["when I press the play button on the remote, toggle the LED", { do: "remote", key: 0x40 }], ["print the remote", { do: "keys" }], ["show which button I press on the remote", { do: "keys" }],
];
describe.each(BOARDS)("on %s", (...b) => {
  const d = kit(b);
  test("the parts are found", () => { const r = readRig(d), n = r.board.numberOf; expect(r.steppers).toEqual([{ id: "s", pins: b[3].in.map(n) }]); expect(r.remotes).toEqual([{ id: "ir", pin: n(b[3].ir) }]); });
  test.each(PHRASES)("%s", (say, want) => expect(job(d, say)).toMatchObject(want));
});
const uno = kit(BOARDS[0]);
test("it can be adjusted", () => {
  expect(job(uno, "turn the stepper", "slower")).toMatchObject({ rpm: 5 }); expect(job(uno, "turn the stepper slowly", "faster")).toMatchObject({ rpm: 12 }); expect(job(uno, "turn the stepper", "the other way")).toMatchObject({ way: -1 });
});
test("what it says matches what it does", () => {
  expect(ask(uno, "turn the stepper 90 degrees").say).toContain("turns the stepper motor 90 degrees, then stops"); expect(ask(uno, "toggle the LED when I press 5 on the remote").say).toContain("switches the red LED on and off with button 5 of the remote");
  expect(ask(uno, "what pin is the remote on?").say).toMatch(/IR receiver is on pin 2/);
});
test("a bench without the part says what to add", () => {
  expect(ask(kit(BOARDS[0], ["s", "d"]), "turn the stepper").say).toMatch(/I don't see a stepper motor[^]*ULN2003/); expect(ask(kit(BOARDS[0], ["ir"]), "turn on the LED with the remote").say).toMatch(/I don't see an IR receiver/);
});
test("a stepper that isn't wired yet gets wiring help", () => expect(ask({ ...uno, wires: uno.wires.filter((w) => w.to.part !== "s") }, "turn the stepper").say).toMatch(/isn't ready/));
test("wires to the driver in another order still turn it the right way", () => {
  const p = BOARDS[0]; expect(job(kit([p[0], p[1], p[2], { ...p[3], in: ["D11", "D8", "D3", "D9"] }]), "turn the stepper 90 degrees")).toMatchObject({ degrees: 90 });
});
test("an ordinary motor is still an ordinary motor", () => expect(ask(kit(BOARDS[0], ["s", "d"]), "spin the motor").say).toMatch(/I don't see a motor/));
test("things it can't do yet are said plainly", () => { expect(ask(uno, "turn the stepper when I press 1 on the remote").sketch).toBeUndefined(); expect(ask(uno, "turn the stepper 9000 degrees").sketch).toBeUndefined(); });
test("help mentions these parts only when they're on the bench", () => {
  expect(ask(uno, "help").say).toMatch(/turn the stepper 90 degrees[^]*turn on the LED with the remote/);
  expect(ask(kit(BOARDS[0], ["s", "d", "ir"]), "help").say).not.toMatch(/stepper|remote/);
});
