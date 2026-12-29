import type { Part, ProjectDoc, Wire } from "@protolab/shared";
import { findDef } from "../parts/registry";
import { buildNetlist } from "./netlist";
import { checkCircuit } from "./rules";

export const freshId = (prefix: string) => `${prefix}-${crypto.randomUUID().slice(0, 8)}`;

/**
 * Splices a resistor into one of the wires feeding an LED. Every candidate is re-checked,
 * so the fix is only offered when it really solves the problem. Returns null if none does.
 */
export function insertResistor(doc: ProjectDoc, ledId: string, ohms: number): ProjectDoc | null {
  const net = buildNetlist(doc);
  if (!net.pin(ledId, "A")) return null;
  const nets = new Set([net.netOf(ledId, "A"), net.netOf(ledId, "K")]);
  for (const w of doc.wires) {
    const from = net.pin(w.from.part, w.from.pin), to = net.pin(w.to.part, w.to.pin);
    if (!from || !to || !nets.has(from.net)) continue;
    const spot = freeSpot(doc, (from.x + to.x) / 2, (from.y + to.y) / 2);
    const r: Part = { id: freshId("resistor"), type: "resistor", ...spot, rotation: 0, props: { ohms } };
    const near = from.x <= to.x ? (["1", "2"] as const) : (["2", "1"] as const);
    const split: Wire[] = [
      { ...w, to: { part: r.id, pin: near[0] }, bends: [] },
      { ...w, id: freshId("wire"), from: { part: r.id, pin: near[1] }, bends: [] },
    ];
    const next = { ...doc, parts: [...doc.parts, r], wires: doc.wires.flatMap((x) => (x.id === w.id ? split : [x])) };
    if (!checkCircuit(next).some((f) => f.parts.includes(ledId))) return next;
  }
  return null;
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
