import type { ProjectDoc } from "@protolab/shared";
import { describe, expect, test } from "vitest";
import { buildNetlist } from "../../src/circuit/netlist";
import { TEMPLATES } from "../../src/lib/templates";
import { connect, disconnect, keepPlaces, placeSymbol } from "../../src/schematic/edit";
import { diagram } from "../../src/schematic/diagram";
import { removeItems, swapBoard } from "../../src/workbench/edit";
import { blinkDoc, doc, part, wiring } from "../fixtures";

const net = (d: ProjectDoc) => buildNetlist(d), joined = (d: ProjectDoc, a: [string, string], b: [string, string]) => net(d).netOf(...a) === net(d).netOf(...b);
describe("connecting two terminals adds one wire to the bench", () => {
  test("pin to pin", () => { const d = { ...blinkDoc(), wires: [] }, n = connect(d, { part: "uno", key: "D13" }, { part: "r1", key: "1" }); expect(n.wires).toHaveLength(1); expect(joined(n, ["uno", "D13"], ["r1", "1"])).toBe(true); });
  test("a pin that is one of several uses a free one", () => {
    const d = blinkDoc(), n = connect({ ...d, parts: [...d.parts, part("b", "buzzer-active", 70, 0)] }, { part: "uno", key: "GND1" }, { part: "b", key: "N" }), w = n.wires.at(-1)!;
    expect([w.from, w.to].find((r) => r.part === "uno")!.pin).not.toBe("GND1"); expect(joined(n, ["uno", "GND1"], ["b", "N"])).toBe(true);
  });
  test("a leg in a breadboard gets its wire in a free hole of the same row", () => {
    const d = { ...TEMPLATES.find((t) => t.name === "Blink")!.doc() }, led = d.parts.find((p) => p.type === "led")!, uno = d.parts.find((p) => p.type === "arduino-uno")!, bb = d.parts.find((p) => p.type.startsWith("breadboard"))!;
    const n = connect(d, { part: uno.id, key: "D7" }, { part: led.id, key: "A" }), w = n.wires.at(-1)!; expect(n.wires.length).toBe(d.wires.length + 1);
    const end = [w.from, w.to].find((r) => r.part !== uno.id)!; expect(end.part).toBe(bb.id); expect(d.wires.some((x) => [x.from, x.to].some((r) => r.part === end.part && r.pin === end.pin))).toBe(false); expect(joined(n, [uno.id, "D7"], [led.id, "A"])).toBe(true);
  });
  test("already connected, or the same terminal: nothing changes", () => { const d = blinkDoc(); expect(connect(d, { part: "uno", key: "D13" }, { part: "r1", key: "1" })).toBe(d); expect(connect(d, { part: "r1", key: "1" }, { part: "r1", key: "1" })).toBe(d); });
});
describe("disconnecting a terminal takes out as few wires as it can", () => {
  test("one wire between two parts", () => { const d = blinkDoc(), n = disconnect(d, { part: "r1", key: "2" })!; expect(n.wires.map((w) => w.id)).toEqual(["w1", "w3"]); });
  test("the others stay connected to each other", () => {
    const d = doc([part("uno", "arduino-uno", 0, 0), part("a", "led", 50, 0), part("b", "led", 60, 0), part("c", "led", 70, 0)], wiring("uno.GND1 a.K", "a.K b.K", "b.K c.K")), n = disconnect(d, { part: "c", key: "K" })!;
    expect(n.wires).toHaveLength(2); expect(joined(n, ["uno", "GND1"], ["b", "K"])).toBe(true); expect(joined(n, ["uno", "GND1"], ["c", "K"])).toBe(false);
  });
  test("two wires side by side both go", () => { const d = blinkDoc(), more = { ...d, wires: [...d.wires, ...wiring("led1.K uno.GND2").map((w) => ({ ...w, id: "extra" }))] }; const n = disconnect(more, { part: "led1", key: "K" })!; expect(joined(n, ["led1", "K"], ["uno", "GND1"])).toBe(false); expect(n.wires.map((w) => w.id)).toEqual(["w1", "w2"]); });
  test("legs that share a breadboard row can't be parted by taking out wires", () => { const d = TEMPLATES.find((t) => t.name === "Blink")!.doc(), led = d.parts.find((p) => p.type === "led")!; expect(disconnect(d, { part: led.id, key: "A" })).toBeNull(); });
  test.each(TEMPLATES)("$name: whatever comes off really is off", ({ doc: make }) => {
    const d = make(), g = diagram(d, net(d));
    for (const s of g.symbols) for (const t of s.terminals) {
      const n = disconnect(d, { part: s.id, key: t.key }); if (!n || n === d) continue;
      const after = net(n), id = after.netOf(s.id, t.pins[0]); for (const o of g.symbols) for (const u of o.terminals) if (o.id !== s.id || u.key !== t.key) expect(after.netOf(o.id, u.pins[0])).not.toBe(id);
    }
  });
});
describe("places", () => {
  test("moving one symbol keeps all the others where they are", () => {
    const d = blinkDoc(), g = diagram(d, net(d)), n = placeSymbol(d, g, "led1", { x: 40, y: 9, turn: 0 }); expect(n.schematic!.led1).toEqual({ x: 40, y: 9, turn: 0 });
    const uno = g.symbols.find((s) => s.id === "uno")!; expect(n.schematic!.uno).toEqual({ x: uno.x, y: uno.y, turn: uno.turn }); expect(n.parts).toBe(d.parts);
  });
  test("a deleted part takes its place along, and a swapped board keeps it", () => {
    const d = blinkDoc(), k = keepPlaces(d, diagram(d, net(d))); expect(Object.keys(removeItems(k, ["led1"]).schematic!).sort()).toEqual(["r1", "uno"]);
    const s = swapBoard(k, "arduino-nano"); expect(s.doc.schematic![s.id]).toEqual(k.schematic!.uno); expect(s.doc.schematic!.uno).toBeUndefined();
  });
});
