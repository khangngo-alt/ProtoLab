import type { ProjectDoc } from "@protolab/shared";
import { findDef } from "../parts/registry";
import type { Interaction, PinStates } from "../parts/types";
import { buildNetlist, type Netlist } from "./netlist";
import { solve, type NetElement } from "./solver";

export interface CircuitState { pins?: Record<string, PinStates>; act?: Record<string, Interaction> }

export class Solution {
  constructor(readonly net: Netlist, readonly elements: NetElement[], readonly amps: number[], private readonly at: (n: number) => number) {}
  voltage(part: string, pin: string) { return this.at(this.net.netOf(part, pin)); }
  /** Current through the part's first element, in amps. */
  current(part: string) { const k = this.elements.findIndex((e) => e.part === part); return k < 0 ? 0 : this.amps[k]; }
  /** Every net reachable from here through real parts, not input leakage. */
  island(start: number): Set<number> {
    const seen = new Set([start]);
    for (const n of seen) for (const e of this.elements) {
      if (e.el.kind === "R" && e.el.leak) continue;
      if (e.i === n) seen.add(e.j); else if (e.j === n) seen.add(e.i);
    }
    return seen;
  }
  /** True when nothing but input leakage sets this net's voltage. */
  isFloating(part: string, pin: string) {
    const start = this.net.netOf(part, pin);
    const seen = new Set([start]);
    const queue = [start];
    for (const n of queue)
      for (const e of this.elements) {
        if (e.el.kind === "R" && e.el.leak) continue;
        if (e.i !== n && e.j !== n) continue;
        if (e.el.kind === "V") return false;
        const other = e.i === n ? e.j : e.i;
        if (!seen.has(other)) { seen.add(other); queue.push(other); }
      }
    return true;
  }
}

export function solveDoc(doc: ProjectDoc, state: CircuitState = {}, net: Netlist = buildNetlist(doc)): Solution {
  const elements: NetElement[] = [];
  for (const part of doc.parts) {
    const def = findDef(part.type);
    for (const el of def?.elements(part, state.pins?.[part.id] ?? {}, state.act?.[part.id] ?? {}) ?? []) {
      const [a, b] = el.kind === "R" ? [el.a, el.b] : el.kind === "V" ? [el.p, el.n] : [el.a, el.k];
      elements.push({ part: part.id, el, i: net.netOf(part.id, a), j: net.netOf(part.id, b) });
    }
  }
  // Voltages are relative to the board's GND, or to the first supply when there is no board.
  const sources = elements.filter((e) => e.el.kind === "V");
  const source = sources.find((e) => doc.parts.find((p) => p.id === e.part)?.type === "arduino-uno") ?? sources[0];
  const { at, amps } = solve(elements, source?.j ?? -1);
  return new Solution(net, elements, amps, at);
}
