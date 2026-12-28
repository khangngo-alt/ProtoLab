import type { ProjectDoc } from "@protolab/shared";
import { describe, expect, test } from "vitest";
import { coach } from "../src/circuit/coach";
import { measure } from "../src/circuit/meter";
import { checkCircuit } from "../src/circuit/rules";
import { solveDoc } from "../src/circuit/solveDoc";
import { Simulation } from "../src/runtime/simulation";
import { doc, part, wire } from "./fixtures";

const uno = part("uno", "arduino-uno", 0, 0);
const bat = part("bat", "battery-9v", 60, 0);
const psu = (volts: number, amps: number) => part("psu", "bench-supply", 60, 0, { volts, amps });
const r = (id: string, ohms: number) => part(id, "resistor", 40, 5, { ohms });
const rules = (d: ProjectDoc) => checkCircuit(d).map((f) => f.rule);
const at = (part: string, pin: string) => ({ part, pin });

describe("power sources", () => {
  test("9V battery through 1k gives about 9 mA", () => {
    const d = doc([bat, r("r", 1000)], [wire("1", "bat.+", "r.1"), wire("2", "r.2", "bat.-")]);
    expect(solveDoc(d).current("r") * 1000).toBeCloseTo(9 / 1.0015, 1);
    expect(rules(d)).toEqual([]);
  });
  test("a bench supply holds its voltage below the limit", () => {
    const d = doc([psu(12, 1), r("r", 100)], [wire("1", "psu.+", "r.1"), wire("2", "r.2", "psu.-")]);
    expect(solveDoc(d).voltage("r", "1")).toBeCloseTo(12, 1);
  });
  test("a bench supply drops its voltage to hold the current limit", () => {
    const d = doc([psu(12, 0.05), r("r", 100)], [wire("1", "psu.+", "r.1"), wire("2", "r.2", "psu.-")]);
    const s = solveDoc(d);
    expect(s.current("r")).toBeCloseTo(0.05, 3);
    expect(s.voltage("r", "1") - s.voltage("r", "2")).toBeCloseTo(5, 1);
    expect(rules(d)).toEqual([]);
  });
});

describe("power mistakes", () => {
  test.each([["battery", bat, "bat"], ["bench supply", psu(5, 1), "psu"]])("a shorted %s", (_n, p, id) => {
    const d = doc([p], [wire("w", `${id}.+`, `${id}.-`)]);
    expect(rules(d)).toEqual(["short-circuit"]);
    const [a] = coach(d);
    expect(a.moves[0].label).toBe("Take it out for me");
    expect(coach(a.moves[0].doc)).toEqual([]);
  });
  test("9V into the 5V pin", () => {
    const d = doc([uno, bat], [wire("p", "bat.+", "uno.5V"), wire("g", "bat.-", "uno.GND1")]);
    const [f] = checkCircuit(d);
    expect(f).toMatchObject({ rule: "overvoltage", severity: "danger" });
    expect(`${f.title} ${f.message}`).toMatch(/9 ?V.*5V|5V.*9 ?V/);
    const [a] = coach(d);
    expect(a.moves[0].label).toBe("Move it to VIN");
    expect(coach(a.moves[0].doc)).toEqual([]);
  });
  test("9V into a signal pin", () => expect(rules(doc([uno, bat], [wire("p", "bat.+", "uno.D8"), wire("g", "bat.-", "uno.GND1")]))).toEqual(["overvoltage"]));
  test("9V into VIN is what VIN is for", () => expect(rules(doc([uno, bat], [wire("p", "bat.+", "uno.VIN"), wire("g", "bat.-", "uno.GND1")]))).toEqual([]));
  test("a battery the wrong way round", () => expect(rules(doc([uno, bat], [wire("p", "bat.-", "uno.VIN"), wire("g", "bat.+", "uno.GND1")]))).toEqual(["overvoltage"]));
  test("a separate supply that shares no GND with the board", () => {
    const d = doc([uno, psu(5, 1), r("r", 1000)], [wire("a", "psu.+", "r.1"), wire("b", "r.2", "uno.D2")]);
    expect(rules(d)).toEqual(["no-common-ground"]);
    const [a] = coach(d);
    expect(a.moves[0].label).toBe("Add it for me");
    expect(coach(a.moves[0].doc)).toEqual([]);
  });
  test("a battery circuit that never touches the board needs no shared GND", () =>
    expect(rules(doc([uno, bat, r("r", 1000)], [wire("a", "bat.+", "r.1"), wire("b", "r.2", "bat.-")]))).toEqual([]));
  test("the suggested resistor suits the supply: 220 is too small on 9V", () => {
    const d = doc([bat, part("led1", "led", 50, 0, { color: "red" })], [wire("a", "bat.+", "led1.A"), wire("b", "led1.K", "bat.-")]);
    const [a] = coach(d);
    expect(a.moves[0].label).toBe("Add a 330 Ω resistor");
    expect(coach(a.moves[0].doc)).toEqual([]);
  });
});

