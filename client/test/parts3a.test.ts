import type { ProjectDoc } from "@protolab/shared";
import { describe, expect, test } from "vitest";
import { coach } from "../src/circuit/coach";
import { measure } from "../src/circuit/meter";
import { buildNetlist } from "../src/circuit/netlist";
import { checkCircuit, type Finding } from "../src/circuit/rules";
import { solveDoc } from "../src/circuit/solveDoc";
import { DIGITS } from "../src/parts/lights";
import { PARTS, defOf } from "../src/parts/registry";
import { Simulation } from "../src/runtime/simulation";
import { BLINK, doc, part, wire } from "./fixtures";

const uno = part("uno", "arduino-uno", 0, 0);
const run = (d: ProjectDoc, ms: number) => { const s = new Simulation(d); s.advance(ms); expect(s.error).toBeNull(); return s; };
const sketch = (setup: string, loop = "") => `void setup() { Serial.begin(9600); ${setup} } void loop() { ${loop} }`;
const rules = (d: ProjectDoc): Finding["rule"][] => checkCircuit(d).map((f) => f.rule);
const read = (d: ProjectDoc, expr = "analogRead(A0)") => Number(run({ ...d, files: [{ ...d.files[0], content: sketch(`Serial.println(${expr});`) }] }, 50).takeSerial());

test("every part has a unique type, pins inside or near its box, and sane defaults", () => {
  expect(new Set(PARTS.map((p) => p.type)).size).toBe(PARTS.length);
  for (const p of PARTS) {
    expect(new Set(p.pins.map((x) => x.name)).size, p.type).toBe(p.pins.length);
    for (const x of p.pins) { expect(x.x).toBeGreaterThanOrEqual(p.box.x); expect(x.x).toBeLessThanOrEqual(p.box.x + p.box.w); expect(x.y).toBeGreaterThanOrEqual(p.box.y); expect(x.y).toBeLessThanOrEqual(p.box.y + p.box.h); }
    const names = new Set(p.pins.map((x) => x.name));
    for (const g of p.joined) for (const n of g) expect(names.has(n), `${p.type} ${n}`).toBe(true);
  }
});

describe("Nano", () => {
  const onBoard = (type: string, code = BLINK) => doc([part("bb", type, 0, 0), part("nano", "arduino-nano", 5, 8), part("r1", "resistor", 5, 5, { ohms: 220 }), part("led1", "led", 9, 7)],
    [wire("w1", "bb.b9", "nano.GND1")], code);
  test("straddles the centre gap, one pin to a row", () => {
    const d = { ...onBoard("breadboard-half"), wires: [] }, net = buildNetlist(d);
    const pins = defOf("arduino-nano").pins, groups = new Map<number, string[]>();
    for (const p of pins) { const n = net.netOf("nano", p.name); groups.set(n, [...(groups.get(n) ?? []), p.name]); }
    expect([...groups.values()].filter((g) => g.length > 1).map((g) => g.sort()).sort()).toEqual([["GND1", "GND2"], ["RESET", "RESET2"]]);
    for (const p of pins) expect(net.pinsOnNet(net.netOf("nano", p.name)).some((q) => q.ref.part === "bb"), p.name).toBe(true);
  });
  test.each(["breadboard-half", "breadboard-full"])("blinks an LED plugged in beside it on the %s, with no wire on pin 13", (bb) => {
    const d = onBoard(bb);
    expect(run(d, 500).snapshot().leds.led1.brightness).toBeGreaterThan(0.8);
    expect(run(d, 1500).snapshot().leds.led1.brightness).toBe(0);
    expect(checkCircuit(d)).toEqual([]);
    expect(coach(d)).toEqual([]);
  });
  test("A6 and A7 read voltages but do nothing digital", () => {
    const d = doc([part("nano", "arduino-nano", 0, 0)], [wire("1", "nano.3V3", "nano.A6")]);
    expect(read(d, "analogRead(A6)")).toBeCloseTo((3.3 / 5) * 1024, -1);
    const s = run({ ...d, files: [{ ...d.files[0], content: sketch("Serial.println(digitalRead(A6));") }] }, 20);
    expect(s.takeSerial().trim()).toBe("0");
    expect(s.snapshot().findings.map((f) => f.rule)).toEqual(["analog-only"]);
  });
  test("the Uno has no A6, and says so", () => {
    const s = new Simulation(doc([uno], [], sketch("analogRead(A6);")));
    s.advance(5);
    expect(s.error?.message).toBe("An Uno has no pin A6. Use 0 to 13, or A0 to A5.");
  });
});

