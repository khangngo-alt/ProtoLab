import type { Part, PinRef, ProjectDoc, Wire } from "@protolab/shared";
import { findDef } from "../parts/registry";
import { buildNetlist } from "./netlist";
import { checkCircuit } from "./rules";

export const freshId = (prefix: string) => `${prefix}-${crypto.randomUUID().slice(0, 8)}`;

/**
 * Splices a resistor into one of the wires feeding an LED. Every candidate is re-checked,
 * so the fix is only offered when it really solves the problem. Returns null if none does.
 */
export function insertResistor(doc: ProjectDoc, ledId: string, ohms: number, legs = ["A", "K"], cured = (next: ProjectDoc) => !checkCircuit(next).some((f) => f.parts.includes(ledId))): ProjectDoc | null {
  const net = buildNetlist(doc);
  if (!net.pin(ledId, legs[0])) return null;
  const nets = new Set(legs.map((l) => net.netOf(ledId, l)));
  for (const w of doc.wires) {
    const from = net.pin(w.from.part, w.from.pin), to = net.pin(w.to.part, w.to.pin);
    if (!from || !to || !nets.has(from.net) || w.from.part === ledId && w.to.part === ledId) continue;
    const spot = freeSpot(doc, (from.x + to.x) / 2, (from.y + to.y) / 2);
    const r: Part = { id: freshId("resistor"), type: "resistor", ...spot, rotation: 0, props: { ohms } };
    const near = from.x <= to.x ? (["1", "2"] as const) : (["2", "1"] as const);
    const split: Wire[] = [
      { ...w, to: { part: r.id, pin: near[0] }, bends: [] },
      { ...w, id: freshId("wire"), from: { part: r.id, pin: near[1] }, bends: [] },
    ];
    const next = { ...doc, parts: [...doc.parts, r], wires: doc.wires.flatMap((x) => (x.id === w.id ? split : [x])) };
    if (cured(next)) return next;
  }
  return null;
}

const exposed = (doc: ProjectDoc, id: string) => checkCircuit(doc).filter((f) => f.rule === "led-no-resistor" && f.parts.includes(id)).flatMap((f) => f.leg ?? []);
/** Gives every unprotected colour or segment its own resistor. Null unless that settles all of them. */
export function protectLegs(doc: ProjectDoc, id: string): ProjectDoc | null {
  for (let left = exposed(doc, id); left.length; ) {
    const leg = left[0], next = insertResistor(doc, id, 220, [leg], (d) => !exposed(d, id).includes(leg));
    if (!next) return null;
    doc = next; left = exposed(doc, id);
  }
  return doc;
}
/** Adds a resistor between two places, off to the side with a wire to each end. */
export function bridgeResistor(doc: ProjectDoc, a: PinRef, b: PinRef, ohms: number): ProjectDoc | null {
  const net = buildNetlist(doc), from = net.pin(a.part, a.pin), to = net.pin(b.part, b.pin);
  if (!from || !to) return null;
  const r: Part = { id: freshId("resistor"), type: "resistor", ...freeSpot(doc, (from.x + to.x) / 2, Math.max(from.y, to.y) + 3), rotation: 0, props: { ohms } };
  const wire = (end: PinRef, pin: string, color: string): Wire => ({ id: freshId("wire"), from: end, to: { part: r.id, pin }, color, bends: [] });
  return { ...doc, parts: [...doc.parts, r], wires: [...doc.wires, wire(a, "1", "#f5b83d"), wire(b, "2", /^GND/.test(b.pin) ? "#24282d" : "#e5484d")] };
}

/** Nearest grid position where a horizontal resistor touches nothing, so it can't plug in by accident. */
function freeSpot(doc: ProjectDoc, x: number, y: number) {
  const taken = buildNetlist(doc).pins;
  const boxes = doc.parts.flatMap((p) => { const d = findDef(p.type); return d && !d.pluggable ? [{ x: p.x + d.box.x, y: p.y + d.box.y, ...(p.rotation % 180 ? { w: 40, h: 40 } : { w: d.box.w, h: d.box.h }) }] : []; });
  const clear = (px: number, py: number) =>
    !boxes.some((b) => px + 5 > b.x && px - 1 < b.x + b.w && py + 1 > b.y && py - 1 < b.y + b.h) &&
    !taken.some((p) => p.x > px - 1 && p.x < px + 5 && Math.abs(p.y - py) < 1.5);
  const cx = Math.round(x) - 2, cy = Math.round(y);
  for (let r = 0; r < 80; r++)
    for (let dx = -r; dx <= r; dx++)
      for (const dy of Math.abs(dx) === r ? Array.from({ length: 2 * r + 1 }, (_, i) => i - r) : [-r, r])
        if (clear(cx + dx, cy + dy)) return { x: cx + dx, y: cy + dy };
  return { x: cx, y: cy - 80 };
}
