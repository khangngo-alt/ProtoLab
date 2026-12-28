import type { PartDefinition } from "./types";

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
