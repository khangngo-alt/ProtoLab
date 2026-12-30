import type { Part } from "@protolab/shared";
import { describe, expect, test } from "vitest";
import { coach } from "../src/circuit/coach";
import { checkCircuit } from "../src/circuit/rules";
import { KEYS } from "../src/parts/remote";
import { Simulation } from "../src/runtime/simulation";
import { doc, part, wiring } from "./fixtures";

const bench = (code: string, wires = ["u.D2 ir.OUT", "u.GND1 ir.GND", "u.5V ir.VCC"], board = "arduino-uno", more: Part[] = []) =>
  ({ ...doc([part("u", board, 0, 0), part("ir", "ir-receiver", 60, 0), ...more], wiring(...wires)), files: [{ name: "x", language: /void setup/.test(code) ? "cpp" as const : "python" as const, content: code }] });
const start = (d: ReturnType<typeof bench>) => { const s = new Simulation(d); s.advance(100); expect(s.error).toBeNull(); return s; };
const code = (name: string) => KEYS.find((k) => k.name === name)!.code;
/** Presses a button on the remote for a while, lets go and waits. */
const press = (s: Simulation, name: string, ms = 60) => { s.interact("ir", { key: code(name) }); s.advance(ms); s.interact("ir", { key: -1 }); s.advance(250); };
const lines = (s: Simulation) => s.takeSerial().trim().split(/\r?\n/).filter(Boolean);
const READ = `#include <IRremote.hpp>
void setup() { Serial.begin(9600); IrReceiver.begin(2, ENABLE_LED_FEEDBACK); }
void loop() {
  if (IrReceiver.decode()) {
    if (IrReceiver.decodedIRData.flags & IRDATA_FLAGS_IS_REPEAT) Serial.print("again ");
    Serial.println(IrReceiver.decodedIRData.command);
    IrReceiver.resume();
  }
}`;

