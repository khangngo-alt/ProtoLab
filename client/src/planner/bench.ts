import type { Part, PinRef, ProjectDoc } from "@protolab/shared";
import { readRig, type Rig } from "../circuit/hardware";
import type { Netlist } from "../circuit/netlist";
import { analogSpots } from "../circuit/partChecks";
import { checkCircuit } from "../circuit/rules";
import type { Kit } from "../labs/boards";
import type { Goal } from "../labs/labs";
import type { Need } from "../labs/wiring";
import { defOf, findDef } from "../parts/registry";
import { freeSpot } from "../workbench/edit";
import { isReady } from "./ideas";
import { railPin, type Added, type Item, type PinJob, type Wired } from "./recipe";

/** What the general lab goal needs to ask about a bench. */
interface Look { doc: ProjectDoc; net: Netlist; kit: Kit; board: string; at(part: string, pin: string): number; plugged(p: Part): boolean; loose(p: Part): boolean; free(name: string, ok?: (pin: string) => boolean): PinRef; gnd: number }
type Group = Extract<Goal, { on: "group" }>;

/** Reading a bench takes a while, and every step asks about the same one. */
const rigs = new WeakMap<ProjectDoc, { rig: Rig; safe: boolean }>();
const read = (doc: ProjectDoc) => { let r = rigs.get(doc); if (!r) rigs.set(doc, (r = { rig: readRig(doc), safe: !checkCircuit(doc).some((f) => f.severity === "danger") })); return r; };

/** Legs that do the same job, so a part may sit either way round. */
const SWAP: Record<string, [string, string]> = { resistor: ["1", "2"], ldr: ["1", "2"], potentiometer: ["1", "2"], pushbutton: ["1a", "2a"], "buzzer-passive": ["P", "N"], "dc-motor": ["1", "2"] };
/** Other parts that do as well as the one in the recipe. */
const ALSO: Record<string, string[]> = { "buzzer-passive": ["buzzer-active"], oled: ["lcd-i2c", "lcd-1602"], pushbutton: [] };
interface Match { part: Part; swap: boolean }

/** Which part on the bench plays which role in the recipe. A role is missing when no part could be it. */
function match(l: Look, all: Item[]): Map<string, Match> {
  const found = new Map<string, Match>(), wires = all.filter((s): s is Wired => "wire" in s), adds = all.filter((s): s is Added => "add" in s);
  for (const a of adds) {
    const used = new Set([...found.values()].map((m) => m.part.id)), types = [a.add, ...(ALSO[a.add] ?? [])];
    let best: { m: Match; score: number } | null = null;
    for (const part of l.doc.parts) if (types.includes(part.type) && !used.has(part.id)) for (const swap of SWAP[a.add] ? [false, true] : [false]) {
      found.set(a.as, { part, swap });
      const mine = [...wires.filter((w) => w.wire.startsWith(`${a.as}.`) || w.to.startsWith(`${a.as}.`)), ...(a.at ? [{ wire: `${a.as}.${a.leg}`, to: a.at }] : [])], held = mine.filter((w) => joined(l, found, w)).length;
      const like = a.props?.ohms === undefined ? 0 : near(part, a) ? 0.5 : 0;
      // A resistor that is busy elsewhere belongs to another part.
      const other = a.add === "resistor" && !held && !l.loose(part);
      const score = held * 2 + like + (swap ? 0 : 0.1) + (defOf(part.type).pluggable && l.plugged(part) ? 0.2 : 0);
      if (!other && (!best || score > best.score)) best = { m: { part, swap }, score };
    }
    if (best) found.set(a.as, best.m); else found.delete(a.as);
  }
  return found;
}
const near = (p: Part, a: Added) => { const want = Number(a.props!.ohms), has = Number(p.props.ohms); return has >= want * 0.85 && has <= want * (want === 220 ? 5 : 1.15); };
/** The real leg behind "led.A", or undefined while its part isn't there. */
function legOf(l: Look, found: Map<string, Match>, s: string): PinRef | undefined {
  const [id, leg] = s.split("."), m = found.get(id); if (!m) return undefined;
  const swap = SWAP[m.part.type], pin = m.swap && swap?.includes(leg) ? swap[1 - swap.indexOf(leg)] : leg;
  return l.net.pin(m.part.id, pin) ? { part: m.part.id, pin } : undefined;
}
const volts = (k: Kit, pin: string) => (pin === k.board.rails.signal ? k.board.vcc : pin === k.board.rails.five ? 5 : 3.3);
const canDo = (l: Look, pin: string, job: PinJob, exact: string) => {
  const b = l.kit.board, output = !(b.inputOnly ?? []).includes(pin) && !b.analogOnly.includes(pin);
  return { io: output, pwm: pin in b.pwm, analog: b.analog.includes(pin), touch: !!b.touch?.includes(pin), exact: pin === exact }[job];
};
/** The board pin a leg has reached, leaving out power and GND. */
const pinAt = (l: Look, net: number) => l.kit.board.io.find((p) => l.at(l.board, p) === net);

