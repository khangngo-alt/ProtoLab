import type { Part, PinRef, ProjectDoc } from "@protolab/shared";
import { findDef } from "../parts/registry";
import type { PinDef } from "../parts/types";

/** `strip` is like `net`, but only what touches without any wires: a hole, the rest of its row, and whatever is plugged in there. */
export interface PlacedPin { index: number; ref: PinRef; def: PinDef; x: number; y: number; net: number; strip: number }
interface Edge { a: number; b: number; wire?: string }

export function rotate(x: number, y: number, deg: number): { x: number; y: number } {
  switch (deg) {
    case 90: return { x: -y, y: x };
    case 180: return { x: -x, y: -y };
    case 270: return { x: y, y: -x };
    default: return { x, y };
  }
}
export function placePin(part: Part, pin: PinDef) {
  const r = rotate(pin.x, pin.y, part.rotation);
  return { x: part.x + r.x, y: part.y + r.y };
}
const cell = (x: number, y: number) => `${Math.round(x * 10)},${Math.round(y * 10)}`;
export const pinKey = (part: string, pin: string) => `${part}\u0000${pin}`;

export class Netlist {
  readonly pins: PlacedPin[] = [];
  private readonly byKey = new Map<string, PlacedPin>();
  private readonly edges: Edge[] = [];

  constructor(readonly doc: ProjectDoc) {
    const holes = new Map<string, PlacedPin>();
    const plugs: PlacedPin[] = [];
    for (const part of doc.parts) {
      const def = findDef(part.type);
      if (!def) continue;
      for (const pin of def.pins) {
        const placed: PlacedPin = { index: this.pins.length, ref: { part: part.id, pin: pin.name }, def: pin, ...placePin(part, pin), net: 0, strip: 0 };
        this.pins.push(placed);
        this.byKey.set(pinKey(part.id, pin.name), placed);
        if (def.isBreadboard) holes.set(cell(placed.x, placed.y), placed);
        else if (def.pluggable) plugs.push(placed);
      }
      for (const group of def.joined)
        for (let i = 1; i < group.length; i++) this.join(this.pin(part.id, group[0]), this.pin(part.id, group[i]));
    }
    for (const p of plugs) this.join(p, holes.get(cell(p.x, p.y)));
    for (const w of doc.wires) this.join(this.pin(w.from.part, w.from.pin), this.pin(w.to.part, w.to.pin), w.id);

    const parent = this.pins.map((_, i) => i);
    const find = (i: number): number => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
    for (const e of this.edges) if (!e.wire) parent[find(e.a)] = find(e.b);
    for (const p of this.pins) p.strip = find(p.index);
    for (const e of this.edges) if (e.wire) parent[find(e.a)] = find(e.b);
    for (const p of this.pins) p.net = find(p.index);
  }

  private join(a: PlacedPin | undefined, b: PlacedPin | undefined, wire?: string) {
    if (a && b) this.edges.push({ a: a.index, b: b.index, wire });
  }
  pin(part: string, pin: string) { return this.byKey.get(pinKey(part, pin)); }
  netOf(part: string, pin: string): number {
    const p = this.pin(part, pin);
    if (!p) throw new Error(`No pin ${pin} on ${part}`);
    return p.net;
  }
  /** Whether a wire put here would touch this pin directly. */
  touches(ref: PinRef, part: string, pin: string) { const a = this.pin(ref.part, ref.pin), b = this.pin(part, pin); return !!a && !!b && a.strip === b.strip; }
  pinsOnNet(net: number) { return this.pins.filter((p) => p.net === net); }

  /** Wires on the shortest route between two pins, optionally crossing `bridges` such as a closed button. */
  wiresBetween(from: PlacedPin, to: PlacedPin, bridges: { a: PlacedPin; b: PlacedPin }[] = []): string[] {
    const next = new Map<number, Edge[]>();
    const add = (i: number, e: Edge) => { const l = next.get(i); if (l) l.push(e); else next.set(i, [e]); };
    for (const e of [...this.edges, ...bridges.map((b) => ({ a: b.a.index, b: b.b.index }) as Edge)]) { add(e.a, e); add(e.b, e); }
    const via = new Map<number, { prev: number; wire?: string } | null>([[from.index, null]]);
    const queue = [from.index];
    for (let i = 0; i < queue.length && !via.has(to.index); i++)
      for (const e of next.get(queue[i]) ?? []) {
        const other = e.a === queue[i] ? e.b : e.a;
        if (!via.has(other)) { via.set(other, { prev: queue[i], wire: e.wire }); queue.push(other); }
      }
    const wires: string[] = [];
    for (let step = via.get(to.index); step; step = via.get(step.prev)) if (step.wire) wires.push(step.wire);
    return wires;
  }
}
export const buildNetlist = (doc: ProjectDoc) => new Netlist(doc);
