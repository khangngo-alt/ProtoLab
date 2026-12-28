import type { Part, PinRef, ProjectDoc, Wire } from "@protolab/shared";
import { freshId } from "../circuit/fixes";
import { buildNetlist, rotate, type Netlist, type PlacedPin } from "../circuit/netlist";
import { defOf, findDef } from "../parts/registry";

export const RED = "#e5484d", BLACK = "#24282d";
export const SIGNALS = ["#f5b83d", "#3e9bff", "#3dd68c", "#ff8b3e", "#b48cff", "#f4f6f8"];
export const WIRE_COLORS = [RED, BLACK, ...SIGNALS];
export const COLOR_NAMES = ["red", "black", "yellow", "blue", "green", "orange", "purple", "white"];
export const colorName = (hex: string): string => COLOR_NAMES[WIRE_COLORS.indexOf(hex.toLowerCase())] ?? "";

const samePin = (a: PinRef, b: PinRef) => a.part === b.part && a.pin === b.pin;

export function addPart(doc: ProjectDoc, type: string, x: number, y: number): { doc: ProjectDoc; id: string } {
  const part: Part = { id: freshId(type), type, x: Math.round(x), y: Math.round(y), rotation: 0, props: { ...defOf(type).defaults } };
  return { doc: { ...doc, parts: [...doc.parts, part] }, id: part.id };
}
export function removeItems(doc: ProjectDoc, ids: string[]): ProjectDoc {
  const gone = new Set(ids);
  return { ...doc, parts: doc.parts.filter((p) => !gone.has(p.id)), wires: doc.wires.filter((w) => !gone.has(w.id) && !gone.has(w.from.part) && !gone.has(w.to.part)) };
}
/** Parts with at least one lead in this breadboard. */
function pluggedInto(doc: ProjectDoc, boardId: string): Set<string> {
  const pins = buildNetlist(doc).pins;
  const cell = (p: PlacedPin) => `${Math.round(p.x * 10)},${Math.round(p.y * 10)}`;
  const holes = new Set(pins.filter((p) => p.ref.part === boardId).map(cell));
  return new Set(pins.filter((p) => p.ref.part !== boardId && holes.has(cell(p)) && findDef(doc.parts.find((x) => x.id === p.ref.part)!.type)?.pluggable).map((p) => p.ref.part));
}
export function movePart(doc: ProjectDoc, id: string, x: number, y: number): ProjectDoc {
  const part = doc.parts.find((p) => p.id === id);
  if (!part) return doc;
  const dx = Math.round(x) - part.x, dy = Math.round(y) - part.y;
  if (!dx && !dy) return doc;
  const moving = findDef(part.type)?.isBreadboard ? pluggedInto(doc, id).add(id) : new Set([id]);
  return {
    ...doc,
    parts: doc.parts.map((p) => (moving.has(p.id) ? { ...p, x: p.x + dx, y: p.y + dy } : p)),
    // Bends follow only when both ends of the wire move.
    wires: doc.wires.map((w) => (moving.has(w.from.part) && moving.has(w.to.part) ? { ...w, bends: w.bends.map((b) => ({ x: b.x + dx, y: b.y + dy })) } : w)),
  };
}
export const rotatePart = (doc: ProjectDoc, id: string): ProjectDoc =>
  ({ ...doc, parts: doc.parts.map((p) => (p.id === id ? { ...p, rotation: ((p.rotation + 90) % 360) as Part["rotation"] } : p)) });
export const setProp = (doc: ProjectDoc, id: string, key: string, value: string | number): ProjectDoc =>
  ({ ...doc, parts: doc.parts.map((p) => (p.id === id ? { ...p, props: { ...p.props, [key]: value } } : p)) });
export const editWire = (doc: ProjectDoc, id: string, change: Partial<Wire>): ProjectDoc =>
  ({ ...doc, wires: doc.wires.map((w) => (w.id === id ? { ...w, ...change } : w)) });

export function wireColor(net: Netlist, a: PinRef, b: PinRef, count: number): string {
  const names = [a, b].flatMap((r) => { const p = net.pin(r.part, r.pin); return p ? net.pinsOnNet(p.net).map((q) => q.ref.pin) : []; });
  if (names.some((n) => n === "5V" || n === "3V3" || n === "VIN")) return RED;
  if (names.some((n) => /^GND\d?$/.test(n))) return BLACK;
  return SIGNALS[count % SIGNALS.length];
}
export function addWire(doc: ProjectDoc, from: PinRef, to: PinRef, bends: Wire["bends"]): ProjectDoc {
  if (samePin(from, to) || doc.wires.some((w) => (samePin(w.from, from) && samePin(w.to, to)) || (samePin(w.from, to) && samePin(w.to, from)))) return doc;
  const signals = doc.wires.filter((w) => w.color !== RED && w.color !== BLACK).length;
  return { ...doc, wires: [...doc.wires, { id: freshId("wire"), from, to, bends, color: wireColor(buildNetlist(doc), from, to, signals) }] };
}

export type Hit = { kind: "pin"; pin: PlacedPin } | { kind: "part"; id: string } | null;
const PIN_REACH = 0.45;

/** What is under this point: small parts sit on top of boards, and a part's legs win over its body. */
export function hitTest(doc: ProjectDoc, net: Netlist, x: number, y: number): Hit {
  for (const p of stacked(doc).reverse()) {
    let best: PlacedPin | null = null, d = PIN_REACH;
    for (const def of defOf(p.type).pins) {
      const pin = net.pin(p.id, def.name)!;
      const r = Math.hypot(pin.x - x, pin.y - y);
      if (r < d) { d = r; best = pin; }
    }
    if (best) return { kind: "pin", pin: best };
    const local = rotate(x - p.x, y - p.y, (360 - p.rotation) % 360);
    const b = defOf(p.type).box;
    if (local.x >= b.x && local.x <= b.x + b.w && local.y >= b.y && local.y <= b.y + b.h) return { kind: "part", id: p.id };
  }
  return null;
}
const layer = (p: Part) => (findDef(p.type)?.isBreadboard ? 0 : findDef(p.type)?.category === "Boards" ? 1 : 2);
/** Drawing order: breadboards, then controller boards, then everything else. */
export const stacked = (doc: ProjectDoc): Part[] => doc.parts.filter((p) => findDef(p.type)).sort((a, b) => layer(a) - layer(b));

/** Smooth path through every point; a straight run gets a slight sag, like a real jumper. */
export function wirePath(pts: { x: number; y: number }[]): string {
  const [a, z] = [pts[0], pts[pts.length - 1]];
  if (pts.length === 2) {
    const sag = Math.min(3, Math.hypot(z.x - a.x, z.y - a.y) * 0.12);
    return `M${a.x} ${a.y}C${a.x + (z.x - a.x) / 3} ${a.y + (z.y - a.y) / 3 + sag} ${a.x + ((z.x - a.x) * 2) / 3} ${a.y + ((z.y - a.y) * 2) / 3 + sag} ${z.x} ${z.y}`;
  }
  let d = `M${a.x} ${a.y}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] ?? p2;
    d += `C${p1.x + (p2.x - p0.x) / 6} ${p1.y + (p2.y - p0.y) / 6} ${p2.x - (p3.x - p1.x) / 6} ${p2.y - (p3.y - p1.y) / 6} ${p2.x} ${p2.y}`;
  }
  return d;
}
