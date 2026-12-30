import type { Part } from "@protolab/shared";
import { describe, expect, test } from "vitest";
import { coach } from "../src/circuit/coach";
import { buildNetlist } from "../src/circuit/netlist";
import { readRig } from "../src/circuit/hardware";
import { checkCircuit } from "../src/circuit/rules";
import { solveDoc } from "../src/circuit/solveDoc";
import { Simulation } from "../src/runtime/simulation";
import { ask } from "./benches";
import { doc, part, wiring } from "./fixtures";

const uno = part("uno", "arduino-uno", 0, 0), q = part("q", "npn", 60, 0), motor = part("m", "dc-motor", 80, 0), aa = part("aa", "battery-aa", 100, 0, { cells: "4" });
const res = (id: string, ohms: number) => part(id, "resistor", 40, 5, { ohms });
const ON = "void setup(){ pinMode(9, OUTPUT); digitalWrite(9, HIGH); } void loop(){}";
const high = { pins: { uno: { D9: { mode: "output" as const, level: 1 as const } } } }, low = { pins: { uno: { D9: { mode: "output" as const, level: 0 as const } } } };
const drive = "uno.D9 rb.1, rb.2 q.B, q.E uno.GND1";
const make = (parts: Part[], wires: string, code = ON) => doc([uno, q, ...parts], wiring(...wires.split(", ")), code);
const lamp = (base = 1000) => make([res("rb", base), res("r", 220), part("led", "led", 50, 0, { color: "red" })], `${drive}, uno.5V r.1, r.2 led.A, led.K q.C`);
const fan = (base = 1000) => make([res("rb", base), motor, aa], `${drive}, aa.+ m.1, m.2 q.C, aa.- uno.GND1`);
const rules = (d: ReturnType<typeof make>) => checkCircuit(d).map((f) => f.rule);

describe("a transistor as a switch", () => {
  test("the base drops about 0.7 V, and its resistor sets the current", () => {
    const s = solveDoc(lamp(), high);
    expect(s.voltage("q", "B")).toBeGreaterThan(0.6); expect(s.voltage("q", "B")).toBeLessThan(0.8);
    expect(s.current("rb") * 1000).toBeCloseTo((5 - 0.65) / 1.035, 0);
  });
  test("HIGH lets the current through, and LOW stops it", () => {
    expect(solveDoc(lamp(), high).voltage("q", "C")).toBeLessThan(0.3);
    expect(solveDoc(lamp(), high).current("r") * 1000).toBeGreaterThan(12);
    expect(Math.abs(solveDoc(lamp(), low).current("r"))).toBeLessThan(1e-5);
    expect(Math.abs(solveDoc(lamp()).current("r"))).toBeLessThan(1e-5);
  });
  test("it passes at most about 100 times its base current", () => {
    const amps = (base: number) => { const s = solveDoc(fan(base), high), k = s.elements.findIndex((e) => e.part === "m"); return Math.abs(s.amps[k]); };
    expect(amps(10_000)).toBeCloseTo(0.043, 2); expect(amps(1000)).toBeCloseTo(0.42, 1);
  });
  test("runs a fan from a battery, and is fine with it", () => {
    expect(rules(fan())).toEqual([]); expect(coach(fan())).toEqual([]);
    const s = new Simulation(fan()); s.advance(1500);
    expect(s.error).toBeNull(); expect(s.snapshot().live.m.speed).toBeGreaterThan(0.5); expect(s.snapshot().findings).toEqual([]);
  });
  test("a pin that fades sets the speed", () => {
    const at = (v: number) => { const s = new Simulation({ ...fan(), files: [{ name: "sketch.ino", language: "cpp", content: `void setup(){ analogWrite(9, ${v}); } void loop(){}` }] }); s.advance(1500); return s.snapshot().live.m.speed; };
    expect(at(255)).toBeGreaterThan(at(120) + 0.1); expect(at(120)).toBeGreaterThan(0.1);
  });
  test("makes no sound, and isn't a light", () => { const s = new Simulation(lamp()); s.advance(50); expect(s.snapshot().sounds).toEqual({}); expect(Object.keys(s.snapshot().leds)).toEqual(["led"]); expect(s.snapshot().leds.led.brightness).toBeGreaterThan(0.5); });
  test("an LED behind it still counts as switched by the pin", () => expect(readRig(lamp()).lamps).toMatchObject([{ id: "led", pin: 9, on: 1 }]));
  test("a motor behind it is one the pin can run", () => expect(readRig(fan()).motors).toMatchObject([{ id: "m", a: 9 }]));
});

