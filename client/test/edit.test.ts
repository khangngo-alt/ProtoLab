import { describe, expect, test } from "vitest";
import { buildNetlist } from "../src/circuit/netlist";
import { addWire, hitTest, movePart, moveWireEnd, pinAt, removeItems, rotatePart, wireColor, wireEndAt } from "../src/workbench/edit";
import { blinkDoc, doc, part, wire } from "./fixtures";

describe("editing the workbench", () => {
  test("deleting a part deletes its wires", () => {
    const d = removeItems(blinkDoc(), ["r1"]);
    expect(d.parts.map((p) => p.id)).toEqual(["uno", "led1"]);
    expect(d.wires.map((w) => w.id)).toEqual(["w3"]);
  });
  test("moving a breadboard carries the parts plugged into it, but not loose ones", () => {
    const d = doc([part("bb", "breadboard-half", 0, 0), part("in", "resistor", 5, 5), part("out", "resistor", 60, 5)], []);
    const m = movePart(d, "bb", 10, 3);
    expect(m.parts.map((p) => [p.x, p.y])).toEqual([[10, 3], [15, 8], [60, 5]]);
  });
  test("moving snaps to the hole grid", () => expect(movePart(blinkDoc(), "r1", 40.4, 2.6).parts[1]).toMatchObject({ x: 40, y: 3 }));
  test("rotation cycles", () => { let d = blinkDoc(); for (let i = 0; i < 4; i++) d = rotatePart(d, "r1"); expect(d.parts[1].rotation).toBe(0); });
  test("wires from 5V are red and to GND are black", () => {
    const n = buildNetlist(blinkDoc());
    const ref = (p: string, pin: string) => ({ part: p, pin });
    expect(wireColor(n, ref("uno", "5V"), ref("r1", "1"), 0)).toBe("#e5484d");
    expect(wireColor(n, ref("led1", "A"), ref("uno", "GND2"), 0)).toBe("#24282d");
    expect(["#e5484d", "#24282d"]).not.toContain(wireColor(n, ref("led1", "A"), ref("uno", "D7"), 0));
  });
  test("a wire can't join a pin to itself or repeat an existing wire", () => {
    const d = blinkDoc();
    expect(addWire(d, { part: "r1", pin: "1" }, { part: "r1", pin: "1" }, [])).toBe(d);
    expect(addWire(d, { part: "r1", pin: "1" }, { part: "uno", pin: "D13" }, [])).toBe(d);
    expect(addWire(d, { part: "r1", pin: "1" }, { part: "uno", pin: "D12" }, []).wires).toHaveLength(4);
  });
  test("a button body hides the holes under it, but its legs and other holes stay clickable", () => {
    const d = doc([part("bb", "breadboard-half", 0, 0), part("b", "pushbutton", 5, 9)], [wire("w", "bb.a1", "bb.a2")]);
    const n = buildNetlist(d);
    expect(hitTest(d, n, 6, 12)).toEqual({ kind: "part", id: "b" });
    expect(hitTest(d, n, 5.1, 9.1)).toMatchObject({ kind: "pin", pin: { ref: { part: "b", pin: "1a" } } });
    expect(hitTest(d, n, 12, 5)).toMatchObject({ kind: "pin", pin: { ref: { part: "bb", pin: "a11" } } });
    expect(hitTest(d, n, 90, 90)).toBeNull();
  });
});

describe("moving a wire by its end", () => {
  const ref = (p: string, pin: string) => ({ part: p, pin });
  // LED legs sit in e13 and e14; the black wire is in e14, under the short leg.
  const board = () => {
    const d = doc([part("uno", "arduino-uno", 0, 0), part("bb", "breadboard-half", -3, -26), part("led", "led", 11, -17, { color: "red" })],
      [wire("sig", "uno.D13", "bb.a13"), wire("gnd", "bb.e14", "uno.GND3"), wire("gnd2", "bb.a20", "uno.GND3")]);
    d.wires[1] = { ...d.wires[1], color: "#24282d", bends: [{ x: 1, y: 2 }] };
    return { d, n: buildNetlist(d) };
  };
  const spot = (n: ReturnType<typeof buildNetlist>, p: string, pin: string) => { const q = n.pin(p, pin)!; return [q.x, q.y] as const; };

  test("either end moves; the other end, colour and bends stay", () => {
    const { d, n } = board();
    expect(moveWireEnd(d, n, "gnd", "from", ref("bb", "b15")).wires[1]).toEqual({ ...d.wires[1], from: ref("bb", "b15") });
    expect(moveWireEnd(d, n, "gnd", "to", ref("uno", "GND1")).wires[1]).toEqual({ ...d.wires[1], to: ref("uno", "GND1") });
    expect(moveWireEnd(d, n, "gnd", "from", ref("bb", "b15")).wires).toHaveLength(3);
  });
  test("finds the end under the pointer, even beneath a part's leg", () => {
    const { d, n } = board();
    expect(hitTest(d, n, ...spot(n, "bb", "e14"))).toMatchObject({ pin: { ref: { part: "led" } } });
    expect(wireEndAt(d, n, ...spot(n, "bb", "e14"), null)).toEqual({ wire: "gnd", end: "from" });
    expect(wireEndAt(d, n, ...spot(n, "bb", "b25"), null)).toBeNull();
  });
  test("with two wires in one hole, the selected one wins, then the one on top", () => {
    const { d, n } = board(), gnd = spot(n, "uno", "GND3");
    expect(wireEndAt(d, n, ...gnd, null)).toEqual({ wire: "gnd2", end: "to" });
    expect(wireEndAt(d, n, ...gnd, "gnd")).toEqual({ wire: "gnd", end: "to" });
  });
  test("refuses moves that make no sense", () => {
    const { d, n } = board();
    expect(moveWireEnd(d, n, "gnd", "from", ref("bb", "e14"))).toBe(d);       // back where it was
    expect(moveWireEnd(d, n, "gnd", "from", ref("uno", "GND3"))).toBe(d);     // both ends in one pin
    expect(moveWireEnd(d, n, "gnd", "from", ref("bb", "a20"))).toBe(d);       // a copy of gnd2
    expect(moveWireEnd(d, n, "gone", "from", ref("bb", "a1"))).toBe(d);
    const w = { ...d, wires: [wire("w", "bb.a1", "bb.e14")] };
    expect(moveWireEnd(w, n, "w", "from", ref("led", "K"))).toBe(w);          // the leg is in the same hole
  });
  test("a hole hidden by a part's body can still be dropped on", () => {
    const { d, n } = board();
    expect(pinAt(d, n, ...spot(n, "bb", "d14"))!.ref).toEqual(ref("bb", "d14"));
    expect(pinAt(d, n, -50, -50)).toBeNull();
  });
});
