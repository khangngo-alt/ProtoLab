import type { Board } from "../parts/types";
import type { CodeFile, PinRef, ProjectDoc, Wire } from "@protolab/shared";
import { LED_MAX_A } from "../parts/led";
import { baseOhms } from "../parts/transistor";
import { buckVolts, minusOf, SUPPLIES } from "../parts/power";
import { boardPart, boardSpec, defOf, findDef, isSmall } from "../parts/registry";
import { formatOhms } from "../parts/resistor";
import { codePins, pinsOf } from "./codePins";
import { addWire, colorName, editWire, hitTest, removeItems, setProp } from "../workbench/edit";
import { bridgeResistor, insertResistor, protectLegs } from "./fixes";
import { firstFile } from "../lib/starter";
import { POSITION } from "../parts/pi4";
import { mcpWanted, MCP_LEGS, mixedUp } from "./piChecks";
import { analogOn, analogSpots, isJoined, pinBehind, pinOn } from "./partChecks";
import { isRail, pinLabel, specOf } from "./board";
import { LIT_A, pinsFeeling } from "./hardware";
import { busOf } from "./screenChecks";
import { baseResistor } from "./transistorChecks";
import { buildNetlist, type Netlist, type PlacedPin } from "./netlist";
import { checkCircuit, sourceName, tryPins, type Finding, type Trial } from "./rules";

/** A correction the solver has already proved. `doc` is the project after making it. */
export interface Move { label: string; doc: ProjectDoc }
export type Topic = "loop" | "rows" | "gap" | "rails" | "ohms" | "polarity" | "short" | "button" | "code" | "pin" | "supply" | "ground" | "divider" | "switch" | "capacitor" | "common" | "buzzer" | "power" | "motor" | "sonar" | "driver" | "i2c" | "address" | "lcd" | "contrast" | "levels" | "touch" | "esp" | "adc" | "pinout" | "python" | "transistor" | "stepper";
export interface Advice {
  /** Changes when the advice does. */
  id: string;
  /** What the student is trying to get working. Stays the same across attempts. */
  goal: string;
  kind: "danger" | "mistake" | "next";
  rule: string;
  title: string;
  message: string;
  /** Something they got right, checked against the corrected circuit. */
  praise?: string;
  measured?: string;
  volts?: number;
  topic: Topic;
  parts: string[];
  wires: string[];
  moves: Move[];
}

type Change =
  | { type: "wire"; wire: Wire; from: PlacedPin; to: PlacedPin; rows: number }
  | { type: "part"; part: string; dx: number; turn: boolean; along: boolean }
  | { type: "add"; from: PlacedPin; to: PlacedPin }
  | { type: "remove"; wire: Wire };
interface Candidate { doc: ProjectDoc; cost: number; change: Change }

const REACH = 4;
const COUNT = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight"];
const MILD = new Set<Finding["rule"]>(["led-reversed", "buzzer-reversed", "common-wrong", "light-stuck", "part-undervolt", "ground-apart", "echo-swapped", "jumper-on", "motor-on-board", "i2c-swapped", "i2c-pins", "i2c-address", "i2c-shared", "i2c-busy", "lcd-rw", "lcd-contrast", "lcd-pins", "lcd-println", "signal-weak", "no-analog", "pin-numbering", "mcp-wires", "mcp-power", "wrong-python", "vin-low", "npn-legs", "base-weak", "buck-low", "stepper-order"]);
/** Unfinished rather than wrong. */
const UNFINISHED = new Set<Finding["rule"]>(["knob-middle", "knob-end", "switch-middle", "common-open", "part-unpowered", "i2c-open", "stepper-red"]);
const isDanger = (f: Finding) => !MILD.has(f.rule) && !UNFINISHED.has(f.rule);

interface State {
  doc: ProjectDoc; net: Netlist; findings: Finding[];
  /** Goals that are met: led:ID, btn:ID, row:ID, code:ID. */
  ok: Set<string>;
  amps: Map<string, number>;
  /** Board pins that can light each LED or feel each button. */
  drivers: Map<string, Set<string>>;
  /** Parts carrying current when each LED is lit. */
  path: Map<string, Set<string>>;
}

function evaluate(doc: ProjectDoc): State {
  const net = buildNetlist(doc);
  const trials = tryPins(doc, {}, net);
  const s: State = { doc, net, findings: checkCircuit(doc, {}, net, trials), ok: new Set(), amps: new Map(), drivers: new Map(), path: new Map() };
  const buttons = doc.parts.filter((p) => p.type === "pushbutton");
  const all = buttons.length ? [...trials, ...tryPins(doc, Object.fromEntries(buttons.map((b) => [b.id, { pressed: true }])), net)] : trials;
  const board = boardPart(doc);
  const pins = pinsOf(doc), { nameOf } = specOf(doc);

  for (const t of all) t.solution.elements.forEach((e, k) => {
    if (e.el.kind !== "D") return;
    const a = t.solution.amps[k];
    if (a > (s.amps.get(e.part) ?? 0)) {
      s.amps.set(e.part, a);
      s.path.set(e.part, new Set(t.solution.elements.filter((x, i) => x.el.kind !== "V" && Math.abs(t.solution.amps[i]) > a / 2).map((x) => x.part)));
    }
    if (a > LIT_A) s.drivers.set(e.part, (s.drivers.get(e.part) ?? new Set()).add(t.pin?.name ?? "supply"));
  });

  for (const p of doc.parts) {
    if (p.type === "led") {
      const amps = s.amps.get(p.id) ?? 0, by = s.drivers.get(p.id);
      if (amps > LIT_A && amps <= LED_MAX_A) s.ok.add(`led:${p.id}`);
      if (by && (by.has("supply") || !pins?.known || !pins.outputs.length || pins.outputs.some((n) => by.has(nameOf(n))))) s.ok.add(`code:${p.id}`);
    }
    if (p.type === "led" || p.type === "resistor") {
      const [a, b] = defOf(p.type).pins.map((x) => net.netOf(p.id, x.name));
      if (a !== b) s.ok.add(`row:${p.id}`);
    }
    if (p.type === "pushbutton" && board) {
      const felt = new Set(pinsFeeling(doc, net, board.id, p.id).map((f) => f.name));
      const hold = { [p.id]: { pressed: true } };
      if (felt.size) {
        s.ok.add(`btn:${p.id}`); s.drivers.set(p.id, felt);
        if (!pins?.known || !pins.inputs.length || pins.inputs.some((n) => felt.has(nameOf(n)))) s.ok.add(`code:${p.id}`);
      } else {
        const on = tryPins(doc, hold, net), flows = (t: Trial) => t.solution.elements.flatMap((e, k) => (e.el.kind === "V" || (e.el.kind === "R" && e.el.leak) || e.part === p.id ? [] : [t.solution.amps[k]]));
        const off = trials.map(flows), held = on.map(flows);
        if (off.some((a, i) => a.some((x, k) => Math.abs(x - (held[i]?.[k] ?? 0)) > LIT_A))) { s.ok.add(`btn:${p.id}`); s.ok.add(`code:${p.id}`); }
      }
    }
  }
  return s;
}

// ---- describing places the way a person would ----

