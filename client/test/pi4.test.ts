import { describe, expect, test } from "vitest";
import type { ProjectDoc } from "@protolab/shared";
import { noPin, specOf } from "../src/circuit/board";
import { buildNetlist } from "../src/circuit/netlist";
import { solveDoc } from "../src/circuit/solveDoc";
import { newProjectDoc } from "../src/lib/starter";
import { defOf } from "../src/parts/registry";
import { swapBoard } from "../src/workbench/edit";

const PI = "raspberry-pi-4", pi = defOf(PI), at = (name: string) => pi.pins.find((p) => p.name === name)!;
const bench = (wires: string[], parts: ProjectDoc["parts"] = []): ProjectDoc => { const d = newProjectDoc(PI), ref = (s: string) => { const [part, pin] = s.split("."); return { part, pin }; }; return { ...d, parts: [d.parts[0], ...parts], wires: wires.map((w, i) => { const [a, b] = w.split(" "); return { id: `w${i}`, from: ref(a), to: ref(b), color: "#fff", bends: [] }; }) }; };

describe("the Raspberry Pi 4's header", () => {
  test("has 40 pins in two rows, numbered in pairs", () => {
    expect(pi.pins).toHaveLength(40);
    expect(new Set(pi.pins.map((p) => `${p.x},${p.y}`)).size).toBe(40); expect(new Set(pi.pins.map((p) => p.name)).size).toBe(40);
    // Odd pins are the inner row, even pins the one along the edge.
    expect(at("GPIO17")).toMatchObject({ x: 5, y: 1, label: "GPIO17 (pin 11)" }); expect(at("GPIO18")).toMatchObject({ x: 5, y: 0, label: "GPIO18 (pin 12)" }); expect(at("GPIO21")).toMatchObject({ x: 19, y: 0, label: "GPIO21 (pin 40)" });
    expect(at("3V3")).toMatchObject({ x: 0, y: 1 }); expect(at("5V")).toMatchObject({ x: 0, y: 0 });
  });
  test("every ground is joined, and so are both pins of each supply", () => {
    const n = buildNetlist(newProjectDoc(PI)), net = (p: string) => n.netOf("pi", p);
    for (let i = 2; i <= 8; i++) expect(net(`GND${i}`)).toBe(net("GND1"));
    expect(net("3V3_2")).toBe(net("3V3")); expect(net("5V_2")).toBe(net("5V")); expect(net("5V")).not.toBe(net("3V3"));
  });
  test("it has no analog pins, and runs only Python", () => { const b = specOf(newProjectDoc(PI)); expect(b).toMatchObject({ analog: [], languages: ["python"], vcc: 3.3, chip: "bcm2711" }); expect(b.io).toHaveLength(26); expect(b.i2c).toEqual([["GPIO2", "GPIO3"]]); });
  test("GPIO2 and GPIO3 are always pulled up, and the others aren't", () => { const s = solveDoc(bench([])); expect(s.voltage("pi", "GPIO2")).toBeCloseTo(3.3, 1); expect(s.voltage("pi", "GPIO3")).toBeCloseTo(3.3, 1); expect(s.isFloating("pi", "GPIO4")).toBe(true); });
  test("a number the header doesn't have says so", () => { expect(noPin(specOf(newProjectDoc(PI)), 40)).toContain("GPIO2 to GPIO27"); expect(noPin(specOf(newProjectDoc(PI)), 1)).toContain("add-on boards"); });
});
describe("a new Pi project", () => {
  test("the board stands clear of the breadboard", () => { const n = buildNetlist(newProjectDoc(PI)); expect(n.pinsOnNet(n.netOf("pi", "GND1")).every((p) => p.ref.part === "pi")).toBe(true); });
  test("swapping in from an Uno keeps power and ground", () => {
    const d = newProjectDoc(), uno = { ...d, wires: [["5V", "bp1"], ["GND1", "bn1"], ["D13", "a5"]].map(([a, b], i) => ({ id: `w${i}`, from: { part: "uno", pin: a }, to: { part: "breadboard", pin: b }, color: "#fff", bends: [] })) }, { doc, lost } = swapBoard(uno, PI);
    expect(lost).toBe(1); expect(doc.wires.map((w) => w.from.pin)).toEqual(["5V", "GND1"]);
  });
});
