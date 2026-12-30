import type { Part, PinRef, ProjectDoc } from "@protolab/shared";
import { coach } from "../circuit/coach";
import { freshId } from "../circuit/fixes";
import { checkCircuit } from "../circuit/rules";
import { buildNetlist, placePin, type Netlist, type PlacedPin } from "../circuit/netlist";
import { newProjectDoc } from "../lib/starter";
import { boardPart, defOf, findDef } from "../parts/registry";
import { addWire, editWire, setProp } from "../workbench/edit";
import { stepsOf, type Goal } from "./labs";
import { need, type Need } from "./wiring";

interface Box { left: number; right: number; top: number; bottom: number }
const boxOf = (p: Part): Box => {
  const b = defOf(p.type).box, c = [[b.x, b.y], [b.x + b.w, b.y + b.h]].map(([x, y]) => placePin(p, { name: "", about: "", x, y }));
  return { left: Math.min(c[0].x, c[1].x), right: Math.max(c[0].x, c[1].x), top: Math.min(c[0].y, c[1].y), bottom: Math.max(c[0].y, c[1].y) };
};
const overlap = (a: Box, b: Box) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
const isBreadboard = (doc: ProjectDoc, id: string) => !!findDef(doc.parts.find((p) => p.id === id)?.type ?? "")?.isBreadboard;
const cell = (x: number, y: number) => `${Math.round(x * 10)},${Math.round(y * 10)}`;

/** Breadboard holes with nothing in them yet, by position. */
function holes(doc: ProjectDoc, net: Netlist) {
  const all = new Map<string, PlacedPin>(), full = new Set<string>();
  for (const p of net.pins) if (isBreadboard(doc, p.ref.part)) all.set(cell(p.x, p.y), p);
  for (const p of net.pins) if (!isBreadboard(doc, p.ref.part) && findDef(doc.parts.find((x) => x.id === p.ref.part)!.type)?.pluggable) full.add(cell(p.x, p.y));
  for (const w of doc.wires) for (const r of [w.from, w.to]) { const p = net.pin(r.part, r.pin); if (p) full.add(cell(p.x, p.y)); }
  return { all, open: (p: PlacedPin) => !full.has(cell(p.x, p.y)) };
}

type Spot = { x: number; y: number };
/** Points along a wire, about a hole apart. */
const along = (a: Spot, b: Spot): Spot[] => { const n = Math.max(1, Math.round(Math.hypot(a.x - b.x, a.y - b.y))); return Array.from({ length: n + 1 }, (_, i) => ({ x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n })); };
const wirePoints = (doc: ProjectDoc, net: Netlist): Spot[] => doc.wires.flatMap((w) => { const all = [net.pin(w.from.part, w.from.pin), ...w.bends, net.pin(w.to.part, w.to.pin)].filter((p) => p !== undefined && p !== null); return all.slice(1).flatMap((p, i) => along(all[i], p)); });

/** How many of the lab's wiring steps hold, or -1 for something dangerous. */
const worth = (doc: ProjectDoc) => (checkCircuit(doc).some((f) => f.severity === "danger") ? -1 : stepsOf(doc).filter((s) => "on" in s.goal && !need(s.goal, doc)).length);
/** How many of the likeliest places to try for a part that goes back between wires that are still there. */
const TRIES = 8;