test("the full breadboard has 830 holes and unbroken rails", () => {
  const def = defOf("breadboard-full");
  expect(def.pins).toHaveLength(830);
  const net = buildNetlist(doc([part("bb", "breadboard-full", 0, 0)], []));
  expect(net.netOf("bb", "tp1")).toBe(net.netOf("bb", "tp50"));
  expect(net.netOf("bb", "a63")).toBe(net.netOf("bb", "e63"));
  expect(net.netOf("bb", "e63")).not.toBe(net.netOf("bb", "f63"));
});

describe("potentiometer", () => {
  const knob = (turn: number, wires = [wire("1", "uno.GND1", "p.1"), wire("2", "uno.5V", "p.2"), wire("3", "p.W", "uno.A0")]) => doc([uno, part("p", "potentiometer", 40, 0, { ohms: 10_000, turn })], wires);
  test.each([[0, 0], [0.25, 256], [0.5, 512], [1, 1023]])("turned to %f reads about %i", (turn, want) => expect(Math.abs(read(knob(turn)) - want)).toBeLessThanOrEqual(2));
  test("follows the knob while running", () => {
    const s = new Simulation({ ...knob(0), files: [{ name: "a.ino", language: "cpp", content: sketch("", "Serial.println(analogRead(A0)); delay(50);") }] });
    s.advance(60); s.takeSerial();
    s.updateDoc(knob(1)); s.advance(200);
    expect(Number(s.takeSerial().trim().split("\n").at(-1))).toBeGreaterThan(1015);
  });
  test("a correct one is fine", () => { expect(checkCircuit(knob(0.5))).toEqual([]); expect(coach(knob(0))).toEqual([]); });
  test("an unused middle leg is pointed out, with a fix", () => {
    const d = knob(0.5, [wire("1", "uno.GND1", "p.1"), wire("2", "uno.5V", "p.2")]);
    const [a] = coach(d);
    expect([a.rule, a.kind]).toEqual(["knob-middle", "next"]);
    expect(coach(a.moves[0].doc)).toEqual([]);
    expect(read(a.moves[0].doc)).toBeGreaterThan(500);
  });
  test("one missing outer leg", () => expect(rules(knob(0.5, [wire("2", "uno.5V", "p.2"), wire("3", "p.W", "uno.A0")]))).toEqual(["knob-end"]));
  test("power on the middle leg is dangerous before the knob reaches the end", () => {
    const d = knob(0.5, [wire("1", "uno.GND1", "p.1"), wire("2", "uno.5V", "p.W")]);
    expect(rules(d)).toEqual(["knob-short"]);
    expect(coach(d)[0].kind).toBe("danger");
    const s = new Simulation(d); s.advance(50);
    expect(s.halted).toBe(false);
    s.updateDoc(knob(0, d.wires)); s.advance(50);
    expect(s.halted).toBe(true);
  });
});

describe("slide switch", () => {
  const sw = (side: number, wires = [wire("1", "uno.5V", "s.1"), wire("2", "uno.GND1", "s.2"), wire("3", "s.C", "uno.D2")]) => doc([uno, part("s", "slide-switch", 40, 0, { side })], wires);
  test("the middle leg follows its side", () => { expect(read(sw(0), "digitalRead(2)")).toBe(1); expect(read(sw(1), "digitalRead(2)")).toBe(0); });
  test("a correct one is fine either way", () => { expect(checkCircuit(sw(0))).toEqual([]); expect(checkCircuit(sw(1))).toEqual([]); });
  test("a hidden short in the other position is caught", () => expect(rules(sw(1, [wire("1", "uno.5V", "s.1"), wire("2", "uno.GND1", "s.C"), wire("3", "s.2", "uno.D2")]))).toEqual(["switch-short"]));
  test("an unused middle leg", () => expect(rules(sw(0, [wire("1", "uno.5V", "s.1"), wire("2", "s.2", "uno.D2")]))).toEqual(["switch-middle"]));
});

