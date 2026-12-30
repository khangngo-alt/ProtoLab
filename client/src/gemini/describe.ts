import type { Part, ProjectDoc } from "@protolab/shared";
import { pinLabel } from "../circuit/board";
import { buildNetlist, type Netlist, type PlacedPin } from "../circuit/netlist";
import { boardPart, boardSpec, defOf, findDef } from "../parts/registry";

export interface Leg { /** Every pin that is this same piece of metal. */ pins: string[]; name: string; to: string[] }
export interface Described { id: string; name: string; legs: Leg[] }
export interface Circuit { parts: Described[]; /** Board pins that are wired to each other. */ jumpers: string[][] }

const ohms = (n: number) => (n >= 1e6 ? `${n / 1e6} MΩ` : n >= 1000 ? `${n / 1000} kΩ` : `${n} Ω`);
const jumpers = (p: Part) => { const on = ["ena", "enb"].filter((k) => p.props[k] === "on").map((k) => k.toUpperCase()); return on.length ? `, with the jumper on ${on.join(" and ")}` : ", without its two speed jumpers"; };
/** A part with everything about it that changes the answer: its value, colour or address. */
export function nameOf(p: Part): string {
  const { name } = defOf(p.type), v = p.props;
  switch (p.type) {
    case "led": return `${v.color ?? "red"} LED`;
    case "resistor": return `${ohms(Number(v.ohms))} resistor`;
    case "capacitor": return `${v.uf} µF ${v.kind} capacitor`;
    case "potentiometer": return `${ohms(Number(v.ohms))} potentiometer`;
    case "battery-aa": return `battery pack with ${v.cells} AA batteries (${Number(v.cells) * 1.5}V)`;
    case "buck": return `LM2596 buck converter with its output set to ${v.volts}V`;
    case "npn": return "PN2222 NPN transistor";
    case "stepper": return "28BYJ-48 5V stepper motor";
    case "uln2003": return "ULN2003 stepper motor driver board";
    case "ir-receiver": return "VS1838B IR receiver with a small 21-button NEC remote";
    case "bench-supply": return `bench power supply set to ${v.volts}V and ${v.amps} A`;
    case "dht": return `${v.kind} temperature and humidity sensor`;
    case "rgb-led": case "seven-segment": return `${name} (common ${v.common})`;
    case "l298n": return `${name}${jumpers(p)}`;
    case "lcd-i2c": return `16x2 LCD screen with an I2C backpack (address ${v.address})`;
    case "lcd-1602": return "16x2 LCD screen (16 pins, no I2C)";
    case "oled": return `128x64 SSD1306 OLED screen (I2C address ${v.address})`;
    case "soil": return "capacitive soil moisture sensor (analog output)";
    default: return name;
  }
}
const lower = (t: string) => (/^[A-Z][a-z]/.test(t) ? t[0].toLowerCase() + t.slice(1) : t);
/** The name without its details, for use inside a sentence about another part. */
const short = (name: string) => name.replace(/ \([^)]*\)$/, "").replace(/, with.*/, "").replace(/ (?:with its output )?set to .*/, "");
/** Parts with the same name get numbers, so the wiring can tell them apart. */
function named(parts: Part[]): Map<string, string> {
  const all = parts.map((p) => [p.id, nameOf(p)] as const), out = new Map<string, string>(), seen = new Map<string, number>();
  for (const [id, name] of all) {
    const key = short(name), n = (seen.get(key) ?? 0) + 1; seen.set(key, n);
    out.set(id, all.filter(([, x]) => short(x) === key).length > 1 ? name.replace(key, `${key} ${n}`) : name);
  }
  return out;
}
const LEGS: Record<string, string> = { "led.A": "long leg (+)", "led.K": "short leg (-)" };
/** A part's legs, with pins that are one piece of metal counted once. */
function legsOf(p: Part): { pins: string[]; name: string }[] {
  const def = defOf(p.type), out: { pins: string[]; name: string }[] = [];
  for (const d of def.pins) {
    if (d.label === "Not used" || out.some((l) => l.pins.includes(d.name))) continue;
    out.push({ pins: def.joined.find((j) => j.includes(d.name)) ?? [d.name], name: LEGS[`${p.type}.${d.name}`] ?? (d.label ? (/^[A-Z][a-z]+ |^(?:Common|Pad|Leg)$/.test(d.label) ? lower(d.label) : d.label) : /^\d$/.test(d.name) ? `wire ${d.name}` : d.name) });
  }
  const [a, b] = out;
  if (out.length === 2 && a.name === b.name) { a.name = "one leg"; b.name = "other leg"; }
  return out;
}
const boardPins = (net: Netlist, board: Part | undefined, n: number) => {
  if (!board) return [];
  const io = boardSpec(board.type)!.io, on = net.pinsOnNet(n).filter((q) => q.ref.part === board.id);
  // IOREF is the same metal as 5V, and only the second name helps.
  const all = [...new Set([...on.filter((q) => io.includes(q.ref.pin)), ...on].map((q: PlacedPin) => pinLabel(q.ref.pin)))];
  return all.length > 1 ? all.filter((x) => x !== "IOREF") : all;
};
/** What each leg on the bench is joined to, in words. Breadboard holes are left out, since only the connections matter. */
export function describe(doc: ProjectDoc): Circuit {
  const net = buildNetlist(doc), board = boardPart(doc), parts = doc.parts.filter((p) => p !== board && findDef(p.type) && !defOf(p.type).isBreadboard), names = named(parts), byId = new Map(parts.map((p) => [p.id, p]));
  const legs = new Map(parts.map((p) => [p.id, legsOf(p)]));
  const legAt = (q: PlacedPin) => legs.get(q.ref.part)?.find((l) => l.pins.includes(q.ref.pin));
  const reach = (p: Part, leg: { pins: string[] }): string[] => {
    const n = net.netOf(p.id, leg.pins[0]), own = boardPins(net, board, n);
    if (own.length) return own;
    const out = new Set<string>();
    for (const q of net.pinsOnNet(n)) {
      const other = byId.get(q.ref.part), at = legAt(q);
      if (!other || !at || (other === p && at.pins[0] === leg.pins[0])) continue;
      const name = other === p ? "its own" : `the ${lower(short(names.get(other.id)!))}'s`;
      // A resistor is only on the way, so say where it leads.
      const far = other !== p && other.type === "resistor" ? boardPins(net, board, net.netOf(other.id, at.pins[0] === "1" ? "2" : "1")) : [];
      out.add(far.length ? `${name} ${at.name}, and through it to ${far.join(" and ")}` : `${name} ${at.name}`);
    }
    return [...out];
  };
  const links = new Map<number, Set<string>>();
  if (board) for (const d of defOf(board.type).pins) { const n = net.netOf(board.id, d.name); links.set(n, (links.get(n) ?? new Set()).add(pinLabel(d.name))); }
  const joined = board ? defOf(board.type).joined.map((j) => new Set(j.map(pinLabel))) : [];
  return {
    parts: parts.map((p) => ({ id: p.id, name: names.get(p.id)!, legs: legs.get(p.id)!.map((l) => ({ ...l, to: reach(p, l) })) })),
    jumpers: [...links.values()].map((s) => [...s]).filter((s) => s.length > 1 && !joined.some((j) => s.every((x) => j.has(x)))),
  };
}
const upper = (t: string) => t[0].toUpperCase() + t.slice(1);
export function partsText({ parts }: Circuit): string { return parts.length ? parts.map((p) => `- ${upper(p.name)}`).join("\n") : "- Nothing yet, only the board."; }
export function wiringText({ parts, jumpers }: Circuit): string {
  const lines = parts.map((p) => {
    const on = p.legs.filter((l) => l.to.length), off = p.legs.filter((l) => !l.to.length);
    const said = on.map((l) => `${l.name} to ${l.to.join(" and ")}`);
    return `- ${upper(short(p.name))}: ${!on.length ? "not connected to anything" : `${said.join("; ")}${off.length ? `; not connected: ${off.map((l) => l.name).join(", ")}` : ""}`}`;
  });
  return [...lines, ...jumpers.map((j) => `- On the board itself, ${j.slice(0, -1).join(", ")} and ${j.at(-1)} are wired together`)].join("\n") || "- Nothing is wired yet.";
}