/** Finds rows for a part where its legs touch only what they should. After a part was deleted, that is where its old wires still end. */
function put(doc: ProjectDoc, n: Extract<Need, { place: string }>): ProjectDoc | null {
  const rest = n.move ? { ...doc, parts: doc.parts.filter((p) => p.id !== n.move) } : doc, net = buildNetlist(rest), def = defOf(n.place), { all, open } = holes(rest, net);
  const old = doc.parts.find((p) => p.id === n.move), id = n.move ?? freshId(n.place);
  const busy = new Set(net.pins.filter((p) => !isBreadboard(rest, p.ref.part)).map((p) => p.strip));
  for (const w of rest.wires) for (const r of [w.from, w.to]) { const p = net.pin(r.part, r.pin); if (p) busy.add(p.strip); }
  const others = rest.parts.filter((p) => !findDef(p.type)?.isBreadboard).map(boxOf), wires = wirePoints(rest, net);
  // A row is left hanging when one wire or one leg waits there alone.
  const onRow = new Map<number, number>(), count = (strip: number, by: number) => onRow.set(strip, (onRow.get(strip) ?? 0) + by);
  for (const p of net.pins) if (!isBreadboard(rest, p.ref.part)) count(p.strip, findDef(rest.parts.find((x) => x.id === p.ref.part)!.type)?.board ? 100 : 1);
  for (const w of rest.wires) for (const r of [w.from, w.to]) { const p = net.pin(r.part, r.pin); if (p && isBreadboard(rest, r.part)) count(p.strip, 1); }
  /** Rows that hold only resistors and wires. A resistor may rejoin those too, as in the pair that lowers Echo's voltage. */
  const plain = (strip: number) => n.place === "resistor" && !net.pins.some((p) => p.strip === strip && !isBreadboard(rest, p.ref.part) && rest.parts.find((x) => x.id === p.ref.part)!.type !== "resistor");
  const target = n.at && net.pins.filter((p) => p.net === n.at!.net), high = def.type === "hc-sr04" || def.type === "potentiometer";
  let best: { part: Part; cost: number } | null = null;
  const fits = new Map<string, { part: Part; cost: number; touching: number }>();
  for (const rotation of def.pins.length === 2 && n.at ? [0, 90, 180, 270] as const : [0] as const) for (const h of all.values()) {
    if (/^[tb][np]/.test(h.ref.pin)) continue;
    const first = placePin({ id, type: n.place, x: 0, y: 0, rotation, props: {} }, def.pins[0]);
    const part: Part = { id, type: n.place, x: h.x - first.x, y: h.y - first.y, rotation, props: { ...def.defaults, ...old?.props, ...n.props } };
    const legs = def.pins.map((d) => { const q = placePin(part, d); return { d, hole: all.get(cell(q.x, q.y)) }; });
    if (legs.some(({ hole }) => !hole || !open(hole) || /^[tb][np]/.test(hole.ref.pin))) continue;
    const together = (a: string, b: string) => def.joined.some((g) => g.includes(a) && g.includes(b));
    if (legs.some((a, i) => legs.some((b, j) => j > i && a.hole!.strip === b.hole!.strip && !together(a.d.name, b.d.name)))) continue;
    if (legs.some(({ d, hole }) => (n.at?.leg === d.name ? hole!.net !== n.at.net : false))) continue;
    const free = legs.filter(({ d }) => n.at?.leg !== d.name).map(({ hole }) => hole!.strip), touching = free.filter((s) => busy.has(s)).length;
    if (touching && (!free.some((s) => onRow.get(s) === 1 || (busy.has(s) && plain(s))) || free.some((s) => (onRow.get(s) ?? 0) >= 100))) continue;
    const box = boxOf(part), covers = wires.filter((w) => w.x > box.left && w.x < box.right && w.y > box.top && w.y < box.bottom).length;
    const near = target ? Math.min(...legs.map(({ hole }) => Math.min(...target.map((t) => Math.hypot(t.x - hole!.x, t.y - hole!.y))))) : 0;
    // New circuits read best from left to right with a little air between parts. Sensors and knobs go at the top, where their bodies have room.
    const upper = /^[a-e]/.test(h.ref.pin), row = h.ref.pin[0], wide = { ...box, left: box.left - 1, right: box.right + 1 };
    const cost = others.reduce((s, o) => s + overlap(box, o) * 40 + overlap(wide, o) * 4, 0) + covers * 20 + near * 3 + (high === upper ? 0 : 25) + (row === (high ? "b" : "g") ? 0 : 2) + (rotation === 0 ? 0 : 6) + Math.abs(h.x - 8) * 0.15;
    if (touching) {
      const key = legs.map(({ hole }) => hole!.strip).join(), was = fits.get(key);
      if (!was || cost < was.cost) fits.set(key, { part, cost, touching });
    } else if (!best || cost < best.cost) best = { part, cost };
  }
  const placed = (part: Part): ProjectDoc => ({ ...doc, parts: n.move ? doc.parts.map((p) => (p.id === n.move ? part : p)) : [...doc.parts, part] });
  let out = best && placed(best.part), top = out ? worth(out) : worth(doc);
  for (const { part } of [...fits.values()].sort((a, b) => b.touching - a.touching || a.cost - b.cost).slice(0, TRIES)) {
    const d = placed(part), w = worth(d);
    if (w > top) [out, top] = [d, w];
  }
  return out;
}

