import type { Part } from "@protolab/shared";
import { describe, expect, test } from "vitest";
import { coach } from "../src/circuit/coach";
import { checkCircuit } from "../src/circuit/rules";
import { solveDoc } from "../src/circuit/solveDoc";
import { priceOf } from "../src/parts/catalog";
import { Simulation } from "../src/runtime/simulation";
import { doc, part, wiring } from "./fixtures";

const aa = (cells: string) => part("aa", "battery-aa", 60, 0, { cells });
const r = (ohms: number, id = "r") => part(id, "resistor", 40, 5, { ohms });
const found = (parts: Part[], ...wires: string[]) => checkCircuit(doc(parts, wiring(...wires)));
const rules = (parts: Part[], ...wires: string[]) => found(parts, ...wires).map((f) => f.rule);

describe("AA battery pack", () => {
  test.each([["2", 3], ["3", 4.5], ["4", 6], ["6", 9]])("%s cells give %d V", (cells, volts) => {
    const s = solveDoc(doc([aa(cells), r(10_000)], wiring("aa.+ r.1", "r.2 aa.-")));
    expect(s.voltage("r", "1") - s.voltage("r", "2")).toBeCloseTo(volts, 1);
  });
  test("odd settings from an imported project count as four cells", () => { const s = solveDoc(doc([aa("many"), r(10_000)], wiring("aa.+ r.1", "r.2 aa.-"))); expect(s.voltage("r", "1")).toBeCloseTo(6, 1); });
  test("more cells cost more", () => expect(priceOf("battery-aa", { cells: "6" }).high).toBeGreaterThan(priceOf("battery-aa", { cells: "2" }).high));
  test("lights an LED with no board", () => {
    const s = new Simulation(doc([aa("4"), r(330), part("led", "led", 50, 0, { color: "red" })], wiring("aa.+ r.1", "r.2 led.A", "led.K aa.-")));
    s.advance(50); expect(s.error).toBeNull(); expect(s.snapshot().leds.led.brightness).toBeGreaterThan(0.5);
  });
  test("a short across it is caught", () => expect(rules([aa("4")], "aa.+ aa.-")).toEqual(["short-circuit"]));
});

const board = (type: string) => part("b", type, 0, 0);
describe("a battery pack on a board", () => {
  test("6 V is too much for the 5V pin, and the way out is VIN with more cells", () => expect(rules([board("arduino-uno"), aa("4")], "aa.+ b.5V", "aa.- b.GND1")).toEqual(["overvoltage"]));
  test.each([["arduino-uno", "4"], ["arduino-nano", "3"]])("too few cells for VIN on %s", (type, cells) => {
    const [f, ...more] = found([board(type), aa(cells)], "aa.+ b.VIN", "aa.- b.GND1");
    expect(f.rule).toBe("vin-low"); expect(f.severity).toBe("warning"); expect(f.message).toMatch(/7 V/); expect(more).toEqual([]);
  });
  test("six cells are right for VIN", () => expect(rules([board("arduino-uno"), aa("6")], "aa.+ b.VIN", "aa.- b.GND1")).toEqual([]));
  test.each([["arduino-uno", "5V"], ["raspberry-pi-pico", "VBUS"], ["raspberry-pi-4", "5V"]])("4.5 V on %s's %s pushes against the board's own 5V", (type, pin) => {
    const d = { ...doc([board(type), aa("3")], wiring(`aa.+ b.${pin}`, "aa.- b.GND1")) }, [f] = checkCircuit(d);
    expect(f.rule).toBe("supplies-joined"); expect(f.severity).toBe("danger"); expect(f.message).toMatch(/4\.5 V/);
    const [a] = coach(d); expect(a.moves[0].label).toBe("Take the wire out"); expect(coach(a.moves[0].doc)).toEqual([]);
  });
});

