import type { Element } from "../parts/types";

export type NetElement = { part: string; el: Element; i: number; j: number };

const GMIN = 1e-9;
const LED_OFF_S = 1e-9;
/** A current-limited source is a current source with a very large parallel resistance. */
const LIMIT_S = 1e-7;

const CAP_OPEN_S = 1e-12;
/** Moves a circuit with capacitors forward: by how many seconds, and the volts each element had stored (0 for other kinds). */
export interface Step { dt: number; stored: number[] }

/**
 * DC operating point by nodal analysis. Every source has series resistance, so the matrix is never
 * singular, even with a supply shorted to itself. LEDs are piecewise linear and iterated to a steady on/off state.
 * Without a `step`, capacitors are settled and pass nothing. With one they follow backward Euler, which can't blow up.
 * Element current is positive from i to j (through a source: out of its + terminal).
 */
export function solve(elements: NetElement[], ground: number, step?: Step) {
  const index = new Map<number, number>();
  // An unconnected input is a node by itself, sitting at 0 V. Leaving those out keeps the matrix small.
  const uses = new Map<number, number>();
  for (const e of elements) for (const n of [e.i, e.j]) uses.set(n, (uses.get(n) ?? 0) + 1);
  const idle = elements.map((e) => e.el.kind === "R" && !!e.el.leak && uses.get(e.i) === 1);
  elements.forEach((e, k) => { if (!idle[k]) for (const n of [e.i, e.j]) if (n !== ground && !index.has(n)) index.set(n, index.size); });
  const size = index.size;
  const on = elements.map(() => false);
  let volts: Float64Array = new Float64Array(size);
  const at = (n: number) => { const k = index.get(n); return k === undefined ? 0 : volts[k]; };

  // For a source, `on` means it is limiting current; for an LED, that it is conducting.
  const linear = (e: NetElement, isOn: boolean, k: number): { g: number; emf: number } => {
    switch (e.el.kind) {
      case "R": return { g: 1 / e.el.ohms, emf: 0 };
      case "V": return isOn ? { g: LIMIT_S, emf: e.el.limit! / LIMIT_S } : { g: 1 / e.el.rs, emf: e.el.volts };
      case "C": return step ? { g: e.el.farads / step.dt, emf: -step.stored[k] } : { g: CAP_OPEN_S, emf: 0 };
      case "M": return { g: 1 / e.el.ohms, emf: -e.el.emf };
      case "D": return isOn ? { g: 1 / e.el.rs, emf: -e.el.vf } : { g: LED_OFF_S, emf: 0 };
    }
  };

  const maxPasses = 20 + 4 * elements.length;
  for (let pass = 0; pass < maxPasses; pass++) {
    const m = Array.from({ length: size }, () => new Float64Array(size + 1));
    for (let k = 0; k < size; k++) m[k][k] = GMIN;
    elements.forEach((e, k) => {
      if (e.i === e.j || idle[k]) return;
      const { g, emf } = linear(e, on[k], k);
      // Branch current i->j is g*(Vi - Vj + emf) for passives; a source pushes emf out of i.
      const inject = e.el.kind === "V" ? g * emf : -g * emf;
      const a = index.get(e.i), b = index.get(e.j);
      if (a !== undefined) { m[a][a] += g; m[a][size] += inject; }
      if (b !== undefined) { m[b][b] += g; m[b][size] -= inject; }
      if (a !== undefined && b !== undefined) { m[a][b] -= g; m[b][a] -= g; }
    });
    volts = gauss(m, size);

    const wrong: number[] = [];
    elements.forEach((e, k) => {
      if (e.el.kind === "V" && e.el.limit !== undefined) {
        // Leaves limiting once the load would let the voltage rise past its setting.
        const v = at(e.i) - at(e.j);
        if (on[k] ? v > e.el.volts : (e.el.volts - v) / e.el.rs > e.el.limit * (1 + 1e-6)) wrong.push(k);
      }
      if (e.el.kind === "D" && on[k] !== at(e.i) - at(e.j) > e.el.vf) wrong.push(k);
    });
    if (!wrong.length) break;
    // Flip all at once while far from the answer, then one at a time so the iteration cannot oscillate.
    for (const k of pass < 10 ? wrong : wrong.slice(0, 1)) on[k] = !on[k];
  }

  const amps = elements.map((e, k) => {
    const { g, emf } = linear(e, on[k], k);
    const v = at(e.i) - at(e.j);
    return e.el.kind === "V" ? g * (emf - v) : g * (v + emf);
  });
  return { at, amps };
}

function gauss(m: Float64Array[], n: number): Float64Array {
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
    [m[c], m[p]] = [m[p], m[c]];
    for (let r = c + 1; r < n; r++) {
      const f = m[r][c] / m[c][c];
      if (f) for (let k = c; k <= n; k++) m[r][k] -= f * m[c][k];
    }
  }
  const x = new Float64Array(n);
  for (let r = n - 1; r >= 0; r--) {
    let s = m[r][n];
    for (let k = r + 1; k < n; k++) s -= m[r][k] * x[k];
    x[r] = s / m[r][r];
  }
  return x;
}