describe("capacitor", () => {
  const rc = (code: string, uf = 100) => doc([uno, part("r", "resistor", 40, 0, { ohms: 10_000 }), part("c", "capacitor", 50, 0, { uf, kind: "electrolytic", volts: 16 })],
    [wire("1", "uno.D8", "r.1"), wire("2", "r.2", "c.P"), wire("3", "c.N", "uno.GND1"), wire("4", "c.P", "uno.A0")], code);
  const pulse = "pinMode(8, OUTPUT); digitalWrite(8, HIGH); delay(1000); digitalWrite(8, LOW);";
  test("10k and 100 uF reach 63% after one second, then drain to match", () => {
    const s = run(rc(sketch(pulse)), 1000);
    expect(s.snapshot().caps.c / 5).toBeCloseTo(1 - Math.exp(-1), 1);
    expect(Math.abs(s.snapshot().caps.c / 5 - (1 - Math.exp(-1)))).toBeLessThan(0.02);
    s.advance(1000);
    expect(Math.abs(s.snapshot().caps.c / 5 - (1 - Math.exp(-1)) * Math.exp(-1))).toBeLessThan(0.02);
  });
  test("analogRead sees the voltage as it climbs", () => {
    const s = run(rc(sketch("pinMode(8, OUTPUT); digitalWrite(8, HIGH); delay(700); Serial.println(analogRead(A0));")), 800);
    expect(Math.abs(Number(s.takeSerial()) - 1024 * (1 - Math.exp(-0.7)))).toBeLessThan(20);
  });
  test("smooths PWM into a steady voltage", () => {
    const d = rc(sketch("pinMode(9, OUTPUT); analogWrite(9, 128);"), 10);
    d.wires[0] = wire("1", "uno.D9", "r.1");
    const s = run(d, 1000), v = s.snapshot().caps.c;
    expect(Math.abs(v - 2.5)).toBeLessThan(0.1);
    s.advance(1.3);
    expect(Math.abs(s.snapshot().caps.c - v)).toBeLessThan(0.05);
  });
  test("the meter reads the stored voltage", () => {
    const d = rc(sketch("")), read = measure(d, "volts", { part: "c", pin: "P" }, { part: "c", pin: "N" }, { caps: { c: 3 } });
    expect(read.value).toBeCloseTo(3, 1);
  });
  test("one across the supply is not a short", () => {
    const d = doc([uno, part("c", "capacitor", 50, 0, { uf: 100, kind: "electrolytic", volts: 16 })], [wire("1", "uno.5V", "c.P"), wire("2", "c.N", "uno.GND1")]);
    const s = run(d, 100);
    expect(s.halted).toBe(false);
    expect(s.snapshot().caps.c).toBeCloseTo(5, 1);
    expect(checkCircuit(d)).toEqual([]);
  });
  test("backwards, and past its rating", () => {
    const d = doc([uno, part("c", "capacitor", 50, 0, { uf: 100, kind: "electrolytic", volts: 16 })], [wire("1", "uno.5V", "c.N"), wire("2", "c.P", "uno.GND1")]);
    const [a] = coach(d);
    expect(a.rule).toBe("cap-reversed");
    d.parts[1].props.kind = "ceramic";
    expect(checkCircuit(d)).toEqual([]);
    const nine = doc([part("b", "battery-9v", 0, 0), part("c", "capacitor", 50, 0, { uf: 10, kind: "electrolytic", volts: 6 })], [wire("1", "b.+", "c.P"), wire("2", "c.N", "b.-")]);
    expect(rules(nine)).toEqual(["cap-overvoltage"]);
  });
  test("turning one around in a breadboard cures it", () => {
    const d = doc([part("uno", "arduino-uno", 0, 25), part("bb", "breadboard-half", 0, 0), part("c", "capacitor", 10, 9, { uf: 100, kind: "electrolytic", volts: 16 })], [wire("1", "uno.5V", "bb.a10"), wire("2", "bb.a9", "uno.GND1")]);
    const [a] = coach(d);
    expect(coach(a.moves[0].doc)).toEqual([]);
  });
});