describe("mistakes with a transistor", () => {
  test("no base resistor", () => {
    const d = make([motor, aa], "uno.D9 q.B, q.E uno.GND1, aa.+ m.1, m.2 q.C, aa.- uno.GND1"), all = checkCircuit(d);
    expect(all.map((f) => f.rule)).toEqual(["base-no-resistor"]); expect(all[0].severity).toBe("danger");
    const [a] = coach(d); expect(a.moves[0].label).toBe("Add a 1 kΩ resistor"); expect(rules(a.moves[0].doc as typeof d)).toEqual([]);
  });
  test("a base resistor far too big for the load", () => { const [f] = checkCircuit(fan(10_000)); expect(f.rule).toBe("base-weak"); expect(f.message).toMatch(/1 kΩ/); });
  test("the same resistor is plenty for an LED", () => expect(rules(lamp(10_000))).toEqual([]));
  test("nothing between the supply and the collector", () => expect(rules(make([res("rb", 1000), aa], `${drive}, aa.+ q.C, aa.- uno.GND1`))).toEqual(["npn-no-load"]));
  test("collector and emitter swapped", () => {
    const d = make([res("rb", 1000), motor, aa], "uno.D9 rb.1, rb.2 q.B, q.C uno.GND1, aa.+ m.1, m.2 q.E, aa.- uno.GND1");
    expect(rules(d)).toEqual(["npn-legs"]);
    const [a] = coach(d); expect(a.moves[0].label).toBe("Swap the two wires"); expect(coach(a.moves[0].doc)).toEqual([]);
  });
  test("on a breadboard, swapped legs are fixed by turning it round", () => {
    const at = (type: string, id: string, hole: string, props = {}) => { const bb = buildNetlist(doc([part("bb", "breadboard-half", 60, 20)], [])).pin("bb", hole)!; return part(id, type, bb.x, bb.y, props); };
    const d = doc([uno, part("bb", "breadboard-half", 60, 20), at("npn", "q", "e10"), at("resistor", "rb", "a7", { ohms: 1000 }), motor, aa],
      wiring("uno.D9 bb.b7", "uno.GND1 bb.a12", "aa.- uno.GND2", "aa.+ m.1", "m.2 bb.a10"), ON);
    const [a] = coach(d); expect(a.rule).toBe("npn-legs"); expect(a.moves[0].label).toBe("Turn it for me"); expect(coach(a.moves[0].doc)).toEqual([]);
  });
  test("a 3.3V board needs a smaller resistor than an Uno", () => {
    const d = doc([part("p", "raspberry-pi-pico", 0, 0), q, motor, aa], wiring("p.GP15 q.B", "q.E p.GND1", "aa.+ m.1", "m.2 q.C", "aa.- p.GND1")), [a] = coach(d);
    expect(a.message).toMatch(/470 Ω/); expect(a.moves[0].label).toBe("Add a 470 Ω resistor"); expect(coach(a.moves[0].doc)).toEqual([]);
  });
  test("a base resistor that is too small, and a load that is too big", () => {
    const [f] = checkCircuit(lamp(47)); expect(f.rule).toBe("base-no-resistor"); expect(f.title).toMatch(/too small/); expect(coach(lamp(47))[0].moves[0].label).toBe("Change it to 1 kΩ");
    expect(rules(make([res("rb", 330), res("big", 1), part("ps", "bench-supply", 100, 0, { volts: 5, amps: 3 })], `${drive}, ps.+ big.1, big.2 q.C, ps.- uno.GND1`))).toContain("npn-overload");
  });
  test("the load on the emitter's side", () => { const [f] = checkCircuit(make([res("rb", 1000), motor, aa], "uno.D9 rb.1, rb.2 q.B, aa.+ q.C, q.E m.1, m.2 uno.GND1, aa.- uno.GND1")); expect(f.rule).toBe("npn-legs"); expect(f.message).toMatch(/collector/); });
  test("the battery's GND isn't joined to the board's", () => expect(rules(make([res("rb", 1000), motor, aa], `${drive}, aa.+ m.1, m.2 q.C`))).toEqual(["ground-apart"]));
  test("a leg that isn't wired yet is no mistake", () => { expect(rules(make([], "uno.D9 q.B"))).toEqual([]); expect(rules(make([res("rb", 1000)], "uno.D9 rb.1, rb.2 q.B, q.E uno.GND1"))).toEqual([]); });
});

describe.each([["arduino-uno", "D9", "D2", "A0"], ["raspberry-pi-pico", "GP15", "GP14", "GP26"], ["raspberry-pi-4", "GPIO18", "GPIO23", ""]])("the terminal runs a motor behind a transistor on %s", (type, pin, press, read) => {
  const pi = type === "raspberry-pi-4", python = pi || type === "raspberry-pi-pico", high = type === "arduino-uno" ? "5V" : "3V3";
  const parts = [part("b", type, 0, 0), q, res("rb", type === "arduino-uno" ? 1000 : 470), motor, aa, part("btn", "pushbutton", 120, 0), ...(read ? [part("pot", "potentiometer", 130, 0, { ohms: 10_000, turn: 0.5 })] : [])];
  const bench = { ...doc(parts, wiring(`b.${pin} rb.1`, "rb.2 q.B", "q.E b.GND1", "aa.+ m.1", "m.2 q.C", "aa.- b.GND1", `b.${press} btn.1a`, "btn.2a b.GND1", ...(read ? [`b.${high} pot.2`, "b.GND1 pot.1", `pot.W b.${read}`] : [])), ""), files: [{ name: python ? "main.py" : "sketch.ino", language: python ? "python" as const : "cpp" as const, content: "" }] };
  test.each(["spin the motor", "spin the motor at half speed", "turn on the motor when I press the button", "stop the motor", ...(read ? ["control the motor with the knob"] : [])])("%s", (line) => {
    const r = ask(bench, line);
    expect(r.say).toMatch(/I ran it on your circuit/); expect(r.sketch!.code).not.toMatch(/IN2|in2|undefined|NaN|backward/); expect(r.sketch!.explain.join(" ")).not.toMatch(/driver's/);
  });
  test("can't go backwards, and says why", () => { const r = ask(bench, "spin the motor backwards"); expect(r.sketch).toBeUndefined(); expect(r.say).toMatch(/one way.*L298N/s); });
  test("says which pin it's on", () => expect(ask(bench, "what pin is the motor on?").say).not.toMatch(/undefined|NaN/));
});
