import type { Part, PinRef, ProjectDoc, Shape, Wire } from "@protolab/shared";
import { mounted, settled, takeOff } from "../bench3d/shapes/mount";
import { freshId } from "../circuit/ids";
import { buildNetlist, rotate, type Netlist, type PlacedPin } from "../circuit/netlist";
import { boardPart, defOf, findDef } from "../parts/registry";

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
/** The space each part takes up, turned the way it lies. */
const boxes = (doc: ProjectDoc) => doc.parts.filter((p) => findDef(p.type)).map((p) => {
  const b = defOf(p.type).box, c = [[b.x, b.y], [b.x + b.w, b.y], [b.x, b.y + b.h], [b.x + b.w, b.y + b.h]].map(([x, y]) => rotate(x, y, p.rotation));
  const xs = c.map((q) => q.x + p.x), ys = c.map((q) => q.y + p.y);
  return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys), big: !!findDef(p.type)!.isBreadboard || findDef(p.type)!.category === "Boards" };
});
/** Puts another board where the old one was. Power wires and pins with the same name move across; `lost` counts the wires that had nowhere to go. */
export function swapBoard(doc: ProjectDoc, type: string): { doc: ProjectDoc; id: string; lost: number } {
  const old = boardPart(doc);
  if (!old || old.type === type) return { doc, id: old?.id ?? "", lost: 0 };
  const from = defOf(old.type).board!, def = defOf(type), to = def.board!, rest = { ...doc, parts: doc.parts.filter((p) => p !== old) };
  const box = { left: old.x + def.box.x, right: old.x + def.box.x + def.box.w, top: old.y + def.box.y, bottom: old.y + def.box.y + def.box.h };
  const clear = !boxes(rest).some((t) => box.left < t.right && box.right > t.left && box.top < t.bottom && box.bottom > t.top), at = clear ? old : freeSpot(rest, type);
  const made = addPart(rest, type, at.x, at.y), has = (pin: string) => def.pins.some((p) => p.name === pin);
  const pinOn = (pin: string): string | undefined => (pin === from.rails.five ? to.rails.five : pin === from.rails.outside ? to.rails.outside : has(pin) ? pin : pin.startsWith("GND") ? "GND1" : undefined);
  const wires = doc.wires.flatMap((w): Wire[] => {
    if (w.from.part !== old.id && w.to.part !== old.id) return [w];
    const move = (r: PinRef) => { if (r.part !== old.id) return r; const pin = pinOn(r.pin); return pin ? { part: made.id, pin } : null; };
    const a = move(w.from), b = move(w.to);
    return a && b ? [{ ...w, from: a, to: b, bends: [] }] : [];
  });
  const { [old.id]: place, ...places } = doc.schematic ?? {};
  const shapes = doc.shapes && { shapes: doc.shapes.map((s) => (s.carries?.includes(old.id) ? { ...s, carries: s.carries.map((x) => (x === old.id ? made.id : x)) } : s)) };
  return { doc: { ...made.doc, ...shapes, wires, ...(doc.schematic && { schematic: { ...places, ...(place && { [made.id]: place }) } }) }, id: made.id, lost: doc.wires.length - wires.length };
}
/** The first clear space below the boards, row by row, so a new part never covers another or plugs in by accident. */
export function freeSpot(doc: ProjectDoc, type: string): { x: number; y: number } {
  const GAP = 2, box = defOf(type).box;
  const taken = boxes(doc);
  const base = taken.filter((t) => t.big), from = base.length ? base : taken;
  if (!from.length) return { x: Math.ceil(-box.x), y: Math.ceil(-box.y) };
  const left = Math.min(...from.map((t) => t.left)), right = Math.max(...from.map((t) => t.right), left + 40, left + box.w);
  // Starts a third of the way along, because the panel for the selected part covers the lower left corner.
  const last = Math.floor(right - left - box.w), first = Math.min(last, Math.round((right - left) / 3)), across = Array.from({ length: last + 1 }, (_, i) => left + ((first + i) % (last + 1)));
  for (let top = Math.max(...from.map((t) => t.bottom)) + GAP + 1; ; top += 2) for (const x of across) {
    if (!taken.some((t) => x < t.right + GAP && x + box.w > t.left - GAP && top < t.bottom + GAP && top + box.h > t.top - GAP)) return { x: Math.ceil(x - box.x), y: Math.ceil(top - box.y) };
  }
}
export function removeItems(doc: ProjectDoc, ids: string[]): ProjectDoc {
  const gone = new Set(ids);
  // A shape stays where it was when its motor is taken away, and nothing keeps hold of what's gone.
  if (doc.shapes) { const on = mounted(doc), at = settled(doc); doc = { ...doc, shapes: doc.shapes.map((s, i) => { const t = s.mount && gone.has(s.mount.part) && on.has(s.mount.part) ? takeOff(at[i]) : s; return t.carries?.some((x) => gone.has(x)) ? { ...t, carries: t.carries.filter((x) => !gone.has(x)) } : t; }) }; }
  return { ...doc, ...(doc.schematic && { schematic: Object.fromEntries(Object.entries(doc.schematic).filter(([id]) => !gone.has(id))) }), ...(doc.shapes && { shapes: doc.shapes.filter((s) => !gone.has(s.id)) }), parts: doc.parts.filter((p) => !gone.has(p.id)), wires: doc.wires.filter((w) => !gone.has(w.id) && !gone.has(w.from.part) && !gone.has(w.to.part)) };
}
/** Parts with at least one lead in this breadboard. */
export function pluggedInto(doc: ProjectDoc, boardId: string): Set<string> {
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
  return moveParts(doc, findDef(part.type)?.isBreadboard ? pluggedInto(doc, id).add(id) : new Set([id]), dx, dy);
}
/** Moves several parts together, by whole steps. */
export function moveParts(doc: ProjectDoc, moving: Set<string>, dx: number, dy: number): ProjectDoc {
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
export const addShape = (doc: ProjectDoc, s: Shape): ProjectDoc => ({ ...doc, shapes: [...(doc.shapes ?? []), s] });
export const editShape = (doc: ProjectDoc, id: string, change: Partial<Shape>): ProjectDoc => ({ ...doc, shapes: doc.shapes?.map((s) => (s.id === id ? { ...s, ...change } : s)) });
export const editWire = (doc: ProjectDoc, id: string, change: Partial<Wire>): ProjectDoc =>
  ({ ...doc, wires: doc.wires.map((w) => (w.id === id ? { ...w, ...change } : w)) });

export function wireColor(net: Netlist, a: PinRef, b: PinRef, count: number): string {
  const names = [a, b].flatMap((r) => { const p = net.pin(r.part, r.pin); return p ? net.pinsOnNet(p.net).map((q) => q.ref.pin) : []; });
  if (names.some((n) => ["5V", "3V3", "VIN", "VBUS", "VSYS"].includes(n))) return RED;
  if (names.some((n) => /^GND\d?$/.test(n))) return BLACK;
  return SIGNALS[count % SIGNALS.length];
}
const joins = (wires: Wire[], a: PinRef, b: PinRef) => wires.some((w) => (samePin(w.from, a) && samePin(w.to, b)) || (samePin(w.from, b) && samePin(w.to, a)));
export function addWire(doc: ProjectDoc, from: PinRef, to: PinRef, bends: Wire["bends"]): ProjectDoc {
  if (samePin(from, to) || joins(doc.wires, from, to)) return doc;
  const signals = doc.wires.filter((w) => w.color !== RED && w.color !== BLACK).length;
  return { ...doc, wires: [...doc.wires, { id: freshId("wire"), from, to, bends, color: wireColor(buildNetlist(doc), from, to, signals) }] };
}

export interface WireEnd { wire: string; end: "from" | "to" }
/** The wire end under this point. Goes by position, because a part's leg can cover the hole the wire is in. */
export function wireEndAt(doc: ProjectDoc, net: Netlist, x: number, y: number, selected: string | null): WireEnd | null {
  let best: WireEnd | null = null, d = PIN_REACH;
  for (const w of doc.wires) for (const end of ["from", "to"] as const) {
    const pin = net.pin(w[end].part, w[end].pin);
    if (!pin) continue;
    const r = Math.hypot(pin.x - x, pin.y - y), tie = Math.abs(r - d) < 1e-6;
    // Later wires are drawn on top, so they win a tie unless the other one is selected.
    if (tie ? best?.wire !== selected : r < d) { best = { wire: w.id, end }; d = r; }
  }
  return best;
}
/** Plugs one end of a wire in somewhere else. Returns the same project if that would make no sense. */
export function moveWireEnd(doc: ProjectDoc, net: Netlist, id: string, end: WireEnd["end"], to: PinRef): ProjectDoc {
  const w = doc.wires.find((x) => x.id === id);
  if (!w) return doc;
  const other = w[end === "from" ? "to" : "from"], a = net.pin(to.part, to.pin), z = net.pin(other.part, other.pin);
  if (!a || !z || samePin(w[end], to) || Math.hypot(a.x - z.x, a.y - z.y) < 0.05 || joins(doc.wires.filter((x) => x !== w), to, other)) return doc;
  return editWire(doc, id, { [end]: to });
}

export type Hit = { kind: "pin"; pin: PlacedPin } | { kind: "part"; id: string } | null;
const PIN_REACH = 0.45;

function nearestPin(p: Part, net: Netlist, x: number, y: number): PlacedPin | null {
  let best: PlacedPin | null = null, d = PIN_REACH;
  for (const def of defOf(p.type).pins) {
    const pin = net.pin(p.id, def.name)!, r = Math.hypot(pin.x - x, pin.y - y);
    if (r < d) { d = r; best = pin; }
  }
  return best;
}
/** The pin or hole at this point, looking through the bodies of parts. For dropping a wire. */
export function pinAt(doc: ProjectDoc, net: Netlist, x: number, y: number): PlacedPin | null {
  for (const p of stacked(doc).reverse()) { const pin = nearestPin(p, net, x, y); if (pin) return pin; }
  return null;
}

/** What is under this point: small parts sit on top of boards, and a part's legs win over its body. */
export function hitTest(doc: ProjectDoc, net: Netlist, x: number, y: number): Hit {
  for (const p of stacked(doc).reverse()) {
    const best = nearestPin(p, net, x, y);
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
