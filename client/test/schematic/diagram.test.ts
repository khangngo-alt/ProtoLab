import { ProjectDocSchema, type ProjectDoc } from "@protolab/shared";
import { describe, expect, test } from "vitest";
import { buildNetlist } from "../../src/circuit/netlist";
import { TEMPLATES } from "../../src/lib/templates";
import { PARTS } from "../../src/parts/registry";
import { diagram, type Diagram } from "../../src/schematic/diagram";
import { captions, symbolOf } from "../../src/schematic/symbols";
import { blinkDoc, doc, part, wiring } from "../fixtures";

const draw = (d: ProjectDoc) => diagram(d, buildNetlist(d));
const drawn = PARTS.filter((p) => !p.isBreadboard);
type P = { x: number; y: number };
/** Every step of one unit along a wire, as "x,y>x,y" from the smaller end. */
const steps = (points: P[]) => points.slice(1).flatMap((b, i) => {
  const a = points[i], n = Math.abs(b.x - a.x) + Math.abs(b.y - a.y), dx = Math.sign(b.x - a.x), dy = Math.sign(b.y - a.y);
  expect(dx === 0 || dy === 0, "square corners only").toBe(true);
  return Array.from({ length: n }, (_, k) => [{ x: a.x + dx * k, y: a.y + dy * k }, { x: a.x + dx * (k + 1), y: a.y + dy * (k + 1) }].map((q) => `${q.x},${q.y}`).sort().join(">"));
});
/** Checks a whole diagram against the circuit it shows. */
function sound(d: ProjectDoc, g: Diagram) {
  const net = buildNetlist(d), owner = new Map<string, number>();
  expect(g.symbols.map((s) => s.id).sort()).toEqual(d.parts.filter((p) => !PARTS.find((x) => x.type === p.type)!.isBreadboard).map((p) => p.id).sort());
  for (const a of g.symbols) for (const b of g.symbols) if (a.id < b.id) expect(a.body.x < b.body.x + b.body.w && b.body.x < a.body.x + a.body.w && a.body.y < b.body.y + b.body.h && b.body.y < a.body.y + a.body.h, `${a.id} covers ${b.id}`).toBe(false);
  for (const n of g.nets) for (const w of n.wires) for (const s of steps(w.points)) { expect(owner.get(s) ?? n.id, `two wires share ${s}`).toBe(n.id); owner.set(s, n.id); }
  for (const n of g.nets) for (const w of n.wires) for (const s of steps(w.points)) for (const q of s.split(">")) {
    const [x, y] = q.split(",").map(Number);
    for (const b of g.symbols) expect(x > b.body.x && x < b.body.x + b.body.w && y > b.body.y && y < b.body.y + b.body.h, `a wire runs through ${b.id}`).toBe(false);
  }
  // What the drawing connects has to be exactly what the circuit connects.
  const spots = g.symbols.flatMap((s) => s.terminals.map((t) => ({ at: `${t.x},${t.y}`, id: `${s.id}.${t.key}`, net: net.netOf(s.id, t.pins[0]) })));
  const groups = new Map<number, string[]>(); for (const s of spots) groups.set(s.net, [...(groups.get(s.net) ?? []), s.id]);
  for (const [id, all] of groups) {
    if (all.length < 2) { expect(g.nets.some((n) => n.id === id)).toBe(false); continue; }
    const n = g.nets.find((x) => x.id === id)!; expect(n, `nothing drawn for ${all.join(" ")}`).toBeDefined();
    const flagged = new Set(n.flags.map((f) => `${f.part}.${f.terminal}`)), up = new Map<string, string>(), find = (k: string): string => { const u = up.get(k); return !u || u === k ? k : find(u); };
    for (const w of n.wires) for (const s of steps(w.points)) { const [a, b] = s.split(">"); up.set(find(a), find(b)); }
    const roots = new Set(all.map((k) => { const s = spots.find((x) => x.id === k)!; return flagged.has(k) ? "flag" : find(s.at); }));
    if (roots.has("flag")) for (const f of n.flags) { const s = spots.find((x) => x.id === `${f.part}.${f.terminal}`)!; roots.delete(find(s.at)); }
    expect(roots.size, `${all.join(" ")} should be one connection`).toBe(1);
  }
}

