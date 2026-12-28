import { describe, expect, test } from "vitest";
import { buildNetlist } from "../src/circuit/netlist";
import { solveDoc } from "../src/circuit/solveDoc";
import { checkCircuit } from "../src/circuit/rules";
import { resistorBands } from "../src/parts/resistor";
import { bareLedDoc, blinkDoc, doc, part, wire } from "./fixtures";

const bb = part("bb", "breadboard-half", 0, 0);

describe("breadboard continuity", () => {
  const net = buildNetlist(doc([bb], []));
  const same = (a: string, b: string) => net.netOf("bb", a) === net.netOf("bb", b);
  test("joins the five holes of a half row", () => expect(same("a7", "e7")).toBe(true));
  test("splits a row at the centre gap", () => expect(same("e7", "f7")).toBe(false));
  test("keeps neighbouring rows apart", () => expect(same("a7", "a8")).toBe(false));
  test("runs a rail along the whole board", () => expect(same("tp1", "tp25")).toBe(true));
  test("keeps + and - and both sides' rails apart", () => {
    expect(same("tp1", "tn1")).toBe(false);
    expect(same("tp1", "bp1")).toBe(false);
  });
  test("has 400 holes", () => expect(net.pins.length).toBe(400));
});

describe("parts plugged into a breadboard", () => {
  test("a lead sitting on a hole joins that hole's row", () => {
    const base = buildNetlist(doc([bb], [])).pins;
    const hole = (n: string) => base.find((p) => p.ref.pin === n)!;
    const a5 = hole("a5");
    const n = buildNetlist(doc([bb, part("r1", "resistor", a5.x, a5.y, { ohms: 220 })], []));
    expect(n.netOf("r1", "1")).toBe(n.netOf("bb", "e5"));
    expect(n.netOf("r1", "2")).toBe(n.netOf("bb", "e9"));
  });
  test("two loose parts touching in mid-air are not connected", () => {
    const n = buildNetlist(doc([part("r1", "resistor", 0, 0), part("r2", "resistor", 0, 0)], []));
    expect(n.netOf("r1", "1")).not.toBe(n.netOf("r2", "1"));
  });
  test("a button bridges the gap in one column and only joins columns when pressed", () => {
    const e3 = buildNetlist(doc([bb], [])).pins.find((p) => p.ref.pin === "e3")!;
    const d = doc([bb, part("b", "pushbutton", e3.x, e3.y)], []);
    const n = buildNetlist(d);
    expect(n.netOf("bb", "e3")).toBe(n.netOf("bb", "f3"));
    expect(n.netOf("bb", "e3")).not.toBe(n.netOf("bb", "e5"));
  });
});

describe("solver", () => {
  const railLed = (ohms: number) => {
    const d = blinkDoc(ohms);
    d.wires[0] = wire("w1", "uno.5V", "r1.1");
    return d;
  };
  test("5V, 220 ohm, red LED carries about 14 mA", () => {
    const s = solveDoc(railLed(220));
    expect(s.current("led1") * 1000).toBeGreaterThan(13);
    expect(s.current("led1") * 1000).toBeLessThan(15);
    expect(s.voltage("led1", "A")).toBeGreaterThan(1.7);
    expect(s.voltage("led1", "A")).toBeLessThan(2.2);
  });
  test("equal resistors divide 5V in half", () => {
    const d = doc([part("uno", "arduino-uno", 0, 0), part("a", "resistor", 40, 0, { ohms: 10000 }), part("b", "resistor", 50, 0, { ohms: 10000 })],
      [wire("1", "uno.5V", "a.1"), wire("2", "a.2", "b.1"), wire("3", "b.2", "uno.GND1")]);
    expect(solveDoc(d).voltage("b", "1")).toBeCloseTo(2.5, 2);
  });
  test("a backwards LED passes no useful current", () => {
    const d = railLed(220);
    d.wires[1] = wire("w2", "r1.2", "led1.K");
    d.wires[2] = wire("w3", "led1.A", "uno.GND1");
    expect(Math.abs(solveDoc(d).current("led1"))).toBeLessThan(1e-6);
  });
});

describe("rule checks", () => {
  const ids = (d: Parameters<typeof checkCircuit>[0]) => checkCircuit(d).map((f) => f.rule);
  test("a correct Blink circuit is clean", () => expect(ids(blinkDoc())).toEqual([]));
  test("5V wired to GND is a short, and names every wire in the path", () => {
    const d = doc([part("uno", "arduino-uno", 0, 0), bb],
      [wire("w1", "uno.5V", "bb.a1"), wire("w2", "bb.b1", "uno.GND1"), wire("other", "bb.a9", "bb.a12")]);
    const [f] = checkCircuit(d);
    expect(f.rule).toBe("short-circuit");
    expect(f.severity).toBe("danger");
    expect(f.wires.sort()).toEqual(["w1", "w2"]);
  });
  test("5V to GND through 1k is not a short", () => {
    const d = doc([part("uno", "arduino-uno", 0, 0), part("r", "resistor", 40, 0, { ohms: 1000 })],
      [wire("1", "uno.5V", "r.1"), wire("2", "r.2", "uno.GND1")]);
    expect(ids(d)).toEqual([]);
  });
  test("an LED on a pin without a resistor is caught before any code runs", () => {
    const [f] = checkCircuit(bareLedDoc());
    expect(f.rule).toBe("led-no-resistor");
    expect(f.parts).toEqual(["led1"]);
    expect(f.fix).toEqual({ kind: "insert-resistor", led: "led1", ohms: 220 });
  });
  test("an LED from a pin to 5V without a resistor is caught too", () => {
    const d = bareLedDoc();
    d.wires = [wire("a", "uno.5V", "led1.A"), wire("b", "led1.K", "uno.D8")];
    expect(ids(d)).toContain("led-no-resistor");
  });
  test("a resistor that is too small is still too much current", () => expect(ids(blinkDoc(47))).toContain("led-overcurrent"));
  test("a 100 ohm load overloads a pin", () => {
    const d = doc([part("uno", "arduino-uno", 0, 0), part("r", "resistor", 40, 0, { ohms: 60 })],
      [wire("1", "uno.D8", "r.1"), wire("2", "r.2", "uno.GND1")]);
    expect(ids(d)).toEqual(["pin-overcurrent"]);
  });
  test("a backwards LED is reported", () => {
    const d = blinkDoc();
    d.wires[1] = wire("w2", "r1.2", "led1.K");
    d.wires[2] = wire("w3", "led1.A", "uno.GND1");
    expect(ids(d)).toEqual(["led-reversed"]);
  });
});

describe("resistor colour bands", () => {
  test.each([
    [220, ["red", "red", "brown", "gold"]],
    [10000, ["brown", "black", "orange", "gold"]],
    [4.7, ["yellow", "violet", "gold", "gold"]],
    [1000000, ["brown", "black", "green", "gold"]],
  ])("%d ohms", (ohms, bands) => expect(resistorBands(ohms)).toEqual(bands));
});