const hole = (pin: PlacedPin) => { const m = /^([a-j])(\d+)$/.exec(pin.ref.pin); return m && { row: Number(m[2]), upper: m[1] <= "e" }; };
const rail = (pin: PlacedPin) => { const m = /^([tb])([np])\d+$/.exec(pin.ref.pin); return m && { side: m[1] === "t" ? "top" : "bottom", sign: m[2] === "p" ? "+" : "-" }; };
const place = (pin: PlacedPin): string => { const h = hole(pin), r = rail(pin); return h ? `row ${h.row}` : r ? `the ${r.side} ${r.sign} rail` : /^[+-]$/.test(pin.ref.pin) ? `the ${pin.ref.pin} terminal` : pinLabel(pin.ref.pin); };
const typeOf = (doc: ProjectDoc, id: string) => doc.parts.find((p) => p.id === id)?.type ?? "";
const partName = (doc: ProjectDoc, id: string) => { const t = doc.parts.find((p) => p.id === id)?.type; const d = findDef(t ?? ""); return d?.spoken ?? (d?.name ?? "part").toLowerCase(); };
function legName(doc: ProjectDoc, pin: PlacedPin) {
  const part = partName(doc, pin.ref.part);
  return part === "LED" ? `the LED's ${pin.ref.pin === "A" ? "long" : "short"} leg` : part === "button" ? `the button's ${(pin.def.label ?? "").toLowerCase()}` : `the ${part}`;
}
/** The part leg a student would recognise on this net, preferring `near`. */
function legOn(s: State, net: number, near?: string): string | null {
  const legs = s.net.pinsOnNet(net).filter((p) => isSmall(typeOf(s.doc, p.ref.part)));
  const leg = legs.find((l) => l.ref.part === near) ?? legs[0];
  return leg ? legName(s.doc, leg) : null;
}
const wireName = (w: Wire) => [colorName(w.color), "wire"].filter(Boolean).join(" ");
const rows = (n: number) => `${COUNT[Math.abs(n)] ?? Math.abs(n)} row${Math.abs(n) === 1 ? "" : "s"}`;
const upperFirst = (t: string) => t[0].toUpperCase() + t.slice(1);

// ---- possible corrections, nearest first ----

function* wireMoves(s: State): Generator<Candidate> {
  const taken = new Set(s.doc.wires.flatMap((w) => [w.from, w.to]).map((r) => `${r.part}/${r.pin}`));
  const free = (p: PlacedPin) => { const h = !taken.has(`${p.ref.part}/${p.ref.pin}`) && hitTest(s.doc, s.net, p.x, p.y); return !!h && h.kind === "pin" && h.pin === p; };
  const spec = specOf(s.doc), outputs = pinsOf(s.doc)?.outputs.map(spec.nameOf) ?? [];
  for (const w of s.doc.wires) for (const end of ["from", "to"] as const) {
    const from = s.net.pin(w[end].part, w[end].pin);
    if (!from) continue;
    const best = new Map<number, { pin: PlacedPin; cost: number; rows: number }>();
    const here = hole(from), hereRail = rail(from);
    const onBoard = !here && !hereRail;
    for (const p of s.net.pins) {
      if (p.ref.part !== from.ref.part || p.net === from.net) continue;
      let cost: number, shift = 0;
      const h = hole(p), r = rail(p), d = Math.hypot(p.x - from.x, p.y - from.y);
      if (onBoard) {
        if (spec.io.includes(p.ref.pin) && !outputs.includes(p.ref.pin) && d > 1.1) continue;
        if (!spec.io.includes(p.ref.pin) && !p.ref.pin.startsWith("GND") && p.ref.pin !== spec.rails.signal) continue;
        cost = d <= 2.5 ? d : outputs.includes(p.ref.pin) || p.ref.pin.startsWith("GND") ? 3 : 99;
      } else if (here && h) {
        shift = h.row - here.row;
        cost = here.upper === h.upper ? Math.abs(shift) : shift === 0 ? 2 : 99;
      } else if (hereRail && r) cost = r.side === hereRail.side ? 1 : 2;
      else cost = d <= 2.1 ? d + 1 : 99;
      if (cost > REACH || (best.get(p.net)?.cost ?? 99) < cost) continue;
      const near = best.get(p.net);
      const same = p.ref.pin[0] === from.ref.pin[0];
      if (near && near.cost === cost && !(same || Math.hypot(near.pin.x - from.x, near.pin.y - from.y) > d)) continue;
      if (free(p)) best.set(p.net, { pin: p, cost, rows: shift });
    }
    for (const b of best.values()) yield { doc: editWire(s.doc, w.id, { [end]: b.pin.ref }), cost: b.cost, change: { type: "wire", wire: w, from, to: b.pin, rows: b.rows } };
  }
}

function* partMoves(s: State): Generator<Candidate> {
  const blocked = (doc: ProjectDoc, id: string) => {
    const pins = buildNetlist(doc).pins, mine = pins.filter((p) => p.ref.part === id);
    return pins.some((p) => p.ref.part !== id && !findDef(doc.parts.find((x) => x.id === p.ref.part)!.type)?.isBreadboard && mine.some((m) => Math.hypot(m.x - p.x, m.y - p.y) < 0.5));
  };
  for (const part of s.doc.parts) {
    const def = findDef(part.type);
    if (!def || !isSmall(part.type)) continue;
    const set = (change: Partial<typeof part>) => ({ ...s.doc, parts: s.doc.parts.map((p) => (p.id === part.id ? { ...p, ...change } : p)) });
    if (part.type === "led") {
      // Half a turn, then slid along so the same two holes are used.
      const back = { 0: [1, 0], 90: [0, 1], 180: [-1, 0], 270: [0, -1] }[part.rotation];
      yield { doc: set({ rotation: ((part.rotation + 180) % 360) as typeof part.rotation, x: part.x + back[0], y: part.y + back[1] }), cost: 1.5, change: { type: "part", part: part.id, dx: 0, turn: true, along: false } };
    }
    if (part.type === "resistor" && !s.ok.has(`row:${part.id}`)) for (const rotation of [0, 180] as const) {
      const doc = set({ rotation });
      if (!blocked(doc, part.id)) yield { doc, cost: rotation ? 2 : 1.5, change: { type: "part", part: part.id, dx: 0, turn: true, along: false } };
    }
    for (const dx of [-1, 1, -2, 2, -3, 3]) {
      const doc = set({ x: part.x + dx });
      if (blocked(doc, part.id)) continue;
      yield { doc, cost: Math.abs(dx) + 0.5, change: { type: "part", part: part.id, dx, turn: false, along: false } };
      // The same shift, bringing along the wires that serve only this part's legs.
      const nets = def.pins.map((p) => s.net.netOf(part.id, p.name));
      const own = new Set(nets.filter((n) => s.net.pinsOnNet(n).every((p) => p.ref.part === part.id || !findDef(s.doc.parts.find((x) => x.id === p.ref.part)!.type)?.pluggable)));
      const slide = (r: PinRef): PinRef => {
        const pin = s.net.pin(r.part, r.pin), h = pin && own.has(pin.net) ? hole(pin) : null;
        return h && s.net.pin(r.part, `${r.pin[0]}${h.row + dx}`) ? { part: r.part, pin: `${r.pin[0]}${h.row + dx}` } : r;
      };
      const wires = doc.wires.map((w) => ({ ...w, from: slide(w.from), to: slide(w.to) }));
      if (JSON.stringify(wires) !== JSON.stringify(doc.wires)) yield { doc: { ...doc, wires }, cost: Math.abs(dx) + 1, change: { type: "part", part: part.id, dx, turn: false, along: true } };
    }
  }
}