describe("light sensor", () => {
  const sensor = (partner = true) => doc([uno, part("l", "ldr", 40, 0), part("r", "resistor", 50, 0, { ohms: 10_000 })],
    [wire("1", "uno.5V", "l.1"), wire("2", "l.2", "uno.A0"), ...(partner ? [wire("3", "uno.A0", "r.1"), wire("4", "r.2", "uno.GND1")] : [])], sketch("", "Serial.println(analogRead(A0)); delay(20);"));
  test("reads higher in brighter light", () => {
    const at = (light: number) => { const s = new Simulation(sensor()); s.interact("l", { light }); s.advance(10); return Number(s.takeSerial().split("\n")[0]); };
    expect(at(0)).toBeLessThan(60); expect(Math.abs(at(0.5) - 512)).toBeLessThan(5); expect(at(1)).toBeGreaterThan(950);
  });
  test("with a partner it is fine, without one the fix works", () => {
    expect(checkCircuit(sensor())).toEqual([]);
    const [a] = coach(sensor(false));
    expect(a.rule).toBe("light-stuck");
    expect(a.message).toMatch(/1023.*to GND/);
    expect(coach(a.moves[0].doc)).toEqual([]);
  });
});

describe("RGB LED", () => {
  const pins = { R: "D9", G: "D10", B: "D11" };
  const rgb = (common: "cathode" | "anode", com: string, code: string, ohms = 220) => doc([uno, part("rgb", "rgb-led", 60, 0, { common }), ...Object.keys(pins).map((c, i) => part(`r${c}`, "resistor", 40, i * 3, { ohms }))],
    [wire("com", "rgb.COM", com), ...Object.entries(pins).flatMap(([c, pin]) => [wire(`${c}1`, `uno.${pin}`, `r${c}.1`), wire(`${c}2`, `r${c}.2`, `rgb.${c}`)])], code);
  test("each colour dims by itself, with the right average current", () => {
    const { leds } = run(rgb("cathode", "uno.GND1", sketch("analogWrite(9, 255); analogWrite(10, 64); analogWrite(11, 0);")), 100).snapshot();
    const full = (5 - 1.8) / (220 + 25 + 10);
    expect(leds["rgb.red"].current).toBeCloseTo(full, 4);
    expect(leds["rgb.green"].current).toBeCloseTo(((5 - 3) / 255) * (64 / 255), 3);
    expect(leds["rgb.blue"].current).toBeLessThan(1e-6);
  });
  test("both kinds are fine when wired their own way", () => {
    expect(checkCircuit(rgb("cathode", "uno.GND1", BLINK))).toEqual([]);
    expect(checkCircuit(rgb("anode", "uno.5V", BLINK))).toEqual([]);
  });
  test.each([["cathode", "uno.5V"], ["anode", "uno.GND1"]] as const)("a common %s wired to %s", (kind, com) => {
    const [a] = coach(rgb(kind, com, BLINK));
    expect(a.rule).toBe("common-wrong");
    expect(checkCircuit(a.moves[0].doc)).toEqual([]);
  });
  test("an open common leg", () => { const d = rgb("cathode", "uno.GND1", BLINK); d.wires.shift(); expect(rules(d)).toEqual(["common-open"]); });
  test("missing resistors are each named, and all added at once", () => {
    const d = doc([uno, part("rgb", "rgb-led", 60, 0, { common: "cathode" })], [wire("com", "rgb.COM", "uno.GND1"), ...Object.entries(pins).map(([c, p]) => wire(c, `uno.${p}`, `rgb.${c}`))]);
    expect(checkCircuit(d).filter((f) => f.rule === "led-no-resistor").map((f) => f.leg)).toEqual(expect.arrayContaining(["R", "G", "B"]));
    const [a] = coach(d);
    expect(a.moves[0].doc.parts.filter((p) => p.type === "resistor")).toHaveLength(3);
    expect(checkCircuit(a.moves[0].doc)).toEqual([]);
    const s = run({ ...d, files: [{ ...d.files[0], content: sketch("pinMode(9, OUTPUT); digitalWrite(9, HIGH);") }] }, 50);
    expect(s.snapshot().leds["rgb.red"].burned).toBe(true);
    expect(s.snapshot().leds["rgb.green"].burned).toBe(false);
  });
});

