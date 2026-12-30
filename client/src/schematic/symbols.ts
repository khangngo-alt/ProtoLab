import type { Part, Place } from "@protolab/shared";
import { rotate } from "../circuit/netlist";
import { positive } from "../parts/catalog";
import { cellsOf } from "../parts/power";
import { boardSpec, defOf } from "../parts/registry";
import { formatOhms } from "../parts/resistor";

export type Dir = "left" | "right" | "up" | "down";
export type Turn = Place["turn"];
export interface Box { x: number; y: number; w: number; h: number }
/** Where a wire meets a symbol. Pins that are one piece of metal, such as every GND of a board, share one. */
export interface Terminal { /** The first of its pins. */ key: string; pins: string[]; label: string; x: number; y: number; /** Which way the wire leaves. */ dir: Dir }
export type Kind = "box" | "resistor" | "ldr" | "potentiometer" | "capacitor" | "led" | "npn" | "button" | "switch" | "battery" | "supply" | "motor" | "buzzer" | "pad";
/** One symbol, in units of the diagram's grid. Everything in it is measured from the same corner of the page as the grid. */
export interface Symbol { id: string; type: string; kind: Kind; value: string; x: number; y: number; turn: Turn; body: Box; terminals: Terminal[] }

export const STEP: Record<Dir, { x: number; y: number }> = { left: { x: -1, y: 0 }, right: { x: 1, y: 0 }, up: { x: 0, y: -1 }, down: { x: 0, y: 1 } };
const ROUND: Dir[] = ["up", "right", "down", "left"];
const turned = (d: Dir, turn: Turn): Dir => ROUND[(ROUND.indexOf(d) + turn / 90) % 4];

const KINDS: Record<string, Kind> = {
  resistor: "resistor", ldr: "ldr", potentiometer: "potentiometer", capacitor: "capacitor", led: "led", npn: "npn", pushbutton: "button", "slide-switch": "switch",
  "battery-9v": "battery", "battery-aa": "battery", "bench-supply": "supply", "dc-motor": "motor", "buzzer-active": "buzzer", "buzzer-passive": "buzzer", "touch-pad": "pad",
};
const PREFIX: Partial<Record<Kind, string>> = { resistor: "R", ldr: "R", potentiometer: "RV", capacitor: "C", led: "D", npn: "Q", button: "SW", switch: "SW", battery: "BT", supply: "PS", motor: "M", buzzer: "LS", pad: "E" };
export const prefixOf = (type: string) => PREFIX[KINDS[type]] ?? (type === "servo" || type === "stepper" ? "M" : type === "rgb-led" || type === "seven-segment" ? "D" : "U");

function valueOf({ type, props }: Part): string {
  switch (type) {
    case "resistor": return formatOhms(positive(props.ohms, 220));
    case "potentiometer": return formatOhms(positive(props.ohms, 10_000));
    case "capacitor": return `${positive(props.uf, 100)} µF`;
    case "led": return String(props.color ?? "red");
    case "npn": return "PN2222";
    case "battery-9v": return "9 V";
    case "battery-aa": return `${cellsOf(props) * 1.5} V`;
    default: return defOf(type).name.replace(/ \(.*\)$/, "");
  }
}

const small = (terminals: [pin: string, x: number, y: number, dir: Dir][], body: Box) => ({ terminals, body });
const across = (a: string, b: string) => small([[a, -3, 0, "left"], [b, 3, 0, "right"]], { x: -2, y: -1, w: 4, h: 2 });
const upright = (plus: string, minus: string) => small([[plus, 0, -3, "up"], [minus, 0, 3, "down"]], { x: -2, y: -2, w: 4, h: 4 });
/** Symbols drawn around their middle, which can be turned any way. */
const SMALL: Partial<Record<Kind, ReturnType<typeof small>>> = {
  resistor: across("1", "2"), ldr: across("1", "2"), capacitor: across("P", "N"), led: across("A", "K"), button: across("1a", "2a"), motor: across("1", "2"), buzzer: across("P", "N"),
  battery: upright("+", "-"), supply: upright("+", "-"),
  npn: small([["B", -3, 0, "left"], ["C", 1, -3, "up"], ["E", 1, 3, "down"]], { x: -2, y: -2, w: 4, h: 4 }),
  potentiometer: small([["2", 0, -3, "up"], ["1", 0, 3, "down"], ["W", -3, 0, "left"]], { x: -2, y: -2, w: 3, h: 4 }),
  switch: small([["C", -3, 0, "left"], ["1", 3, -1, "right"], ["2", 3, 1, "right"]], { x: -2, y: -2, w: 4, h: 4 }),
  pad: small([["PAD", -3, 0, "left"]], { x: -2, y: -1, w: 3, h: 2 }),
};