function* newWires(s: State, target: string): Generator<Candidate> {
  const board = boardPart(s.doc), spec = specOf(s.doc);
  // Every net reachable from this part through other small parts: the chain the student is building.
  const chain = new Set<number>(defOf(s.doc.parts.find((p) => p.id === target)!.type).pins.map((p) => s.net.netOf(target, p.name)));
  for (const n of chain) for (const p of s.net.pinsOnNet(n)) {
    const def = findDef(typeOf(s.doc, p.ref.part));
    if (def && isSmall(def.type)) for (const q of def.pins) chain.add(s.net.netOf(p.ref.part, q.name));
  }
  const taken = new Set(s.doc.wires.flatMap((w) => [w.from, w.to]).map((r) => `${r.part}/${r.pin}`));
  const pins = pinsOf(s.doc);
  // The board's pins, plus either terminal of any battery or bench supply already powering this chain.
  const goals: { refs: PinRef[]; railOnly?: boolean }[] = board
    ? [["GND3", "GND1", "GND2", "GND4", "GND5", "GND6", "GND7", "GND8"], [spec.rails.signal], ...(pins?.known ? pins.outputs.map((n) => [spec.nameOf(n)]) : [])].map((names) => ({ refs: names.filter((pin) => s.net.pin(board.id, pin)).map((pin) => ({ part: board.id, pin })), railOnly: names[0] === spec.rails.signal })).filter((g) => g.refs.length) : [];
  for (const p of s.doc.parts) if (SUPPLIES.includes(p.type) && (!board || [...chain].some((n) => s.net.pinsOnNet(n).some((q) => q.ref.part === p.id)))) goals.push({ refs: [{ part: p.id, pin: "+" }] }, { refs: [{ part: p.id, pin: "-" }] });
  for (const n of chain) {
    const on = s.net.pinsOnNet(n);
    const usable = on.filter((p) => hole(p) || rail(p)).filter((p) => { const h = hitTest(s.doc, s.net, p.x, p.y); return !taken.has(`${p.ref.part}/${p.ref.pin}`) && h?.kind === "pin" && h.pin === p; });
    const leg = on.find((p) => isSmall(typeOf(s.doc, p.ref.part)));
    const from = usable.find(rail) ?? usable[0] ?? leg;
    if (!from) continue;
    for (const { refs, railOnly } of goals) {
      const free = refs.map((x) => s.net.pin(x.part, x.pin)!);
      // Several wires can share a terminal, so a used one is still an option.
      const to = free.find((p) => !taken.has(`${p.ref.part}/${p.ref.pin}`)) ?? (/^[+-]$/.test(refs[0].pin) ? free[0] : undefined);
      if (!to || to.net === n) continue;
      if (railOnly && !rail(from)) continue;
      yield { doc: addWire(s.doc, from.ref, to.ref, []), cost: REACH + 1 + Math.hypot(from.x - to.x, from.y - to.y) / 100, change: { type: "add", from, to } };
    }
  }
}

const findingKey = (f: Finding) => `${f.rule}:${f.parts}`;

/** Candidates that reach the goal, disturb nothing that works, and introduce no new warning. */
function search(s: State, wins: (after: State) => boolean, options: Iterable<Candidate>): { c: Candidate; after: State; cost: number }[] {
  const before = new Set(s.findings.map(findingKey));
  const list = [...options].sort((a, b) => a.cost - b.cost);
  const good: { c: Candidate; after: State; cost: number }[] = [];
  for (const c of list) {
    if (good.length && c.cost > good[0].cost + 0.01) break;
    const after = evaluate(c.doc);
    if (!wins(after) || [...s.ok].some((g) => !after.ok.has(g)) || after.findings.some((f) => !before.has(findingKey(f)))) continue;
    // Reaching the goal through a pin the sketch never uses is only half an answer.
    const lost = [...after.ok].filter((g) => /^(led|btn):/.test(g) && !after.ok.has(g.replace(/^\w+/, "code"))).length;
    good.push({ c, after, cost: c.cost + lost });
    good.sort((a, b) => a.cost - b.cost);
  }
  return good.filter((g) => g.cost <= good[0].cost + 0.01).slice(0, 2);
}

function praise(s: State, best: { c: Candidate; after: State }, target: string): string | undefined {
  const touched = best.c.change.type === "part" ? best.c.change.part : null;
  const right = [...(best.after.path.get(target) ?? [])].filter((id) => id !== touched && id !== target && s.doc.parts.some((p) => p.id === id && !boardSpec(p.type)));
  if (right.length) return `The ${partName(s.doc, right[0])} is in the right spot.`;
  return s.doc.parts.some((p) => p.id === target && p.type === "led") && touched !== target ? "The LED is the right way round." : undefined;
}

function explainMove(s: State, c: Candidate, after: State, target: string): Pick<Advice, "title" | "message" | "topic" | "wires" | "parts"> {
  const what = partName(s.doc, target);
  const stuck = what === "button" ? "so pressing it changes nothing" : "so current can't get through the LED";
  const ch = c.change;
  if (ch.type === "wire") {
    const name = wireName(ch.wire), a = place(ch.from), b = place(ch.to), leg = legOn(s, ch.to.net, target);
    const base = { parts: [], wires: [ch.wire.id] };
    if (hole(ch.from) && hole(ch.to)) {
      if (what === "button") return { ...base, topic: "button", title: "Both wires are on the same side of the button", message: `The two legs in row ${hole(ch.from)!.row} are always joined inside the button, so pressing it changes nothing. Put one of the wires on the other side, in ${b}.` };
      if (ch.rows === 0) return { ...base, topic: "gap", title: `Your ${name} is on the wrong side of the gap`, message: `It's in the right row number, ${hole(ch.from)!.row}, but the gap down the middle cuts every row in two. ${upperFirst(leg ?? "the part")} is on the other half, ${stuck}.` };
      return { ...base, topic: "rows", title: `Your ${name} is ${rows(ch.rows)} off`, message: `It's in ${a}, but ${leg ?? "the next part"} is in ${b}. Those rows aren't connected, ${stuck}.` };
    }
    if (!hole(ch.from) && !rail(ch.from)) return { ...base, topic: "pin", title: `Your ${name} is in ${a}, not ${b}`, message: b === "GND" ? `Current has to end up back at GND to flow at all, and ${a} isn't a way back. They're close together, so it's an easy one to miscount.` : `${upperFirst(b)} is the one that switches this circuit. Count along the header again.` };
    return { ...base, topic: "rails", title: `Your ${name} is in the wrong place`, message: `It's in ${a}, but ${b} is the one that completes this circuit.` };
  }
  if (ch.type === "part") {
    const part = partName(s.doc, ch.part), base = { parts: [ch.part], wires: [] };
    if (ch.turn && part === "LED") return { ...base, topic: "polarity", title: "Your LED is in backwards", message: "Current only goes in at the long leg and out at the short one, and yours are swapped. Nothing broke. It just can't light this way round." };
    const legs = defOf(s.doc.parts.find((p) => p.id === ch.part)!.type).pins.map((p) => after.net.pin(ch.part, p.name)!);
    const holes = legs.map((l) => after.net.pinsOnNet(l.net).find((p) => hole(p))).filter((p) => !!p).map((p) => place(p));
    return { ...base, topic: "rows", title: `Your ${part} is ${rows(ch.dx)} off`, message: `Its legs need to share rows with the parts on either side. Slide it ${rows(ch.dx)} to the ${ch.dx < 0 ? "left" : "right"}, into ${holes.slice(0, 2).join(" and ")}${ch.along ? ", and bring its wire along" : ""}.` };
  }
  const { from, to } = ch as Extract<Change, { type: "add" }>;
  const r = rail(from), leg = legOn(s, from.net, target), b = place(to);
  if (r) return { parts: [], wires: [], topic: "rails", title: `Nothing is feeding ${place(from)} yet`, message: `Your circuit relies on that rail, but a rail is just a row of joined holes. It isn't connected to anything until you wire it. Run a wire from the ${r.sign} rail to ${b}.` };
  return b === "GND" || to.ref.pin === "-"
    ? { parts: [], wires: [], topic: "loop", title: `Almost there. It needs a way back to ${b}`, message: `Current needs a complete loop. Run a wire from ${hole(from) ? `${place(from)}, where ${leg} is,` : leg} to ${b}.` }
    : { parts: [], wires: [], topic: "loop", title: `Almost there. Nothing is feeding the ${what} yet`, message: `Run a wire from ${b} to ${hole(from) ? `${place(from)}, where ${leg} is` : leg}.` };
}
const moveLabel = (ch: Change) => (ch.type === "add" ? "Add it for me" : ch.type === "remove" ? "Take it out for me" : ch.type === "part" && ch.turn ? (ch.dx ? "Move it for me" : "Flip it for me") : "Move it for me");
const labelled = (found: { c: Candidate }[]): Move[] => found.map(({ c }, i) => ({ doc: c.doc, label: found.length === 1 ? moveLabel(c.change) : c.change.type === "wire" ? `Move the ${i && wireName(c.change.wire) === "wire" ? "other wire" : wireName(c.change.wire)} to ${place(c.change.to)}` : moveLabel(c.change) }));

