import { describe, expect, test } from "vitest";
import { buildNetlist } from "../src/circuit/netlist";
import { addWire, hitTest, movePart, removeItems, rotatePart, wireColor } from "../src/workbench/edit";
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