describe("the remote and its receiver", () => {
  test("no two buttons send the same number", () => { expect(new Set(KEYS.map((k) => k.code)).size).toBe(KEYS.length); expect(KEYS.length).toBeGreaterThanOrEqual(12); });
  test("every button reaches an Uno as its own number", () => { const s = start(bench(READ)); for (const k of KEYS) { press(s, k.name); expect(lines(s)).toEqual([String(k.code)]); } expect(s.snapshot().findings).toEqual([]); });
  test("holding a button sends it once, then says it is still held", () => { const s = start(bench(READ)); press(s, "1", 400); const got = lines(s); expect(got[0]).toBe(String(code("1"))); expect(got.length).toBeGreaterThan(2); expect(got.slice(1).every((x) => x === `again ${code("1")}`)).toBe(true); });
  test("a quick tap right after another button isn't lost", () => {
    const s = start(bench(READ)), tap = (name: string) => { s.interact("ir", { key: code(name) }); s.advance(20); s.interact("ir", { key: -1 }); s.advance(10); };
    tap("1"); tap("2"); tap("2"); s.advance(600); expect(lines(s)).toEqual(["1", "2", "2"].map((n) => String(code(n))));
  });
  test("without resume() only the first press is seen", () => { const s = start(bench(READ.replace("    IrReceiver.resume();\n", "").replace("Serial.println(", "Serial.println(").replace("if (IrReceiver.decode())", "static bool seen = false; if (IrReceiver.decode() && !seen)").replace("Serial.println(IrReceiver.decodedIRData.command);", "Serial.println(IrReceiver.decodedIRData.command); seen = true;"))); press(s, "1"); press(s, "2"); expect(lines(s)).toEqual([String(code("1"))]); });
  test("address, protocol and all 32 bits", () => { const s = start(bench(READ.replace("Serial.println(IrReceiver.decodedIRData.command);", "Serial.print(IrReceiver.decodedIRData.address); Serial.print(IrReceiver.decodedIRData.protocol == NEC); Serial.println(IrReceiver.decodedIRData.decodedRawData, HEX);"))); press(s, "1"); expect(lines(s)).toEqual(["01F30CFF00"]); });
  test("the pin rests HIGH, and pulses LOW while light arrives", () => {
    const s = start(bench("void setup() { Serial.begin(9600); pinMode(2, INPUT); Serial.println(digitalRead(2)); } void loop() { unsigned long t = pulseIn(2, LOW, 200000); if (t > 5000) Serial.println(t); }"));
    press(s, "1"); const got = lines(s); expect(got[0]).toBe("1"); expect(Number(got[1])).toBeGreaterThan(8900); expect(Number(got[1])).toBeLessThan(9100);
  });
  test("nothing arrives without power, or on the wrong pin", () => {
    const off = start(bench(READ, ["u.D2 ir.OUT", "u.GND1 ir.GND"])); press(off, "1"); expect(lines(off)).toEqual([]);
    const lost = start(bench(READ, ["u.D3 ir.OUT", "u.GND1 ir.GND", "u.5V ir.VCC"])); press(lost, "1"); expect(lines(lost)).toEqual([]);
  });
  test("on an ESP32", () => { const s = start(bench(READ.replace("begin(2,", "begin(15,").replace("9600", "115200"), ["u.GPIO15 ir.OUT", "u.GND1 ir.GND", "u.3V3 ir.VCC"], "esp32-devkit")); press(s, "5"); expect(lines(s)).toEqual([String(code("5"))]); });
  test.each([["raspberry-pi-pico", "GP16", 16], ["esp32-devkit", "GPIO15", 15]])("in MicroPython on %s", (board, pin, n) => {
    const py = `from machine import Pin\nfrom ir_rx.nec import NEC_8\nimport time\n\ndef pressed(data, addr, ctrl):\n    print("again" if data < 0 else data)\n\nir = NEC_8(Pin(${n}, Pin.IN), pressed)\nwhile True:\n    time.sleep_ms(50)\n`;
    const s = start(bench(py, [`u.${pin} ir.OUT`, "u.GND1 ir.GND", "u.3V3 ir.VCC"], board)); press(s, "7"); expect(lines(s)).toEqual([String(code("7"))]);
    press(s, "8", 300); const got = lines(s); expect(got.slice(0, 2)).toEqual([String(code("8")), "again"]); expect(s.snapshot().findings.map((f) => f.rule)).toEqual(["library-file"]);
  });
  test("older library code gets an explanation", () => expect(new Simulation(bench("#include <IRremote.h>\nIRrecv irrecv(2);\nvoid setup() {}\nvoid loop() {}")).error!.message).toMatch(/IrReceiver\.begin/));
});
describe("mistakes with the receiver", () => {
  const rules = (wires: string[], board?: string) => checkCircuit(bench("void setup(){} void loop(){}", wires, board)).map((f) => f.rule);
  test("good wiring has none", () => { expect(rules(["u.D2 ir.OUT", "u.GND1 ir.GND", "u.5V ir.VCC"])).toEqual([]); expect(rules(["u.GPIO15 ir.OUT", "u.GND1 ir.GND", "u.3V3 ir.VCC"], "esp32-devkit").filter((r) => r !== "boot-pin")).toEqual([]); });
  test("no power", () => expect(rules(["u.D2 ir.OUT"])).toEqual(["part-unpowered"]));
  test("power and GND swapped", () => expect(rules(["u.D2 ir.OUT", "u.5V ir.GND", "u.GND1 ir.VCC"])).toEqual(["part-backwards"]));
  test("on a 3.3V board its power has to be 3.3V too", () => {
    const d = { ...bench("", ["u.GP16 ir.OUT", "u.GND1 ir.GND", "u.VBUS ir.VCC"], "raspberry-pi-pico") }, [a] = coach(d);
    expect(a.rule).toBe("pin-overvolt"); expect(a.moves[0].label).toBe("Move it to 3.3V"); expect(coach(a.moves[0].doc)).toEqual([]);
  });
});