/** How wide some text is, in grid units. */
export const textWidth = (text: string) => text.length * 0.62;
const even = (n: number) => 2 * Math.ceil(n / 2);
/** Which side of its box each connection goes on: power at the top, GND at the bottom, and what a chip hands on at the right. */
function sides(type: string, keys: string[]): Record<Dir, string[]> {
  const out: Record<Dir, string[]> = { left: [], right: [], up: [], down: [] }, board = boardSpec(type), { power } = defOf(type);
  for (const k of keys) {
    if (/^(A?GND|DGND)\d?$|^(IN-|VSS|COM1)$/.test(k) || k === power?.minus) out.down.push(k);
    else if (k === power?.plus || /^(VCC|VDD|5V|3V3|VIN|VBUS|VSYS)$/.test(k)) out.up.push(k);
    else if (board ? board.io.includes(k) && !board.analog.includes(k) : /^(OUT|CH)\d|^OUT\+$|^COM$/.test(k)) out.right.push(k);
    else out.left.push(k);
  }
  if (board) while (out.right.length > out.left.length + 7) out.left.push(out.right.pop()!);
  return out;
}

/** The symbol for a part, standing at `at`. */
export function symbolOf(part: Part, turn: Turn, at = { x: 0, y: 0 }): Symbol {
  const def = defOf(part.type), kind = KINDS[part.type] ?? "box", value = valueOf(part), done = new Set<string>();
  const groups = new Map<string, string[]>();
  for (const p of def.pins) if (!done.has(p.name)) { const all = def.joined.find((g) => g.includes(p.name)) ?? [p.name]; all.forEach((x) => done.add(x)); groups.set(all[0], all); }
  const terminal = (key: string, x: number, y: number, dir: Dir): Terminal => ({ key, pins: groups.get(key)!, label: (def.pins.find((p) => p.name === key)!.label ?? key).replace(/ \(.*\)$/, "").replace(/^Segment /, ""), x: at.x + x, y: at.y + y, dir });
  const head = { id: part.id, type: part.type, kind, value, x: at.x, y: at.y };
  const shape = SMALL[kind];
  if (shape) {
    const b = shape.body, p = rotate(b.x, b.y, turn), q = rotate(b.x + b.w, b.y + b.h, turn);
    return { ...head, turn, body: { x: at.x + Math.min(p.x, q.x), y: at.y + Math.min(p.y, q.y), w: Math.abs(q.x - p.x), h: Math.abs(q.y - p.y) }, terminals: shape.terminals.map(([key, x, y, dir]) => { const r = rotate(x, y, turn); return terminal(key, r.x, r.y, turned(dir, turn)); }) };
  }
  // A box keeps its writing upright, so it can only swap left and right.
  const flip = turn >= 180, s = sides(part.type, [...groups.keys()]), wide = (keys: string[]) => Math.max(0, ...keys.map((k) => textWidth(terminal(k, 0, 0, "left").label)));
  const w = even(Math.max(6, wide(s.left) + wide(s.right) + textWidth(value) + 3, Math.max(s.up.length, s.down.length) * 4)), h = Math.max(6, 2 * Math.max(s.left.length, s.right.length) + 4);
  const side = (keys: string[], x: number, dir: Dir) => keys.map((k, i) => terminal(k, x, 3 + i * 2, dir)), ends = (keys: string[], y: number, dir: Dir) => keys.map((k, i) => terminal(k, w / 2 + i * 4 - (keys.length - 1) * 2, y, dir));
  return { ...head, turn: flip ? 180 : 0, body: { x: at.x, y: at.y, w, h }, terminals: [...side(s.left, flip ? w + 1 : -1, flip ? "right" : "left"), ...side(s.right, flip ? -1 : w + 1, flip ? "left" : "right"), ...ends(s.up, -1, "up"), ...ends(s.down, h + 1, "down")] };
}

/** Where a small symbol's name and value are written. A box has them inside. */
export function captions(s: Symbol): Box[] {
  if (s.kind === "box") return [];
  const w = Math.max(textWidth(s.value), 2) + 0.6, dirs = s.terminals.map((t) => t.dir), b = s.body;
  if (dirs.includes("up") || dirs.includes("down")) return [{ x: dirs.includes("right") ? b.x - 0.4 - w : b.x + b.w + 0.4, y: s.y - 1.4, w, h: 2.6 }];
  const up = s.kind === "led" || s.kind === "ldr" ? 2.6 : 1.9;
  return [{ x: s.x - 1.5, y: b.y - up, w: 3, h: up }, { x: s.x - w / 2, y: b.y + b.h, w, h: s.kind === "ldr" ? 2.2 : 1.5 }];
}
