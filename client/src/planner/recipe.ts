import type { Part, PinRef, ProjectDoc } from "@protolab/shared";
import { buildNetlist } from "../circuit/netlist";
import type { Kit } from "../labs/boards";
import { link, put } from "../labs/place";
import { MCP_WIRES } from "../parts/mcp3008";
import { boardPart, boardSpec, defOf } from "../parts/registry";
import { freeSpot } from "../workbench/edit";

/** What a board pin has to be able to do. Any pin that can counts as well as the one a recipe names. `exact` is for pins with a job of their own. */
export type PinJob = "io" | "pwm" | "analog" | "touch" | "exact";
export type Item =
  | { add: string; as: string; props?: Part["props"]; /** For parts that don't plug in: where they stand, counted from the top edge of the breadboard if the board sits in it. */ spot?: [x: number, y: number]; /** This leg shares a row with a leg that is already there. */ leg?: string; at?: string }
  /** Legs are written "led.A". A rail is "V", "5V" or "GND", and a board pin "@D9". */
  | { wire: string; to: string; job?: PinJob };
export type Added = Extract<Item, { add: string }>;
export type Wired = Extract<Item, { wire: string }>;

export const add = (type: string, as = type, props?: Part["props"]): Item => ({ add: type, as, ...(props && { props }) });
export const stand = (type: string, as: string, x: number, y: number, props?: Part["props"]): Item => ({ add: type, as, spot: [x, y], ...(props && { props }) });
export const wire = (leg: string, to: string, job?: PinJob): Item => ({ wire: leg, to, ...(job && { job }) });
/** An LED with its resistor: `from` feeds the resistor, and the short leg goes to GND. */
export const lamp = (from: string, id = "led", color = "red", ohms = 220, gnd = "GND", job?: PinJob): Item[] => [add("led", id, { color }), { add: "resistor", as: `${id}R`, props: { ohms }, leg: "2", at: `${id}.A` }, wire(`${id}R.1`, from, job), wire(`${id}.K`, gnd)];
export const power = (id: string, v = "V"): Item[] => [wire(`${id}.VCC`, v), wire(`${id}.GND`, "GND")];
export const i2c = (k: Kit, id: string, v = "V"): Item[] => { const [sda, scl] = k.board.i2c[0]; return [...power(id, v), wire(`${id}.SDA`, `@${sda}`, "exact"), wire(`${id}.SCL`, `@${scl}`, "exact")]; };
/** The chip that measures for a Raspberry Pi. */
export const chip = (k: Kit): Item[] => (k.chip ? [add("mcp3008", "chip"), wire("chip.VDD", "V"), wire("chip.VREF", "V"), wire("chip.AGND", "GND"), wire("chip.DGND", "GND"), ...Object.entries(MCP_WIRES).map(([leg, n]) => wire(`chip.${leg}`, `@${k.board.nameOf(n)}`, "exact"))] : []);
export const analog = (k: Kit, pin = k.pins.knob) => (k.chip ? "chip.CH0" : `@${pin}`);

/** The board pin a recipe's rail stands for. */
export const railPin = (board: Kit["board"], to: string): string | undefined => ({ V: board.rails.signal, "5V": board.rails.five, GND: "GND1" })[to];

/** Follows a recipe's steps on this board. Null when something doesn't fit. `alone` leaves the board out. */
export function lay(items: Item[], base: ProjectDoc, breadboard: string, alone = false): ProjectDoc | null {
  const own = boardPart(base)!, ids = new Map<string, string>(), parts = base.parts.filter((p) => !alone || p !== own).map((p) => (defOf(p.type).isBreadboard ? { ...p, type: breadboard } : p));
  let doc: ProjectDoc = { ...base, parts, wires: [] };
  const plugged = defOf(own.type).pluggable, edge = plugged && !alone ? parts.find((p) => p !== own)!.y : 0;
  // Nothing plugs in, so the breadboard would only be in the way.
  if (!plugged && !items.some((s) => "add" in s && defOf(s.add).pluggable)) doc = { ...doc, parts: doc.parts.filter((p) => p === own) };
  const ref = (s: string): PinRef => {
    const rail = railPin(boardSpec(own.type)!, s);
    if (rail || s[0] === "@") return { part: own.id, pin: rail ?? s.slice(1) };
    const [key, pin] = s.split("."); return { part: ids.get(key)!, pin };
  };
  for (const s of items) {
    if ("wire" in s) { doc = link(doc, [ref(s.wire), ref(s.to)]) ?? doc; continue; }
    const def = defOf(s.add), props = { ...def.defaults, ...s.props };
    let next: ProjectDoc | null;
    if (def.pluggable) { const at = s.at && ref(s.at); next = put(doc, { place: s.add, props, ...(at && { at: { leg: s.leg!, net: buildNetlist(doc).netOf(at.part, at.pin) } }) }); }
    else next = { ...doc, parts: [...doc.parts, { id: s.as, type: s.add, ...(s.spot ? { x: s.spot[0], y: s.spot[1] + edge } : freeSpot(doc, s.add)), rotation: 0, props }] };
    if (!next) return null;
    ids.set(s.as, next.parts.at(-1)!.id); doc = next;
  }
  return doc;
}