function joined(l: Look, found: Map<string, Match>, w: Pick<Wired, "wire" | "to" | "job">): boolean {
  const leg = legOf(l, found, w.wire); if (!leg) return false;
  const net = l.at(leg.part, leg.pin), own = l.kit.board;
  if (w.to === "GND") return net === l.gnd;
  if (w.to === "V" || w.to === "5V") {
    const p = defOf(found.get(w.wire.split(".")[0])!.part.type).power, rails = [...new Set([own.rails.signal, own.rails.five, "3V3"])].filter((r) => l.net.pin(l.board, r));
    return rails.some((r) => l.at(l.board, r) === net && (p ? volts(l.kit, r) >= p.min && volts(l.kit, r) <= p.max : r === railPin(own, w.to) || volts(l.kit, r) <= own.vcc));
  }
  if (w.to[0] === "@") { const pin = pinAt(l, net); return pin !== undefined && canDo(l, pin, w.job ?? "io", w.to.slice(1)); }
  if (w.job === "analog") { const chip = found.get("chip")?.part.id; return !!chip && analogSpots(l.doc).some((s) => s.ref.part === chip && l.at(chip, s.ref.pin) === net); }
  const to = legOf(l, found, w.to); return !!to && l.at(to.part, to.pin) === net;
}

/** What this step still needs, or null once it holds. */
export function groupNeed(goal: Group, l: Look): Need | null {
  const { rig, safe } = read(l.doc);
  if (safe && isReady(goal.device, rig, goal.idea)) return null;
  const found = match(l, goal.all), taken = new Map<number, string>();
  // Each signal needs a pin to itself, apart from the two that I2C parts share.
  for (const s of goal.all) if ("wire" in s && s.to[0] === "@" && joined(l, found, s)) { const leg = legOf(l, found, s.wire)!, net = l.at(leg.part, leg.pin); if (!taken.has(net)) taken.set(net, s.wire); }
  for (const s of goal.items) {
    if ("add" in s) {
      const def = defOf(s.add), m = found.get(s.as), at = s.at && legOf(l, found, s.at), old = at && { leg: s.leg!, net: l.at(at.part, at.pin) };
      if (!m) return { place: s.add, ...(s.props && { props: s.props }), ...(old && { at: old }), ...(!def.pluggable && { spot: spotFor(l, s) }) };
      if (def.pluggable && defOf(m.part.type).pluggable && !l.plugged(m.part)) return { place: m.part.type, move: m.part.id, ...(old && { at: old }) };
      if (s.props?.ohms !== undefined && !near(m.part, s)) return { set: m.part.id, props: { ohms: s.props.ohms } };
      if (s.props?.ena !== undefined && m.part.props.ena !== s.props.ena) return { set: m.part.id, props: { ena: s.props.ena } };
      if (s.at && !joined(l, found, { wire: `${s.as}.${s.leg}`, to: s.at })) {
        if (!old) return needPart(goal, l, found, s.at.split(".")[0]);
        return l.loose(m.part) ? { place: m.part.type, move: m.part.id, at: old } : { join: [legOf(l, found, `${s.as}.${s.leg}`)!, at!] };
      }
      continue;
    }
    const leg = legOf(l, found, s.wire), net = leg && l.at(leg.part, leg.pin);
    if (joined(l, found, s) && (s.to[0] !== "@" || s.job === "exact" || taken.get(net!) === s.wire)) continue;
    if (!leg) return needPart(goal, l, found, s.wire.split(".")[0]);
    const to = target(l, found, s); if (!to) return needPart(goal, l, found, s.to.split(".")[0]);
    const wrong = instead(l, leg);
    return { join: [leg, to], ...(wrong && { instead: wrong }) };
  }
  return null;
}
/** The step's wire can't go in before the part it belongs to. */
function needPart(goal: Group, l: Look, found: Map<string, Match>, id: string): Need {
  const a = goal.all.find((s): s is Added => "add" in s && s.as === id)!, at = a.at && legOf(l, found, a.at);
  if (a.at && !at) return needPart(goal, l, found, a.at.split(".")[0]);
  return { place: a.add, ...(a.props && { props: a.props }), ...(at && { at: { leg: a.leg!, net: l.at(at.part, at.pin) } }), ...(!defOf(a.add).pluggable && { spot: spotFor(l, a) }) };
}
function target(l: Look, found: Map<string, Match>, s: Wired): PinRef | undefined {
  const rail = railPin(l.kit.board, s.to); if (rail) return { part: l.board, pin: rail };
  // On a board that can't do this at all, there is no better pin to offer.
  if (s.to[0] === "@") return s.job === "exact" || (s.job === "touch" && !l.kit.board.touch) ? { part: l.board, pin: s.to.slice(1) } : l.free(s.to.slice(1), (p) => canDo(l, p, s.job ?? "io", s.to.slice(1)));
  if (s.job === "analog") { const chip = found.get("chip")?.part.id, open = analogSpots(l.doc).find((x) => x.ref.part === chip && !l.doc.wires.some((w) => [w.from, w.to].some((r) => l.net.pin(r.part, r.pin)?.net === l.at(x.ref.part, x.ref.pin)))); return open?.ref ?? legOf(l, found, s.to); }
  return legOf(l, found, s.to);
}
/** A wire that takes this leg straight to the wrong place on the board. It gets moved, because a second wire would join the two places. */
function instead(l: Look, leg: PinRef): string | undefined {
  // A driver's GND has the battery's wire as well, and that one stays.
  const strip = l.net.pin(leg.part, leg.pin)!.strip, onBoard = new Set(l.net.pins.filter((p) => p.ref.part === l.board).map((p) => p.strip)), stripOf = (r: PinRef) => l.net.pin(r.part, r.pin)?.strip;
  return l.doc.wires.find((w) => ([[w.from, w.to], [w.to, w.from]] as const).some(([x, y]) => stripOf(x) === strip && onBoard.has(stripOf(y)!)))?.id;
}
/** Where a part that doesn't plug in stands: its place in the recipe, or anywhere free if something is there. */
function spotFor(l: Look, a: Added): [number, number] {
  const edge = l.kit.plugged ? (l.doc.parts.find((p) => findDef(p.type)?.isBreadboard)?.y ?? 0) : 0, [x, y] = a.spot ?? [0, 0], box = defOf(a.add).box, mine = { l: x + box.x, r: x + box.x + box.w, t: y + edge + box.y, b: y + edge + box.y + box.h };
  const hit = l.doc.parts.some((p) => { const o = defOf(p.type).box; return p.rotation === 0 && mine.l < p.x + o.x + o.w && mine.r > p.x + o.x && mine.t < p.y + o.y + o.h && mine.b > p.y + o.y; });
  if (a.spot && !hit) return [x, y + edge];
  const f = freeSpot(l.doc, a.add); return [f.x, f.y];
}
