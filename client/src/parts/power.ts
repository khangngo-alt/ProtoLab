import type { Part } from "@protolab/shared";
import type { Interaction, PartDefinition } from "./types";

const TERMINALS = {
  plus: "The + terminal. Current leaves here, goes through your circuit and returns to the - terminal.",
  minus: "The - terminal. Join it to the board's GND when both are used in one circuit.",
};

export const battery9v: PartDefinition = {
  type: "battery-9v", name: "9V battery", category: "Power",
  summary: "Portable power. It can feed an Uno through VIN, but never through the 5V pin.",
  keywords: ["power", "battery", "source", "supply"],
  pins: [
    { name: "+", x: 0, y: 0, rating: "9V", about: TERMINALS.plus },
    { name: "-", x: 3, y: 0, rating: "0V", about: TERMINALS.minus },
  ],
  box: { x: -1.5, y: -1, w: 6, h: 11 },
  joined: [], pluggable: false, defaults: {}, fields: [],
  elements: () => [{ kind: "V", p: "+", n: "-", volts: 9, rs: 1.5, role: "supply", pin: "+" }],
};

/** Cells to a pack, and what each gives when fresh. */
export const CELLS = ["2", "3", "4", "6"], CELL_V = 1.5;
export const cellsOf = (props: Part["props"]): number => (CELLS.includes(String(props.cells)) ? Number(props.cells) : 4);
export const batteryAa: PartDefinition = {
  type: "battery-aa", name: "AA battery pack", category: "Power", spoken: "battery pack",
  summary: "AA batteries in a holder, 1.5 V for each. It runs motors far longer than a 9V battery can.",
  keywords: ["power", "battery", "source", "supply", "aa", "cells", "holder"],
  pins: [
    { name: "+", x: 0, y: 0, label: "+ (red wire)", rating: "1.5V for each battery", about: TERMINALS.plus },
    { name: "-", x: 3, y: 0, label: "- (black wire)", rating: "0V", about: TERMINALS.minus },
  ],
  box: { x: -3, y: -1, w: 9, h: 11.4 },
  joined: [], pluggable: false, defaults: { cells: "4" }, fields: [{ key: "cells", label: "Batteries", kind: "choice", choices: CELLS }],
  elements: ({ props }) => [{ kind: "V", p: "+", n: "-", volts: cellsOf(props) * CELL_V, rs: cellsOf(props) * 0.15, role: "supply", pin: "+" }],
};
/** Supplies with a + and a - terminal. */
export const SUPPLIES = ["battery-9v", "battery-aa", "bench-supply"];

const within = (v: unknown, lo: number, hi: number, fallback: number) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback; };
export const benchSupply: PartDefinition = {
  type: "bench-supply", name: "Bench power supply", category: "Power",
  summary: "Set the voltage you need and a current limit. The limit protects your parts if something is wired wrong.",
  keywords: ["power", "supply", "source", "voltage", "current limit", "psu"],
  pins: [
    { name: "+", x: 4, y: 9, rating: "0-30V, adjustable", about: TERMINALS.plus },
    { name: "-", x: 11, y: 9, rating: "0V", about: TERMINALS.minus },
  ],
  box: { x: 0, y: 0, w: 15, h: 11 },
  joined: [], pluggable: false,
  defaults: { volts: 5, amps: 0.5 },
  fields: [
    { key: "volts", label: "Voltage", kind: "number", min: 0, max: 30, step: 0.1, unit: "V" },
    { key: "amps", label: "Current limit", kind: "number", min: 0.01, max: 3, step: 0.01, unit: "A" },
  ],
  elements: ({ props }) => [{ kind: "V", p: "+", n: "-", volts: within(props.volts, 0, 30, 5), rs: 0.05, role: "supply", pin: "+", limit: within(props.amps, 0.01, 3, 0.5) }],
};

/** What an LM2596 loses between its input and its output, the least it starts on, and the share of the power that gets through. */
export const BUCK_DROP_V = 1.5, BUCK_LEAST_V = 4, BUCK_SHARE = 0.85;
const BUCK_OHMS = 0.05, BUCK_IDLE_A = 0.005;
export const buckVolts = (props: Part["props"]) => within(props.volts, 1.3, 35, 5);
export const buck: PartDefinition = {
  type: "buck", name: "Buck converter (LM2596)", category: "Power", spoken: "voltage converter",
  summary: "Turns a higher voltage into a lower one without wasting much. Set its output before you connect anything to it.",
  keywords: ["power", "buck", "converter", "step down", "regulator", "lm2596", "voltage", "supply"],
  pins: [
    { name: "IN+", x: 0, y: 1, rating: "4-40V", about: "The + of the battery or supply goes in here. It needs at least 1.5 V more than the output." },
    { name: "IN-", x: 0, y: 7, rating: "0V", about: "The - of the battery or supply goes in here." },
    { name: "OUT+", x: 17, y: 1, rating: "1.3-35V, up to 3A", about: "The lower voltage comes out here." },
    { name: "OUT-", x: 17, y: 7, rating: "0V", about: "The return path, joined to IN- inside. Join it to the board's GND too." },
  ],
  box: { x: -1, y: -0.5, w: 19, h: 9 },
  joined: [["IN-", "OUT-"]], pluggable: false, defaults: { volts: 5 },
  fields: [{ key: "volts", label: "Output", kind: "number", min: 1.3, max: 35, step: 0.1, unit: "V" }],
  /** Works out what the output gives, and how much the input has to take in for that. Rounded, so that solving settles. */
  logic({ props }, _act, see): Interaction {
    const into = see.volts("IN+") - see.volts("IN-");
    if (into < BUCK_LEAST_V) return { out: 0, ohms: 0 };
    const out = Number(Math.min(buckVolts(props), into - BUCK_DROP_V).toFixed(2)), gives = Math.max(0, see.amps("OUT+"));
    const takes = BUCK_IDLE_A + (out * gives) / (BUCK_SHARE * into);
    return { out, ohms: Number((into / takes).toPrecision(2)) };
  },
  elements: (_p, _pins, act) => [
    { kind: "R", a: "IN+", b: "IN-", ohms: Number(act.ohms) || 1e5, load: true },
    ...(Number(act.out) > 0 ? [{ kind: "V", p: "OUT+", n: "OUT-", volts: Number(act.out), rs: BUCK_OHMS, role: "supply", pin: "OUT+", limit: 3 } as const] : []),
  ],
};
/** The leg that a supply's current comes back to. */
export const minusOf = (type: string) => (type === "buck" ? "OUT-" : "-");