describe("multimeter", () => {
  const divider = doc([uno, r("a", 10_000), r("b", 10_000)], [wire("1", "uno.5V", "a.1"), wire("2", "a.2", "b.1"), wire("3", "b.2", "uno.GND1")]);
  test("volts across a divider, and the sign flips with the probes", () => {
    expect(measure(divider, "volts", at("b", "1"), at("uno", "GND1")).value).toBeCloseTo(2.5, 2);
    expect(measure(divider, "volts", at("uno", "GND1"), at("b", "1")).value).toBeCloseTo(-2.5, 2);
  });
  test("a PWM pin reads as its average", () => {
    const m = measure(divider, "volts", at("uno", "D9"), at("uno", "GND1"), { pins: { uno: { D9: { mode: "output", level: 1, duty: 0.5 } } } });
    expect(m.value).toBeCloseTo(2.5, 1);
  });
  test("ohms: single, series, parallel, touching, open", () => {
    const d = doc([r("a", 1000), r("b", 1000), r("c", 470)], [wire("1", "a.2", "b.1")]);
    const ohms = (x: ReturnType<typeof at>, y: ReturnType<typeof at>, e = d) => measure(e, "ohms", x, y).value;
    expect(ohms(at("a", "1"), at("a", "2"))).toBeCloseTo(1000, 0);
    expect(ohms(at("a", "1"), at("b", "2"))).toBeCloseTo(2000, 0);
    expect(ohms(at("a", "2"), at("b", "1"))).toBeCloseTo(0, 1);
    expect(ohms(at("a", "1"), at("c", "1"))).toBe(Infinity);
    const p = doc(d.parts, [wire("1", "a.1", "b.1"), wire("2", "a.2", "b.2")]);
    expect(ohms(at("a", "1"), at("a", "2"), p)).toBeCloseTo(500, 0);
  });
  test("ohms ignores the supplies, as if the power were unplugged", () => expect(measure(divider, "ohms", at("a", "1"), at("a", "2")).value).toBeCloseTo(10_000, -1));
  test("two unrelated circuits have no voltage between them", () => {
    const m = measure(doc([uno, bat], []), "volts", at("bat", "+"), at("uno", "GND1"));
    expect(m).toMatchObject({ value: 0, note: expect.stringMatching(/connected/) });
  });
});

describe("circuits without a board", () => {
  const lamp = doc([bat, r("r", 470), part("led1", "led", 50, 0, { color: "red" }), part("b", "pushbutton", 70, 0)],
    [wire("1", "bat.+", "r.1"), wire("2", "r.2", "led1.A"), wire("3", "led1.K", "b.1a"), wire("4", "b.2a", "bat.-")]);
  test("run on battery power alone", () => {
    const s = new Simulation(lamp);
    s.advance(20);
    expect(s.error).toBeNull();
    expect(s.snapshot().leds.led1.brightness).toBe(0);
    s.interact("b", { pressed: true });
    s.advance(20);
    expect(s.snapshot().leds.led1.brightness).toBeGreaterThan(0.5);
    expect(s.timeMs).toBeCloseTo(40, 0);
  });
  test("are coached too", () => {
    expect(coach(lamp)).toEqual([]);
    const d = structuredClone(lamp);
    d.wires.pop();
    d.parts.pop(); d.wires.pop();
    const [a] = coach(d);
    expect(a.kind).toBe("next");
    expect(coach(a.moves[0].doc)).toEqual([]);
  });
  test("with no power at all, say what's missing", () => expect(new Simulation(doc([r("r", 100)], [])).error!.message).toMatch(/power/));
});
