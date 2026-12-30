import type { ProjectDoc } from "@protolab/shared";
import { boardSpec, findDef } from "../parts/registry";
import type { Interaction, PinStates } from "../parts/types";
import { buildNetlist, type Netlist } from "./netlist";
import { solve, type NetElement } from "./solver";

export interface CircuitState { pins?: Record<string, PinStates>; act?: Record<string, Interaction>; /** Volts stored in each capacitor right now. Left out, capacitors are taken as fully settled. */ caps?: Record<string, number> }

/** Short enough that no capacitor changes noticeably. */
const INSTANT_S = 1e-7;

export class Solution {
  constructor(readonly net: Netlist, readonly elements: NetElement[], readonly amps: number[], private readonly at: (n: number) => number, private readonly ground: number) {}
  /** The same circuit `dt` seconds later, starting from these capacitor voltages. */
  after(dt: number, caps: Record<string, number>): Solution {
    const { at, amps } = solve(this.elements, this.ground, { dt, stored: this.elements.map((e) => caps[e.part] ?? 0) });
    return new Solution(this.net, this.elements, amps, at, this.ground);
  }
  /** The voltages at this instant, with each capacitor holding what it has stored. */
  instant(caps: Record<string, number>) { return this.after(INSTANT_S, caps); }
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

/** Chips feed their outputs back into the circuit, so solving repeats until they agree. This many rounds covers a chain of them. */
const ROUNDS = 10;

export function solveDoc(doc: ProjectDoc, state: CircuitState = {}, net: Netlist = buildNetlist(doc)): Solution {
  const chips = doc.parts.filter((p) => findDef(p.type)?.logic);
  let decided: Record<string, Interaction> = {}, s = solveOnce(doc, state, decided, net);
  for (let k = 0; chips.length && k < ROUNDS; k++) {
    const next = Object.fromEntries(chips.map((p) => [p.id, findDef(p.type)!.logic!(p, state.act?.[p.id] ?? {}, {
      volts: (pin) => s.voltage(p.id, pin),
      drivenWith: (pin, ref) => !s.isFloating(p.id, pin) && s.island(net.netOf(p.id, ref)).has(net.netOf(p.id, pin)),
      amps: (pin) => { const i = s.elements.findIndex((e) => e.part === p.id && e.el.kind === "V" && e.el.pin === pin); return i < 0 ? 0 : s.amps[i]; },
    })]));
    if (JSON.stringify(next) === JSON.stringify(decided)) break;
    decided = next;
    s = solveOnce(doc, state, decided, net);
  }
  return state.caps ? s.instant(state.caps) : s;
}

function solveOnce(doc: ProjectDoc, state: CircuitState, decided: Record<string, Interaction>, net: Netlist): Solution {
  const elements: NetElement[] = [];
  for (const part of doc.parts) {
    const act = state.act?.[part.id] ?? {}, chip = decided[part.id];
    for (const el of findDef(part.type)?.elements(part, state.pins?.[part.id] ?? {}, chip ? { ...act, ...chip } : act) ?? []) {
      const [a, b] = el.kind === "V" ? [el.p, el.n] : el.kind === "D" ? [el.a, el.k] : [el.a, el.b];
      elements.push({ part: part.id, el, i: net.netOf(part.id, a), j: net.netOf(part.id, b) });
    }
  }
  // Voltages are relative to the board's GND, or to the first supply when there is no board.
  const sources = elements.filter((e) => e.el.kind === "V" && e.el.role !== "signal");
  const source = sources.find((e) => boardSpec(doc.parts.find((p) => p.id === e.part)?.type)) ?? sources[0];
  const ground = source?.j ?? -1, { at, amps } = solve(elements, ground);
  return new Solution(net, elements, amps, at, ground);
}
