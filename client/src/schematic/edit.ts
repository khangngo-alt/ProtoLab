import type { PinRef, Place, ProjectDoc } from "@protolab/shared";
import { buildNetlist, type Netlist } from "../circuit/netlist";
import { findDef } from "../parts/registry";
import { addWire } from "../workbench/edit";
import type { Diagram } from "./diagram";
import { symbolOf } from "./symbols";

export interface End { part: string; /** A terminal's `key`. */ key: string }
const pinsOf = (doc: ProjectDoc, e: End) => symbolOf(doc.parts.find((p) => p.id === e.part)!, 0).terminals.find((t) => t.key === e.key)!.pins;

/** Where on the bench a wire to this terminal goes: a free pin, or a free hole beside a leg that is in a breadboard. */
function socket(doc: ProjectDoc, net: Netlist, e: End): PinRef {
  const wired = new Set(doc.wires.flatMap((w) => [w.from, w.to]).map((r) => net.pin(r.part, r.pin)?.index)), holes = new Set(doc.parts.filter((p) => findDef(p.type)?.isBreadboard).map((p) => p.id));
  const mine = pinsOf(doc, e).map((pin) => net.pin(e.part, pin)!), spot = (p: { x: number; y: number }) => `${Math.round(p.x * 10)},${Math.round(p.y * 10)}`;
  // Boards hang over the holes around their pins, so those are out of reach too.
  const covered = (x: number, y: number) => doc.parts.some((p) => { const d = findDef(p.type); if (!d?.board || !d.pluggable || p.rotation) return false; return x > p.x + d.box.x && x < p.x + d.box.x + d.box.w && y > p.y + d.box.y && y < p.y + d.box.y + d.box.h; });
  const legs = new Set(net.pins.filter((p) => !holes.has(p.ref.part)).map(spot));
  for (const m of mine) {
    const free = net.pins.filter((p) => p.strip === m.strip && holes.has(p.ref.part) && !wired.has(p.index) && !legs.has(spot(p)) && !covered(p.x, p.y));
    if (free.length) return free.reduce((a, b) => (Math.hypot(b.x - m.x, b.y - m.y) < Math.hypot(a.x - m.x, a.y - m.y) ? b : a)).ref;
  }
  return (mine.find((p) => !wired.has(p.index)) ?? mine[0]).ref;
}
/** Joins two terminals with one jumper wire on the bench. Gives back the same project if they are joined already. */
export function connect(doc: ProjectDoc, a: End, b: End): ProjectDoc {
  const net = buildNetlist(doc);
  if (net.netOf(a.part, pinsOf(doc, a)[0]) === net.netOf(b.part, pinsOf(doc, b)[0])) return doc;
  return addWire(doc, socket(doc, net, a), socket(doc, net, b), []);
}
/** Takes out the fewest wires that leave this terminal on its own. Null when no wire can do it, because another part's leg is in the same breadboard row. */
export function disconnect(doc: ProjectDoc, e: End): ProjectDoc | null {
  const net = buildNetlist(doc), start = net.pin(e.part, pinsOf(doc, e)[0])!.strip, holes = new Set(doc.parts.filter((p) => findDef(p.type)?.isBreadboard).map((p) => p.id)), own = new Set(pinsOf(doc, e));
  const others = new Set(net.pins.filter((p) => !holes.has(p.ref.part) && !(p.ref.part === e.part && own.has(p.ref.pin))).map((p) => p.strip));
  if (others.has(start)) return null;
  // The fewest wires is a minimum cut: send as much as fits from here to the others, one unit a wire, and cut where it got stuck.
  const edges = doc.wires.map((w) => ({ id: w.id, a: net.pin(w.from.part, w.from.pin)!.strip, b: net.pin(w.to.part, w.to.pin)!.strip, flow: 0 })).filter((x) => x.a !== x.b);
  const reach = () => {
    const came = new Map<number, { from: number; edge: (typeof edges)[number]; way: number } | null>([[start, null]]), queue = [start];
    for (const s of queue) { if (others.has(s)) return { came, end: s }; for (const edge of edges) for (const [from, to, way] of [[edge.a, edge.b, 1], [edge.b, edge.a, -1]]) if (from === s && !came.has(to) && edge.flow * way < 1) { came.set(to, { from, edge, way }); queue.push(to); } }
    return { came, end: null };
  };
  let r = reach();
  while (r.end !== null) { for (let step = r.came.get(r.end); step; step = r.came.get(step.from)) step.edge.flow += step.way; r = reach(); }
  const cut = new Set(edges.filter((x) => r.came.has(x.a) !== r.came.has(x.b)).map((x) => x.id));
  return cut.size ? { ...doc, wires: doc.wires.filter((w) => !cut.has(w.id)) } : doc;
}
/** Writes down where every symbol stands now, so that nothing else moves after an edit. */
export const keepPlaces = (doc: ProjectDoc, g: Diagram): ProjectDoc => ({ ...doc, schematic: Object.fromEntries(g.symbols.map((s) => [s.id, { x: s.x, y: s.y, turn: s.turn }])) });
export const placeSymbol = (doc: ProjectDoc, g: Diagram, id: string, place: Place): ProjectDoc => { const d = keepPlaces(doc, g); return { ...d, schematic: { ...d.schematic, [id]: place } }; };