test.each([["cathode", "uno.GND1", 1], ["anode", "uno.5V", 0]] as const)("a common %s 7-segment display shows every digit", (common, com, on) => {
  const segs = [..."abcdefg"];
  const d = doc([uno, part("d", "seven-segment", 60, 0, { common }), ...segs.map((s, i) => part(`r${s}`, "resistor", 40, i * 3, { ohms: 220 }))],
    [wire("com", "d.COM1", com), ...segs.flatMap((s, i) => [wire(`${s}1`, `uno.D${i + 2}`, `r${s}.1`), wire(`${s}2`, `r${s}.2`, `d.${s}`)])]);
  expect(checkCircuit(d)).toEqual([]);
  DIGITS.forEach((lit) => {
    const code = sketch(segs.map((s, i) => `pinMode(${i + 2}, OUTPUT); digitalWrite(${i + 2}, ${lit.includes(s) === !!on ? "HIGH" : "LOW"});`).join(" "));
    const { leds } = run({ ...d, files: [{ ...d.files[0], content: code }] }, 60).snapshot();
    expect(segs.filter((s) => leds[`d.${s}`].brightness > 0.5).join("")).toBe(lit);
  });
});

describe("buzzers", () => {
  const buzz = (type: string, code: string, flip = false) => doc([uno, part("b", type, 40, 0)], [wire("1", "uno.D8", flip ? "b.N" : "b.P"), wire("2", flip ? "b.P" : "b.N", "uno.GND1")], code);
  const high = sketch("pinMode(8, OUTPUT); digitalWrite(8, HIGH);");
  test("an active one beeps from HIGH alone, and only the right way round", () => {
    expect(run(buzz("buzzer-active", high), 50).snapshot().sounds.b).toBe(2300);
    const back = buzz("buzzer-active", high, true);
    expect(run(back, 50).snapshot().sounds).toEqual({});
    expect(rules(back)).toEqual(["buzzer-reversed"]);
    expect(rules(buzz("buzzer-active", high))).toEqual([]);
  });
  test("tone() plays its note, stops on time, and noTone() silences it", () => {
    const s = run(buzz("buzzer-passive", sketch("tone(8, 440, 200); delay(500); tone(8, 1000); delay(100); noTone(8);")), 100);
    expect(s.snapshot().sounds.b).toBe(440);
    s.advance(200); expect(s.snapshot().sounds).toEqual({});
    s.advance(250); expect(s.snapshot().sounds.b).toBe(1000);
    s.advance(150); expect(s.snapshot().sounds).toEqual({});
  });
  test("only one tone at a time", () => {
    const d = buzz("buzzer-passive", sketch("tone(8, 440); tone(7, 880);"));
    d.parts.push(part("b2", "buzzer-passive", 60, 0)); d.wires.push(wire("3", "uno.D7", "b2.P"), wire("4", "b2.N", "uno.GND1"));
    expect(run(d, 50).snapshot().sounds).toEqual({ b: 440 });
  });
  test("toggling a pin by hand makes a note too", () => {
    const hz = run(buzz("buzzer-passive", sketch("pinMode(8, OUTPUT);", "digitalWrite(8, HIGH); delayMicroseconds(1000); digitalWrite(8, LOW); delayMicroseconds(1000);")), 100).snapshot().sounds.b;
    expect(Math.abs(hz - 500)).toBeLessThan(8);
  });
  test("a passive one held HIGH is silent, and explained", () => {
    const s = run(buzz("buzzer-passive", high), 600).snapshot();
    expect(s.sounds).toEqual({});
    expect(s.findings.map((f) => f.rule)).toEqual(["buzzer-steady"]);
    expect(run(buzz("buzzer-passive", sketch("", "tone(8, 440, 200); delay(400);")), 1500).snapshot().findings).toEqual([]);
  });
  test("a button in line with a buzzer counts as doing something", () => {
    const d = doc([uno, part("k", "pushbutton", 40, 0), part("b", "buzzer-passive", 50, 0)], [wire("1", "uno.5V", "k.1a"), wire("2", "k.2a", "b.P"), wire("3", "b.N", "uno.GND1")]);
    expect(coach(d)).toEqual([]);
  });
});

test("solving still matches the direct answer when idle pins are skipped", () => {
  const d = doc([uno, part("r", "resistor", 40, 0, { ohms: 1000 })], [wire("1", "uno.5V", "r.1"), wire("2", "r.2", "uno.A0")]);
  expect(solveDoc(d).voltage("uno", "A0")).toBeCloseTo(5, 3);
});