/** Joins two connections with the shortest wire that is easy to reach. */
function link(doc: ProjectDoc, [a, b]: [PinRef, PinRef], instead?: string): ProjectDoc | null {
  const net = buildNetlist(doc), { open } = holes(doc, net), bodies = doc.parts.filter((p) => !findDef(p.type)?.isBreadboard).map(boxOf), board = boardPart(doc)?.id;
  /** Where a wire can touch this connection: an empty hole, or a header pin on a board that isn't pushed in. */
  const spots = (r: PinRef) => {
    const at = net.pin(r.part, r.pin)!, type = doc.parts.find((x) => x.id === r.part)!.type;
    const printed = (pin: string) => { const d = findDef(type)?.pins.find((x) => x.name === pin); return d?.label ?? pin; };
    const free = net.pinsOnNet(at.net).filter((p) => (isBreadboard(doc, p.ref.part) ? open(p) : p.ref.part === board ? /* The Uno's IOREF is 5V too, but the step says 5V. */ (r.part !== board || printed(p.ref.pin) === printed(r.pin)) && !findDef(doc.parts.find((x) => x.id === board)!.type)?.pluggable : false));
    return free.length ? free : [at];
  };
  const hidden = (p: PlacedPin) => (isBreadboard(doc, p.ref.part) && bodies.some((o) => p.x > o.left && p.x < o.right && p.y > o.top && p.y < o.bottom) ? 100 : 0);
  const from = spots(a), to = spots(b), laid = wirePoints(instead ? { ...doc, wires: doc.wires.filter((w) => w.id !== instead) } : doc, net);
  /** How much of a wire here would lie on top of another. Crossing one is fine. */
  const hides = (x: Spot, y: Spot) => Math.max(0, along(x, y).filter((p) => laid.some((q) => Math.abs(p.x - q.x) < 0.6 && Math.abs(p.y - q.y) < 0.6)).length - 1) * 1.5;
  const old = instead ? doc.wires.find((w) => w.id === instead) : undefined;
  if (old) {
    // Only the end on the wrong pin moves. That is the one that isn't on the part's side.
    const mine = net.pin(a.part, a.pin)!.strip, stays = net.pin(old.from.part, old.from.pin)!.strip === mine ? "from" : "to", fixed = net.pin(old[stays].part, old[stays].pin)!;
    const end = to.map((p) => ({ p, d: Math.hypot(p.x - fixed.x, p.y - fixed.y) + hidden(p) + hides(fixed, p) })).sort((x, y) => x.d - y.d)[0].p;
    return editWire(doc, old.id, { [stays === "from" ? "to" : "from"]: end.ref, bends: [], color: "#f5b83d" });
  }
  let best: { x: PlacedPin; y: PlacedPin; d: number } | null = null;
  for (const x of from) for (const y of to) { const d = Math.hypot(x.x - y.x, x.y - y.y) + hidden(x) + hidden(y) + hides(x, y); if (!best || d < best.d) best = { x, y, d }; }
  return best && addWire(doc, best.x.ref, best.y.ref, []);
}

/** Mistakes that have to be put right before anything new is added. */
const FIRST = new Set(["led-reversed", "light-stuck"]);
/** The bench with the next part or wire in place, or null when there is nothing to draw. */
export function show(goal: Goal, doc: ProjectDoc): ProjectDoc | null {
  const board = boardPart(doc);
  if (!board) return null;
  if (!doc.parts.some((p) => findDef(p.type)?.isBreadboard)) {
    const fresh = newProjectDoc(board.type).parts.find((p) => findDef(p.type)?.isBreadboard);
    return fresh ? { ...doc, parts: [fresh, ...doc.parts] } : null;
  }
  const n = "on" in goal ? need(goal, doc) : null, mine = n && draw(doc, n);
  const wrong = coach(doc).find((a) => a.kind === "danger" || FIRST.has(a.rule));
  // A missing wire can be the whole danger. Then the lab's own next step beats general advice.
  if (mine && wrong?.kind === "danger" && worth(mine) >= 0) return mine;
  const move = wrong?.moves.find((m) => m.doc.parts !== doc.parts || m.doc.wires !== doc.wires);
  if (move) return move.doc;
  if (!("run" in goal)) return mine;
  const r = goal.run === "dimmer" && doc.parts.find((p) => p.type === "resistor");
  return r ? setProp(doc, r.id, "ohms", 1000) : null;
}
const draw = (doc: ProjectDoc, n: Need): ProjectDoc | null =>
  "place" in n ? put(doc, n) : "join" in n ? link(doc, n.join, n.instead) : { ...doc, parts: doc.parts.map((p) => (p.id === n.set ? { ...p, props: { ...p.props, ...n.props } } : p)) };