/** Rewrites a pin number where the sketch sets it. Null unless a recompile confirms the switch. */
function changeCodePin({ language, content: code }: CodeFile, { chip }: Board, from: number, to: number): string | null {
  const done = (content: string) => { const p = codePins({ language, content }, chip); return !!p && ![...p.outputs, ...p.inputs].includes(from) && [...p.outputs, ...p.inputs].includes(to); };
  if (language === "python") {
    if (chip === "bcm2711") {
      // RPi.GPIO names the pin again in every call. With GPIO.BOARD, the code has positions on the header instead.
      const byHeader = codePins({ language, content: code }, chip)?.counting === "BOARD", [a, b] = byHeader ? [POSITION[from], POSITION[to]] : [from, to];
      const calls = code.replace(new RegExp(`(\\bGPIO\\.\\w+\\(\\s*)${a}\\b`, "g"), `$1${b}`);
      if (done(calls)) return calls;
      for (const m of calls.matchAll(new RegExp(`(?<![\\w.])${a}\\b(?!\\.\\d)`, "g"))) { const next = calls.slice(0, m.index) + b + calls.slice(m.index + m[0].length); if (done(next)) return next; }
      return null;
    }
    if (from === 25 && chip === "rp2040") { const next = code.replace(/(\bPin\s*\(\s*)(["'])LED\2/g, `$1${to}`); if (next !== code && done(next)) return next; }
    for (const m of code.matchAll(new RegExp(`(\\bPin\\s*\\(\\s*|\\b\\w+\\s*=\\s*)${from}\\b(?!\\s*[-+*/.])`, "g"))) {
      const next = code.slice(0, m.index) + m[1] + to + code.slice(m.index + m[0].length);
      if (done(next)) return next;
    }
    return null;
  }
  const text = String(chip === "avr" && to > 13 ? `A${to - 14}` : to);
  const calls = code.replace(new RegExp(`\\b((?:pinMode|digitalWrite|analogWrite|digitalRead|touchRead|ledcAttach|ledcWrite)\\s*\\(\\s*)${from}\\b`, "g"), `$1${text}`);
  if (done(calls)) return calls;
  for (const m of calls.matchAll(new RegExp(`(\\b\\w+\\s*=\\s*|#define\\s+\\w+\\s+)${from}\\b(?!\\s*[-+*/.])`, "g"))) {
    const next = calls.slice(0, m.index) + m[1] + text + calls.slice(m.index + m[0].length);
    if (done(next)) return next;
  }
  return null;
}

/** An open breadboard hole beside this leg, or the leg itself. */
function freeHole(s: State, part: string, pin: string): PinRef {
  const taken = new Set(s.doc.wires.flatMap((w) => [w.from, w.to]).map((r) => `${r.part}/${r.pin}`));
  const open = s.net.pinsOnNet(s.net.netOf(part, pin)).find((p) => { if (!hole(p) || taken.has(`${p.ref.part}/${p.ref.pin}`)) return false; const h = hitTest(s.doc, s.net, p.x, p.y); return h?.kind === "pin" && h.pin === p; });
  return open?.ref ?? { part, pin };
}
/** A board on a breadboard covers its own pins, so new wires to them go in a free hole of the same row. */
function seat(s: State, next: ProjectDoc): ProjectDoc {
  const board = boardPart(next), net = buildNetlist(next);
  if (!board) return next;
  const old = new Set(s.doc.wires.flatMap((w) => [`${w.id} from ${w.from.part}.${w.from.pin}`, `${w.id} to ${w.to.part}.${w.to.pin}`]));
  const taken = new Set(next.wires.flatMap((w) => [w.from, w.to]).map((r) => `${r.part}/${r.pin}`));
  const place = (w: Wire, end: "from" | "to"): PinRef => {
    const ref = w[end];
    if (ref.part !== board.id || old.has(`${w.id} ${end} ${ref.part}.${ref.pin}`)) return ref;
    // A board joins its GND pins inside, so several rows can match. The closest is the one meant.
    const pin = net.pin(ref.part, ref.pin)!, away = (p: PlacedPin) => Math.hypot(p.x - pin.x, p.y - pin.y);
    const open = net.pins.filter((p) => { if (!hole(p) || !net.touches(p.ref, board.id, ref.pin) || taken.has(`${p.ref.part}/${p.ref.pin}`)) return false; const h = hitTest(next, net, p.x, p.y); return h?.kind === "pin" && h.pin === p; }).sort((a, b) => away(a) - away(b))[0];
    if (!open) return ref;
    taken.add(`${open.ref.part}/${open.ref.pin}`); return open.ref;
  };
  return { ...next, wires: next.wires.map((w) => { const from = place(w, "from"), to = place(w, "to"); return from === w.from && to === w.to ? w : { ...w, from, to }; }) };
}
/** A part turned end for end, using the same holes. Its first leg lands where its opposite one was. */
function turnAround(s: State, id: string, opposite?: string): ProjectDoc {
  const legs = defOf(typeOf(s.doc, id)).pins, far = s.net.pin(id, opposite ?? legs[legs.length - 1].name)!;
  return { ...s.doc, parts: s.doc.parts.map((p) => (p.id === id ? { ...p, x: far.x, y: far.y, rotation: ((p.rotation + 180) % 360) as typeof p.rotation } : p)) };
}

// ---- the advice itself ----

/** Ways to keep 5V away from a 3.3V pin. Each is offered only if it settles the danger and starts no new trouble. */
function tame(s: State, f: Finding): Move[] {
  const board = boardPart(s.doc)!.id, { rails } = specOf(s.doc), id = f.parts[0], type = id ? typeOf(s.doc, id) : "", before = new Set(s.findings.map(findingKey));
  const works = (doc: ProjectDoc | null): doc is ProjectDoc => { if (!doc) return false; const a = evaluate(doc); return a.findings.every((x) => findingKey(x) !== findingKey(f) && before.has(findingKey(x))) && [...s.ok].every((g) => a.ok.has(g)); };
  const at = (ref: PinRef) => s.net.pin(ref.part, ref.pin)?.net, five = s.net.netOf(board, rails.five), names = f.pins ?? [];
  // The nearest GND, so the new wire doesn't cross the board.
  const ground = (name: string): PinRef => { const p = s.net.pin(board, name)!, away = (q: { x: number; y: number }) => Math.hypot(q.x - p.x, q.y - p.y); return s.net.pins.filter((q) => q.ref.part === board && q.ref.pin.startsWith("GND")).sort((a, b) => away(a) - away(b))[0].ref; };
  if (type === "lcd-i2c") {
    let doc: ProjectDoc | null = s.doc;
    for (const pin of names) doc = doc && bridgeResistor(doc, { part: board, pin }, ground(pin), 10_000);
    return works(doc) ? [{ label: `Add ${names.length > 1 ? "the two resistors" : "a 10 kΩ resistor"}`, doc }] : [];
  }
  if (["hc-sr04", "pir"].includes(type)) {
    if (names.length !== 1) return [];
    const ends = (d: ProjectDoc) => bridgeResistor(d, { part: board, pin: names[0] }, ground(names[0]), 2000);
    const split = insertResistor(s.doc, id, 1000, [type === "pir" ? "OUT" : "ECHO"], (d) => works(ends(d)));
    return split ? [{ label: "Add the two resistors", doc: ends(split)! }] : [];
  }
  // The supply wire moves to the lower voltage, at the board if nothing else needs 5V there, or else at the part's own wire.
  const mine = new Set(id ? defOf(type).pins.map((p) => s.net.netOf(id, p.name)) : names.map((pin) => s.net.netOf(board, pin)));
  const ends = s.doc.wires.flatMap((w) => (["from", "to"] as const).filter((e) => at(w[e]) === five).map((e) => ({ w, e, near: mine.has(at(w[e === "from" ? "to" : "from"])!) })));
  for (const { w, e } of ends.sort((a, b) => Number(s.net.touches(b.w[b.e], board, rails.five)) - Number(s.net.touches(a.w[a.e], board, rails.five)) || Number(b.near) - Number(a.near))) {
    const doc = editWire(s.doc, w.id, { [e]: { part: board, pin: rails.signal } });
    if (works(doc)) return [{ label: `Move it to ${pinLabel(rails.signal)}`, doc }];
  }
  return [];
}

/** Moves everything on one of an ESP32's pins to a pin that can do the job, in the wiring and the code. */
function repin(s: State, f: Finding, touch = false): Move[] {
  const board = boardPart(s.doc)!.id, spec = specOf(s.doc), [from] = f.pins ?? [], before = new Set(s.findings.map(findingKey)), uses = pinsOf(s.doc);
  if (!from || !spec.touch) return [];
  for (const n of touch ? [4, 13, 14, 27, 32, 33] : [23, 19, 18, 4, 16, 17, 14, 27, 26, 25, 33, 32]) {
    const to = spec.nameOf(n), taken = s.net.pinsOnNet(s.net.netOf(board, to)).some((p) => p.ref.part !== board && !findDef(typeOf(s.doc, p.ref.part))?.isBreadboard) || s.doc.wires.some((w) => [w.from, w.to].some((r) => s.net.touches(r, board, to)));
    if (taken || [...(uses?.outputs ?? []), ...(uses?.inputs ?? [])].includes(n)) continue;
    const end = (r: PinRef) => (s.net.touches(r, board, from) ? { part: board, pin: to } : r), old = spec.numberOf(from);
    let doc: ProjectDoc = { ...s.doc, wires: s.doc.wires.map((w) => { const a = end(w.from), b = end(w.to); return a === w.from && b === w.to ? w : { ...w, from: a, to: b, bends: [] }; }) };
    const named = uses && [...uses.outputs, ...uses.inputs].includes(old);
    if (named) { const content = changeCodePin(s.doc.files[0], spec, old, n); if (!content) return []; doc = { ...doc, files: [{ ...s.doc.files[0], content }, ...s.doc.files.slice(1)] }; }
    const after = evaluate(doc);
    if (after.findings.every((x) => findingKey(x) !== findingKey(f) && before.has(findingKey(x))) && [...s.ok].every((g) => after.ok.has(g))) return [{ label: `Move it to ${to}${named ? ", here and in the code" : ""}`, doc }];
  }
  return [];
}

function forFinding(s: State, f: Finding): Advice {
  const spec = specOf(s.doc);
  const base: Advice = { id: "", goal: findingKey(f), kind: isDanger(f) ? "danger" : UNFINISHED.has(f.rule) ? "next" : "mistake", rule: f.rule, title: f.title, message: f.message, measured: f.measured, volts: f.volts, topic: "ohms", parts: f.parts, wires: f.wires, moves: [] };
  const gone = (a: State) => !a.findings.some((x) => findingKey(x) === findingKey(f));
  const part = f.parts[0];
  const cure = (label: string, doc: ProjectDoc | null): Move[] => (doc && gone(evaluate(doc)) ? [{ label, doc }] : []);
  // Turning a converter down, when that is what feeds too much.
  const lower = () => s.doc.parts.filter((p) => p.type === "buck" && buckVolts(p.props) > 5).flatMap((p) => cure("Set the converter to 5 V", setProp(s.doc, p.id, "volts", 5))).slice(0, 1);
  switch (f.rule) {
    case "knob-short": return { ...base, topic: "divider" };
    case "switch-short": case "switch-middle": return { ...base, topic: "switch" };
    case "knob-end": return { ...base, topic: "divider" };
    case "knob-middle": {
      const spots = analogSpots(s.doc), uses = pinsOf(s.doc), read = new Set(spec.analog.length ? uses?.inputs : uses?.adc?.map((a) => a.channel));
      const free = [...spots.filter((x) => read.has(x.number)), ...spots.slice(0, 4)].find(({ ref }) => s.net.pin(ref.part, ref.pin) && !isJoined(s.doc, s.net, ref.part, ref.pin));
      return { ...base, topic: "divider", praise: "The outer legs are in the right place.", moves: free ? cure(`Wire it to ${free.name}`, addWire(s.doc, freeHole(s, part, "W"), freeHole(s, free.ref.part, free.ref.pin), [])) : [] };
    }
    case "light-stuck": {
      const pin = analogOn(s.doc, s.net, part, "1") ?? analogOn(s.doc, s.net, part, "2"), board = boardPart(s.doc);
      const rail = f.message.includes("to GND.") ? "GND1" : spec.rails.signal;
      return { ...base, topic: "divider", praise: "The sensor itself is in the right place.", moves: pin && board ? cure("Add a 10 kΩ resistor", bridgeResistor(s.doc, pin.ref, { part: board.id, pin: rail }, 10_000)) : [] };
    }
    case "cap-reversed": return { ...base, topic: "capacitor", moves: cure("Turn it for me", turnAround(s, part)) };
    case "cap-overvoltage": return { ...base, topic: "capacitor" };
    case "buzzer-reversed": return { ...base, topic: "buzzer", moves: cure("Turn it for me", turnAround(s, part)) };
    case "signal-weak": {
      const near = s.doc.parts.filter((p) => p.type === "resistor" && f.wires.length), pairs = near.flatMap((a) => near.filter((b) => b !== a && Number(a.props.ohms) > Number(b.props.ohms)).map((b) => setProp(setProp(s.doc, a.id, "ohms", Number(b.props.ohms)), b.id, "ohms", Number(a.props.ohms))));
      return { ...base, topic: "levels", praise: "A voltage divider is the right idea.", moves: pairs.map((d) => cure("Swap the two resistors", d)).find((m) => m.length) ?? [] };
    }
    case "wrong-python": return { ...base, topic: "python", moves: cure("Replace it with a first program", { ...s.doc, files: [firstFile(s.doc, spec, "python"), ...s.doc.files.slice(1)] }) };
    case "no-analog": return { ...base, topic: "adc" };
    case "pin-numbering": {
      const file = s.doc.files[0], swap = (content: string | null): Move[] => (content === null || content === file.content ? [] : cure(f.title.startsWith("The code") ? "Add GPIO.setmode(GPIO.BCM)" : f.title.startsWith("Position") ? "Count by GPIO number" : "Change the numbers in the code", { ...s.doc, files: [{ ...file, content }, ...s.doc.files.slice(1)] }));
      if (f.title.startsWith("The code")) return { ...base, topic: "pinout", moves: swap(file.content.replace(/^(import RPi\.GPIO as (\w+)|from RPi import (GPIO)|import RPi\.GPIO)[ \t]*$/m, (all, _w, as?: string, from?: string) => { const g = as ?? from ?? "RPi.GPIO"; return `${all}\n${g}.setmode(${g}.BCM)`; })) };
      if (f.title.startsWith("Position")) return { ...base, topic: "pinout", praise: "The wiring itself is good.", moves: swap(file.content.replace(/\bGPIO\.BOARD\b/g, "GPIO.BCM")) };
      return { ...base, topic: "pinout", praise: "The wiring itself is good.", moves: swap(mixedUp(s.doc, s.net).reduce<string | null>((code, { from, to }) => code && changeCodePin({ ...file, content: code }, spec, from, to), file.content)) };
    }
    case "mcp-wires": {
      const board = boardPart(s.doc)!.id, want = mcpWanted(pinsOf(s.doc)), old = MCP_LEGS.map((leg) => pinOn(s.doc, s.net, part, leg));
      // Each wire keeps its end at the chip, and its other end goes where that leg belongs.
      const end = (r: PinRef): PinRef => { const i = old.findIndex((p) => p && s.net.touches(r, board, p)); return i < 0 || r.part !== board ? r : { part: board, pin: spec.nameOf(want[MCP_LEGS[i]]) }; };
      return { ...base, topic: "adc", moves: cure("Move the wires for me", { ...s.doc, wires: s.doc.wires.map((w) => { const a = end(w.from), b = end(w.to); return a.pin === w.from.pin && b.pin === w.to.pin ? w : { ...w, from: a, to: b, bends: [] }; }) }) };
    }
    case "mcp-power": {
      if (f.title.includes("round")) return { ...base, topic: "adc", moves: cure("Turn it for me", turnAround(s, part, "CH7")) };
      const leg = f.title.includes("VREF") ? "VREF" : "AGND";
      return { ...base, topic: "adc", moves: cure(`Wire ${leg} for me`, addWire(s.doc, freeHole(s, part, leg), freeHole(s, part, leg === "VREF" ? "VDD" : "DGND"), [])) };
    }
    case "input-only": case "boot-pin": return { ...base, topic: "esp", moves: repin(s, f) };
    case "touch-pin": return { ...base, topic: "touch", moves: repin(s, f, true) };
    case "no-pull": {
      const board = boardPart(s.doc)!.id, rail = f.message.includes("to GND, or") ? "GND1" : spec.rails.signal;
      return { ...base, topic: "esp", moves: cure("Add a 10 kΩ resistor", bridgeResistor(s.doc, { part: board, pin: f.pins![0] }, { part: board, pin: rail }, 10_000)) };
    }
    case "pin-overvolt": return { ...base, topic: "levels", moves: tame(s, f) };
    case "common-open": return { ...base, topic: "common" };
    case "common-wrong": {
      const other = s.doc.parts.find((p) => p.id === part)!.props.common === "anode" ? "cathode" : "anode";
      return { ...base, topic: "common", moves: cure(`Mine is common ${other}`, setProp(s.doc, part, "common", other)) };
    }
    case "short-circuit": {
      base.topic = "short";
      const src = f.title.includes("across") ? "the supply" : "power";
      const signOf = (w: Wire) => (["from", "to"] as const).map((e) => s.net.pin(w[e].part, w[e].pin)?.ref.pin).find((p) => /^GND\d$/.test(p ?? "") || isRail(spec, p ?? ""));
      const swaps = [...wireMoves(s)].filter(({ change: c }) => c.type === "wire" && f.wires.includes(c.wire.id) && rail(c.from) && rail(c.to))
        .map((c) => { const ch = c.change as Extract<Change, { type: "wire" }>, src = signOf(ch.wire); return { ...c, cost: c.cost + (src && (rail(ch.to)!.sign === "-") === src.startsWith("GND") ? 0 : 1) }; });
      const swap = search(s, gone, swaps)[0];
      if (swap) {
        const c = swap.c.change as Extract<Change, { type: "wire" }>;
        return { ...base, wires: [...new Set([c.wire.id, ...f.wires])], title: `Stop! Your ${wireName(c.wire)} is shorting the power`, message: `It joins ${place(c.from)}, and that rail is already connected to the opposite side of the supply. That gives electricity a path with nothing to slow it down. It belongs in ${place(c.to)}.`, moves: labelled([swap]) };
      }
      // Newest first: the last wire added is most likely the one that caused it.
      const out = search(s, gone, [...s.doc.wires].reverse().filter((w) => f.wires.includes(w.id)).map((w, i) => ({ doc: removeItems(s.doc, [w.id]), cost: i, change: { type: "remove", wire: w } })))[0];
      if (!out) return base;
      const w = (out.c.change as { wire: Wire }).wire, a = s.net.pin(w.from.part, w.from.pin)!, b = s.net.pin(w.to.part, w.to.pin)!;
      return { ...base, title: `Stop! Your ${wireName(w)} makes a short circuit`, message: `It runs from ${place(a)} to ${place(b)}, which joins both sides of ${src} with nothing in between to slow the current. Real hardware would overheat or shut itself off. Take it out, then decide which part should sit in that path.`, moves: labelled([out]) };
    }
    case "led-reversed": {
      if (typeOf(s.doc, part) === "lcd-1602") return { ...base, topic: "polarity" };
      const flip = search(s, (a) => gone(a) && a.ok.has(`led:${part}`), [...partMoves(s)].filter((c) => c.change.type === "part" && c.change.part === part && c.change.turn))[0];
      return { ...base, topic: "polarity", title: "Your LED is in backwards", message: "Current only goes in at the long leg and out at the short one, and yours are swapped. Nothing broke. It just can't light this way round.", praise: flip && praise(s, flip, part), moves: flip ? labelled([flip]) : [] };
    }
    case "led-no-resistor": {
      if (f.leg) {
        if (typeOf(s.doc, part) === "lcd-1602") return { ...base, title: "The screen's backlight needs a resistor", message: `The light behind the screen is an LED, so it needs a resistor like any other. Put 220 Ω between ${pinLabel(spec.rails.five)} and A. Without one it can burn out.`, moves: cure("Add a 220 Ω resistor", protectLegs(s.doc, part)) };
        const fixed = protectLegs(s.doc, part), many = s.findings.filter((x) => x.rule === f.rule && x.parts[0] === part).length;
        const each = typeOf(s.doc, part) === "rgb-led" ? "colour" : "segment";
        return { ...base, message: `Every ${each} is an LED of its own, so each one needs its own resistor. ${many > 1 ? `${COUNT[many] ? upperFirst(COUNT[many]) : many} of them have none.` : ""} Put 220 Ω or 330 Ω between each pin and its leg.`.replace("  ", " "), moves: fixed ? [{ label: many > 1 ? "Add the resistors for me" : "Add a 220 Ω resistor", doc: fixed }] : [] };
      }
      if (s.doc.parts.some((p) => p.type === "resistor")) {
        const found = search(s, (a) => gone(a) && a.ok.has(`led:${part}`), [...wireMoves(s), ...partMoves(s)]);
        if (found.length) {
          const c = found[0].c.change;
          return { ...base, title: "Whoa! Current is skipping your resistor", moves: labelled(found), message: `You have a resistor, but this path goes around it, so nothing protects the LED. ${c.type === "wire" ? `Move the ${wireName(c.wire)} from ${place(c.from)} to ${place(c.to)} so current goes through the resistor first.` : "Shift it so current goes through the resistor first."}` };
        }
      }
      let size = 220, fixed: ProjectDoc | null = null;
      for (size of [220, 330, 470, 1000, 2200]) if ((fixed = insertResistor(s.doc, part, size))) break;
      return { ...base, title: "Whoa! This LED has no resistor", message: `An LED barely limits current by itself, so too much rushes through and can burn it out. ${(f.volts ?? 5) > 5 ? `With ${f.volts} V you need more than usual: try ${formatOhms(size)}.` : "Try putting a 220 Ω or 330 Ω resistor between the pin and the LED."}`, moves: fixed ? [{ label: `Add a ${formatOhms(size)} resistor`, doc: fixed }] : [] };
    }
    case "led-overcurrent": case "pin-overcurrent": {
      const r = [...(s.path.get(part) ?? s.doc.parts.filter((p) => p.type === "resistor").map((p) => p.id))].map((id) => s.doc.parts.find((p) => p.id === id)!).find((p) => p.type === "resistor");
      const size = r && [220, 330, 470, 1000, 2200].find((o) => o > Number(r.props.ohms) && gone(evaluate(setProp(s.doc, r.id, "ohms", o))));
      if (!r || !size) return base;
      const next = setProp(s.doc, r.id, "ohms", size), better = formatOhms(size);
      return { ...base, parts: [...new Set([...f.parts, r.id])], title: f.rule === "led-overcurrent" ? "Right idea, but that resistor is too small" : f.title, moves: [{ label: `Change it to ${better}`, doc: next }],
        message: f.rule === "led-overcurrent" ? `You put a resistor in the right place, but ${formatOhms(Number(r.props.ohms))} lets too much current through${(f.volts ?? 5) > 5 ? ` at ${f.volts} V` : ""}. Try ${better}.` : `${f.message} Raising the ${formatOhms(Number(r.props.ohms))} resistor to ${better} would do it.` };
    }
    case "overvoltage": {
      base.topic = "supply";
      const board = s.doc.parts.find((p) => p.id === part)!, feeds = s.doc.wires.filter((w) => [w.from, w.to].some((r) => r.part === part));
      if (f.title.includes("backwards")) return base;
      const vin = search(s, gone, feeds.flatMap((w) => (["from", "to"] as const).filter((e) => w[e].part === part && !/^GND/.test(w[e].pin)).map((e): Candidate => ({ doc: editWire(s.doc, w.id, { [e]: { part, pin: "VIN" } }), cost: 1, change: { type: "wire", wire: w, from: s.net.pin(part, w[e].pin)!, to: s.net.pin(board.id, "VIN")!, rows: 0 } }))))[0];
      if (lower().length) return { ...base, moves: lower() };
      if (!vin || !f.title.endsWith(" for the 5V pin")) return base;
      return { ...base, wires: [(vin.c.change as { wire: Wire }).wire.id], moves: [{ label: "Move it to VIN", doc: vin.c.doc }] };
    }
    case "base-no-resistor": {
      const size = baseOhms(spec.vcc), old = baseResistor(s.doc, s.net, part), fixed = old ? null : insertResistor(s.doc, part, size, ["B"]);
      return { ...base, topic: "transistor", moves: old ? cure(`Change it to ${formatOhms(size)}`, setProp(s.doc, old.id, "ohms", size)) : fixed ? [{ label: `Add a ${formatOhms(size)} resistor`, doc: fixed }] : [] };
    }
    case "base-weak": return { ...base, topic: "transistor", praise: "The wiring itself is good.", moves: cure(`Change it to ${formatOhms(baseOhms(spec.vcc))}`, setProp(s.doc, f.parts[1], "ohms", baseOhms(spec.vcc))) };
    case "npn-legs": {
      if (!f.title.includes("swapped")) return { ...base, topic: "transistor" };
      const other = (r: PinRef): PinRef => (r.part !== part || r.pin === "B" ? r : { ...r, pin: r.pin === "E" ? "C" : "E" }), turned = cure("Turn it for me", turnAround(s, part));
      return { ...base, topic: "transistor", moves: turned.length ? turned : cure("Swap the two wires", { ...s.doc, wires: s.doc.wires.map((w) => ({ ...w, from: other(w.from), to: other(w.to) })) }) };
    }
    case "stepper-red": return { ...base, topic: "stepper" };
    case "stepper-order": {
      const file = s.doc.files[0], want = /that is ([\d, ]+)\./.exec(f.message)?.[1];
      return { ...base, topic: "stepper", praise: "The wiring itself is good.", moves: want ? cure("Change the order in the code", { ...s.doc, files: [{ ...file, content: file.content.replace(/(\bStepper\s+\w+\s*\([^,]+,)[^)]*\)/, `$1 ${want})`) }, ...s.doc.files.slice(1)] }) : [] };
    }
    case "npn-no-load": case "npn-overload": return { ...base, topic: "transistor" };
    case "vin-low": return { ...base, topic: "supply" };
    case "supplies-joined": {
      const feeds = s.doc.wires.filter((w) => [w.from, w.to].some((r) => r.part === part && r.pin === f.leg));
      return { ...base, topic: "supply", wires: feeds.map((w) => w.id), moves: feeds.length === 1 ? cure("Take the wire out", { ...s.doc, wires: s.doc.wires.filter((w) => w !== feeds[0]) }) : [] };
    }
    case "no-common-ground": {
      const board = boardPart(s.doc)!, src = s.doc.parts.find((p) => p.id === part)!;
      const joined = addWire(s.doc, { part, pin: minusOf(src.type) }, { part: board.id, pin: "GND1" }, []), source = sourceName(src.type, "+");
      return { ...base, topic: "ground", title: `${upperFirst(source)} and the board don't share a GND`, message: `Until their GNDs are joined, the board has nothing to compare ${source}'s voltage with, so signals between them mean nothing. Run a wire from ${minusOf(src.type) === "-" ? "the - terminal" : minusOf(src.type)} to any GND pin.`, moves: gone(evaluate(joined)) ? [{ label: "Add it for me", doc: joined }] : [] };
    }
    case "supply-overload": case "motor-on-pin": case "motor-on-board": return { ...base, topic: "motor" };
    case "part-unpowered": {
      const { plus, minus } = defOf(typeOf(s.doc, part)).power!, board = boardPart(s.doc), only = board && isJoined(s.doc, s.net, part, plus) && !isJoined(s.doc, s.net, part, minus);
      return { ...base, topic: "power", moves: only ? cure("Add the GND wire", addWire(s.doc, freeHole(s, part, minus), { part: board.id, pin: "GND1" }, [])) : [] };
    }
    case "i2c-swapped": {
      const [sda, scl] = busOf(s.doc, s.net, pinsOf(s.doc));
      const board = boardPart(s.doc)!.id, other = (r: PinRef): PinRef => (r.part !== part ? r : r.pin === "SDA" ? { ...r, pin: "SCL" } : r.pin === "SCL" ? { ...r, pin: "SDA" } : r), flip = (r: PinRef): PinRef => (r.part !== board ? r : r.pin === sda ? { ...r, pin: scl } : r.pin === scl ? { ...r, pin: sda } : r);
      // Swap at the part when it is wired directly, so others on the same wires aren't disturbed. Otherwise swap at the board.
      const swap = (f: (r: PinRef) => PinRef) => cure("Swap them for me", { ...s.doc, wires: s.doc.wires.map((w) => ({ ...w, from: f(w.from), to: f(w.to) })) });
      const atPart = swap(other), atBoard = atPart.length ? [] : swap(flip).filter((m) => !evaluate(m.doc).findings.some((x) => x.rule === "i2c-swapped"));
      return { ...base, topic: "i2c", moves: atPart.length ? atPart : atBoard };
    }
    case "i2c-pins": case "i2c-busy": return { ...base, topic: "i2c" };
    case "i2c-open": return { ...base, topic: typeOf(s.doc, part) === "lcd-1602" ? "lcd" : "i2c" };
    case "i2c-address": case "i2c-shared": return { ...base, topic: "address" };
    case "lcd-contrast": return { ...base, topic: "contrast", moves: typeOf(s.doc, part) === "lcd-i2c" ? cure("Turn it up for me", setProp(s.doc, part, "contrast", 0.6)) : [] };
    case "lcd-rw": case "lcd-pins": case "lcd-println": return { ...base, topic: "lcd" };
    case "part-overvolt": return { ...base, topic: "power", moves: lower() };
    case "buck-low": case "buck-ends": return { ...base, topic: "supply" };
    case "part-undervolt": case "part-backwards": return { ...base, topic: "power" };
    case "ground-apart": return { ...base, topic: "ground", praise: "Giving it its own supply is a good idea.", moves: cure("Add it for me", addWire(s.doc, { part, pin: [...SUPPLIES, "buck"].includes(typeOf(s.doc, part)) ? minusOf(typeOf(s.doc, part)) : defOf(typeOf(s.doc, part)).power?.minus ?? "GND" }, { part: boardPart(s.doc)!.id, pin: "GND1" }, [])) };
    case "jumper-on": return { ...base, topic: "driver", moves: cure("Take the jumper off", setProp(s.doc, part, f.title.includes("ENA") ? "ena" : "enb", "off")) };
    case "echo-swapped": {
      const board = boardPart(s.doc)!.id, trig = pinOn(s.doc, s.net, part, "TRIG"), echo = pinBehind(s.doc, s.net, part, "ECHO");
      const other = (r: PinRef): PinRef => (s.net.touches(r, board, trig!) ? { part: board, pin: echo! } : s.net.touches(r, board, echo!) ? { part: board, pin: trig! } : r);
      return { ...base, topic: "sonar", moves: cure("Swap them for me", { ...s.doc, wires: s.doc.wires.map((w) => ({ ...w, from: other(w.from), to: other(w.to) })) }) };
    }
    default: return base;
  }
}

function forGoal(s: State, id: string): Advice | null {
  const part = s.doc.parts.find((p) => p.id === id)!, led = part.type === "led";
  const goal = `${led ? "led" : "btn"}:${id}`;
  const base = { id: "", goal, rule: led ? "led-dark" : "button-idle", parts: [id], wires: [], moves: [] as Move[] };
  const mine = new Set(defOf(part.type).pins.map((p) => s.net.netOf(id, p.name)));

  if (s.ok.has(goal)) {
    if (s.ok.has(`code:${id}`)) return null;
    const { nameOf, numberOf } = specOf(s.doc), pins = pinsOf(s.doc)!, used = led ? pins.outputs : pins.inputs, wiredPin = [...(s.drivers.get(id) ?? [])][0];
    const board = boardPart(s.doc)!;
    const ends = [...s.doc.wires.flatMap((w) => [w.from, w.to]), ...s.net.pins.map((p) => p.ref).filter((r) => r.part !== board.id && !findDef(typeOf(s.doc, r.part))?.isBreadboard)];
    const want = used.find((n) => !ends.some((r) => s.net.touches(r, board.id, nameOf(n))));
    if (want === undefined || !wiredPin) return null;
    const w = s.doc.wires.find((x) => [x.from, x.to].some((r) => s.net.touches(r, board.id, wiredPin)));
    const moves: Move[] = [];
    const end = w && s.net.touches(w.from, board.id, wiredPin) ? "from" : "to";
    const rewired = w ? editWire(s.doc, w.id, { [end]: { part: board.id, pin: nameOf(want) } }) : s.doc;
    if (w && !specOf(s.doc).inner.includes(nameOf(want)) && evaluate(rewired).ok.has(`code:${id}`)) moves.push({ label: `Move the wire to ${pinLabel(nameOf(want))}`, doc: rewired });
    const code = changeCodePin(s.doc.files[0], specOf(s.doc), want, numberOf(wiredPin));
    if (code) { const doc = { ...s.doc, files: [{ ...s.doc.files[0], content: code }, ...s.doc.files.slice(1)] }; if (evaluate(doc).ok.has(`code:${id}`)) moves.push({ label: `Change the code to ${pinLabel(wiredPin)}`, doc }); }
    return { ...base, goal: `code:${id}`, kind: "mistake", rule: "code-pin", topic: "code", parts: [id], wires: w ? [w.id] : [], moves, title: `Your code uses ${want === numberOf(specOf(s.doc).led) && specOf(s.doc).inner.includes(nameOf(want)) ? "the board's own LED" : pinLabel(nameOf(want))}, but this ${w ? "wire" : partName(s.doc, id)} is in ${pinLabel(wiredPin)}`, praise: "The wiring itself is good.", message: `The circuit works, but the code ${led ? "switches" : "reads"} a different pin, so nothing would happen. The number in the code and the pin on the board have to match. Change whichever is easier.` };
  }

  const touching = s.doc.wires.filter((w) => [w.from, w.to].some((r) => { const p = s.net.pin(r.part, r.pin); return p && mine.has(p.net); }));
  const amps = s.amps.get(id) ?? 0;
  if (led && amps > 1e-6 && amps <= LIT_A) {
    const r = s.doc.parts.find((p) => p.type === "resistor" && s.path.get(id)?.has(p.id) && Number(p.props.ohms) > 1000);
    const next = r && setProp(s.doc, r.id, "ohms", 220);
    if (r && next && evaluate(next).ok.has(goal)) return { ...base, kind: "mistake", topic: "ohms", parts: [id, r.id], title: "The LED is too dim to see", praise: "The wiring is right.", message: `${formatOhms(Number(r.props.ohms))} is too big here, so only a trickle of current gets through. Try 220 Ω.`, moves: [{ label: "Change it to 220 Ω", doc: next }] };
  }
  const wins = (a: State) => a.ok.has(goal);
  if (!s.doc.wires.length || (!led && touching.length < 2)) return null;
  const found = search(s, wins, [...wireMoves(s), ...partMoves(s), ...(led ? newWires(s, id) : [])]);
  if (found.length) {
    const { c, after } = found[0];
    const said = explainMove(s, c, after, id);
    return { ...base, kind: c.change.type === "add" ? "next" : "mistake", ...said, parts: [...new Set([...said.parts, id])], praise: praise(s, found[0], id), moves: labelled(found) };
  }
  // Nothing simple fixes it. Say so only once both sides have been wired, and only what is certain.
  const legs = defOf(part.type).pins.map((p) => s.net.pin(id, p.name)!);
  const joined = legs.every((l) => s.net.pinsOnNet(l.net).some((p) => p.ref.part !== id && !findDef(s.doc.parts.find((x) => x.id === p.ref.part)!.type)?.isBreadboard));
  if (!led || !joined) return null;
  return { ...base, kind: "mistake", topic: "loop", title: "This LED can't light yet", message: "I can't find one single change that fixes it, so there's probably more than one gap. Trace the path with your finger: start at the pin, go through the resistor, into the LED's long leg, out of the short leg and back to GND. Hover each hole to see what it really connects to." };
}

/** Looks over the student's work. Most urgent first; empty when there is nothing worth saying. */
export function coach(doc: ProjectDoc): Advice[] {
  const s = evaluate(doc);
  const out: Advice[] = [];
  const cured = new Set<string>();
  const add = (a: Advice | null) => {
    if (!a || cured.has(a.goal)) return;
    a.moves = a.moves.map((m) => ({ ...m, doc: seat(s, m.doc) }));
    a.id = `${a.goal}|${a.title}|${a.message}`;
    out.push(a);
    // One fix often settles several complaints; don't repeat them.
    if (a.moves[0]) {
      const after = evaluate(a.moves[0].doc);
      for (const g of after.ok) if (!s.ok.has(g)) cured.add(g);
      const left = new Set(after.findings.map(findingKey));
      for (const f of s.findings) if (!left.has(findingKey(f))) cured.add(findingKey(f));
    }
  };
  for (const f of [...s.findings].sort((a, b) => Number(isDanger(b)) - Number(isDanger(a)))) add(forFinding(s, f));
  if (s.findings.some((f) => f.rule === "short-circuit" || f.rule === "knob-short")) return out; // nothing else can be judged during a short

  for (const p of doc.parts) {
    if ((p.type !== "resistor" && p.type !== "led") || s.ok.has(`row:${p.id}`)) continue;
    const goal = `row:${p.id}`, name = partName(doc, p.id), at = s.net.pinsOnNet(s.net.netOf(p.id, defOf(p.type).pins[0].name)).find((q) => hole(q) || rail(q));
    const turns = [...partMoves(s)].filter((c) => c.change.type === "part" && c.change.part === p.id && c.change.turn);
    const lamps = doc.parts.filter((x) => x.type === "led" && !s.ok.has(`led:${x.id}`)).map((x) => `led:${x.id}`);
    let found = search(s, (a) => a.ok.has(goal) && lamps.some((l) => a.ok.has(l)), turns);
    if (!found.length) found = search(s, (a) => a.ok.has(goal), turns);
    add({ id: "", goal, kind: "mistake", rule: "same-row", topic: "rows", parts: [p.id], wires: [], title: `Both legs of your ${name} are in the same row`, message: `${at ? `Every hole in ${place(at)} is already joined, so` : "The two legs are already joined, so"} current slips straight past the ${name}. Turn it so each leg lands in a different row number.`, moves: found.slice(0, 1).map(({ c }) => ({ label: "Turn it for me", doc: c.doc })) });
  }
  const flagged = new Set(s.findings.flatMap((f) => f.parts));
  for (const p of doc.parts) if ((p.type === "led" || p.type === "pushbutton") && !flagged.has(p.id) && !(p.type === "led" && !s.ok.has(`row:${p.id}`))) {
    if (!cured.has(`${p.type === "led" ? "led" : "btn"}:${p.id}`)) add(forGoal(s, p.id));
  }
  const weight = { danger: 0, mistake: 1, next: 2 };
  return out.sort((a, b) => weight[a.kind] - weight[b.kind]);
}
