import type { PinRef, ProjectDoc } from "@protolab/shared";
import type { PinState, PinStates } from "../parts/types";
import { buildNetlist, type Netlist } from "./netlist";
import { solveDoc, type CircuitState } from "./solveDoc";
import { solve, type NetElement } from "./solver";

export interface Reading { value: number; note?: string }

/**
 * PWM pins all switch on together, so sorting their duties splits a cycle into slices in which nothing changes.
 * Calls `each` with every pin's level during a slice and the share of the cycle it lasts.
 */
export function pwmSlices(pins: PinStates, each: (levels: PinStates, share: number) => void) {
  const duties = [...new Set([0, 1, ...Object.values(pins).flatMap((p) => (p.duty === undefined ? [] : [p.duty]))])].sort((a, b) => a - b);
  for (let i = 1; i < duties.length; i++) {
    const at = (p: PinState): PinState => (p.duty === undefined ? p : { mode: p.mode, level: p.duty >= duties[i] ? 1 : 0 });
    each(Object.fromEntries(Object.entries(pins).map(([k, p]) => [k, at(p)])), duties[i] - duties[i - 1]);
  }
}

/** What a multimeter shows with its probes on two pins. Ohms are measured as if the power were unplugged. */
export function measure(doc: ProjectDoc, mode: "volts" | "ohms", red: PinRef, black: PinRef, state: CircuitState = {}, net: Netlist = buildNetlist(doc)): Reading {
  const a = net.netOf(red.part, red.pin), b = net.netOf(black.part, black.pin);
  if (mode === "volts") {
    if (a === b) return { value: 0, note: "Both probes are on the same connection." };
    if (!solveDoc(doc, state, net).island(a).has(b)) return { value: 0, note: "These two points aren't connected by any circuit, so there is nothing to read." };
    let value = 0;
    const [board, pins] = Object.entries(state.pins ?? {})[0] ?? ["", {}];
    pwmSlices(pins, (levels, share) => {
      const s = solveDoc(doc, { act: state.act, caps: state.caps, pins: board ? { [board]: levels } : {} }, net);
      value += share * (s.voltage(red.part, red.pin) - s.voltage(black.part, black.pin));
    });
    return { value };
  }
  if (a === b) return { value: 0, note: "Directly connected." };
  const passive = solveDoc(doc, { act: state.act }, net).elements.flatMap((e): NetElement[] => (e.el.kind === "M" ? [{ ...e, el: { kind: "R", a: e.el.a, b: e.el.b, ohms: e.el.ohms } }] : e.el.kind === "R" && !e.el.leak ? [e] : []));
  const seen = new Set([a]);
  for (const n of seen) for (const e of passive) { if (e.i === n) seen.add(e.j); else if (e.j === n) seen.add(e.i); }
  if (!seen.has(b)) return { value: Infinity, note: "No path between these points." };
  const test = { part: "", i: a, j: b, el: { kind: "V", p: "", n: "", volts: 1, rs: 1, role: "supply", pin: "" } } as const;
  const { amps } = solve([test, ...passive.filter((e) => seen.has(e.i))], b);
  return { value: Math.max(0, 1 / amps[0] - 1) };
}