describe("buck converter", () => {
  const buck = (volts: unknown) => part("k", "buck", 80, 0, { volts: volts as number }), bat = part("bat", "battery-9v", 60, 0), psu = (volts: number) => part("ps", "bench-supply", 60, 0, { volts, amps: 3 });
  const fed = "bat.+ k.IN+, bat.- k.IN-".split(", "), out = ["k.OUT+ r.1", "r.2 k.OUT-"];
  test.each([[5], [3.3], [1.5]])("9V in, %d V out", (volts) => { const s = solveDoc(doc([bat, buck(volts), r(100)], wiring(...fed, ...out))); expect(s.voltage("r", "1") - s.voltage("r", "2")).toBeCloseTo(volts, 1); expect(rules([bat, buck(volts), r(100)], ...fed, ...out)).toEqual([]); });
  test("takes less current from a battery than it gives, because it trades volts for amps", () => {
    const s = solveDoc(doc([psu(12), buck(5), r(10)], wiring("ps.+ k.IN+", "ps.- k.IN-", ...out)));
    expect(s.current("r")).toBeCloseTo(0.5, 1); expect(s.current("ps")).toBeCloseTo((5 * 0.5) / 12 / 0.85, 1); // 85% reaches the output
  });
  test("odd settings from an imported project count as 5 V", () => { const s = solveDoc(doc([bat, buck("lots"), r(100)], wiring(...fed, ...out))); expect(s.voltage("r", "1") - s.voltage("r", "2")).toBeCloseTo(5, 1); });
  test("can't make more than it gets, less about 1.5 V", () => {
    const aa4 = [aa("4"), buck(5), r(100)], wires = ["aa.+ k.IN+", "aa.- k.IN-", ...out], [f, ...more] = found(aa4, ...wires);
    const s = solveDoc(doc(aa4, wiring(...wires))); expect(s.voltage("r", "1") - s.voltage("r", "2")).toBeCloseTo(4.5, 1);
    expect(f.rule).toBe("buck-low"); expect(f.message).toMatch(/6\.5 V/); expect(more).toEqual([]);
  });
  test("the input is backwards", () => expect(rules([bat, buck(5), r(100)], "bat.- k.IN+", "bat.+ k.IN-", ...out)).toEqual(["part-backwards"]));
  test("the battery is on the output side", () => expect(rules([bat, buck(5), r(100)], "bat.+ k.OUT+", "bat.- k.OUT-", "k.IN+ r.1", "r.2 k.IN-")).toEqual(["buck-ends"]));
  test("a short across the output", () => expect(rules([psu(12), buck(5)], "ps.+ k.IN+", "ps.- k.IN-", "k.OUT+ k.OUT-")).toEqual(["short-circuit"]));
  test("set too high for a sensor, and the TA turns it down", () => {
    const d = doc([bat, buck(8), part("sv", "servo", 100, 0), board("arduino-uno")], wiring(...fed, "k.OUT+ sv.VCC", "k.OUT- sv.GND", "b.D9 sv.SIG", "b.GND1 k.OUT-")), [a] = coach(d);
    expect(a.rule).toBe("part-overvolt"); expect(a.moves[0].label).toBe("Set the converter to 5 V"); expect(coach(a.moves[0].doc)).toEqual([]);
  });
  test("set too high for the board's 5V pin", () => {
    const d = doc([bat, buck(7), board("arduino-uno")], wiring(...fed, "k.OUT+ b.5V", "k.OUT- b.GND1")), [a] = coach(d);
    expect(a.rule).toBe("overvoltage"); expect(a.message).toMatch(/converter/); expect(a.moves.map((m) => m.label)).toContain("Set the converter to 5 V");
  });
  test("runs a servo from a battery, with the board's signal", () => expect(rules([bat, buck(5), part("sv", "servo", 100, 0), board("arduino-uno")], ...fed, "k.OUT+ sv.VCC", "k.OUT- sv.GND", "b.D9 sv.SIG", "b.GND1 k.OUT-")).toEqual([]));
  test("its GND isn't joined to the board's", () => {
    const d = doc([bat, buck(5), part("sv", "servo", 100, 0), board("arduino-uno")], wiring(...fed, "k.OUT+ sv.VCC", "k.OUT- sv.GND", "b.D9 sv.SIG")), [a] = coach(d);
    expect(a.rule).toBe("ground-apart"); expect(coach(a.moves[0].doc)).toEqual([]);
  });
  test("runs a motor that starts and stops, and settles", () => {
    const s = new Simulation(doc([psu(12), buck(5), part("m", "dc-motor", 100, 0)], wiring("ps.+ k.IN+", "ps.- k.IN-", "k.OUT+ m.1", "m.2 k.OUT-")));
    s.advance(1500); expect(s.error).toBeNull(); expect(s.snapshot().live.m.speed).toBeGreaterThan(0.5); expect(s.snapshot().findings).toEqual([]);
  });
});