describe("symbols", () => {
  test.each(drawn.map((p) => p.type))("%s has every pin once, on the grid and outside its body", (type) => {
    const def = PARTS.find((p) => p.type === type)!;
    for (const turn of [0, 90, 180, 270] as const) {
      const s = symbolOf(part("p", type, 0, 0, def.defaults), turn), at = new Set(s.terminals.map((t) => `${t.x},${t.y}`));
      expect(s.terminals.flatMap((t) => t.pins).sort()).toEqual(def.pins.map((p) => p.name).sort()); expect(at.size).toBe(s.terminals.length);
      for (const t of s.terminals) { expect(Number.isInteger(t.x) && Number.isInteger(t.y)).toBe(true); expect(t.x > s.body.x && t.x < s.body.x + s.body.w && t.y > s.body.y && t.y < s.body.y + s.body.h).toBe(false); }
    }
  });
  test("pins that are one piece of metal are one connection", () => { const s = symbolOf(part("u", "arduino-uno", 0, 0), 0); expect(s.terminals.filter((t) => t.label === "GND")).toHaveLength(1); expect(s.terminals.find((t) => t.label === "GND")!.pins).toHaveLength(3); });
});
test("names and values, as engineers write them", () => {
  const d = doc([part("a", "resistor", 0, 0, { ohms: 220 }), part("b", "resistor", 9, 0, { ohms: 10_000 }), part("c", "led", 20, 0, { color: "red" }), part("q", "npn", 30, 0), part("bb", "breadboard-half", 0, 20)], []);
  expect(draw(d).symbols.map((s) => [s.name, s.value])).toEqual([["R1", "220 Ω"], ["R2", "10 kΩ"], ["D1", "red"], ["Q1", "PN2222"]]);
});
test("blink: power and GND get symbols, the rest gets wires", () => {
  const d = blinkDoc(), g = draw(d); sound(d, g); expect(g.nets).toHaveLength(3);
  const gnd = g.nets.find((n) => n.kind === "gnd")!; expect(gnd.wires).toEqual([]); expect(gnd.flags.map((f) => f.part).sort()).toEqual(["led1", "uno"]);
  expect(g.nets.filter((n) => n.kind === "signal").every((n) => n.wires.length === 1 && !n.flags.length)).toBe(true);
});
test("with no board the whole loop is drawn", () => {
  const d = doc([part("bat", "battery-9v", 0, 0), part("r", "resistor", 10, 0, { ohms: 470 }), part("l", "led", 20, 0, { color: "red" })], wiring("bat.+ r.1", "r.2 l.A", "l.K bat.-")), g = draw(d);
  sound(d, g); expect(g.nets.flatMap((n) => n.flags)).toEqual([]);
});
describe.each(TEMPLATES)("$name", ({ doc: make }) => { test("the diagram matches the circuit", () => { const d = make(); sound(d, draw(d)); }); });
test("no wire runs through a symbol's name or value", () => {
  const bad = TEMPLATES.flatMap(({ name, doc: make }) => { const g = draw(make()); return g.nets.flatMap((n) => n.wires.flatMap((w) => steps(w.points).flatMap((s) => s.split(">").map((q) => q.split(",").map(Number))))).flatMap(([x, y]) => g.symbols.filter((s) => captions(s).some((b) => x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h)).map((s) => `${name}: ${s.id}`)); });
  expect([...new Set(bad)]).toEqual([]);
});
test("every part at once, with nothing connected", () => { const d = doc(drawn.filter((p) => !p.board || p.type === "arduino-uno").map((p, i) => part(`p${i}`, p.type, i * 30, 0, p.defaults)), []); sound(d, draw(d)); });

describe("moved by hand", () => {
  test("a symbol stays where it was put, and the wires follow", () => {
    const d = { ...blinkDoc(), schematic: { led1: { x: 60, y: -20, turn: 90 as const } } }, g = draw(d); sound(d, g);
    expect(g.symbols.find((s) => s.id === "led1")).toMatchObject({ x: 60, y: -20, turn: 90 });
  });
  test("a part without a place gets a free one, and moves nothing else", () => {
    const first = blinkDoc(), was = draw(first).symbols, d = { ...first, parts: [...first.parts, part("new", "servo", 90, 0)], schematic: Object.fromEntries(was.map((s) => [s.id, { x: s.x, y: s.y, turn: s.turn }])) }, g = draw(d); sound(d, g);
    for (const s of was) expect(g.symbols.find((x) => x.id === s.id)).toMatchObject({ x: s.x, y: s.y, turn: s.turn });
  });
  test("symbols dropped on top of each other still leave every connection readable", () => {
    const d = { ...blinkDoc(), schematic: { uno: { x: 0, y: 0, turn: 0 as const }, r1: { x: 0, y: 0, turn: 0 as const }, led1: { x: 1, y: 0, turn: 0 as const } } }; expect(() => draw(d)).not.toThrow();
    for (const n of draw(d).nets) expect(n.flags.length >= 2 || n.wires.length > 0).toBe(true);
  });
  test("places are saved with the project, and projects without them still open", () => {
    const d = { ...blinkDoc(), schematic: { led1: { x: 6, y: 2, turn: 90 } } }; expect(ProjectDocSchema.parse(d).schematic).toEqual(d.schematic); expect(ProjectDocSchema.parse(blinkDoc()).schematic).toBeUndefined();
    expect(ProjectDocSchema.safeParse({ ...d, schematic: { led1: { x: Infinity, y: 0, turn: 0 } } }).success).toBe(false);
  });
});
