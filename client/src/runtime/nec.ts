/** The NEC code that most cheap remotes use. Times are in microseconds. */
const LEAD = 9000, GAP = 4500, AGAIN = 2250, MARK = 562.5, SPACE = { 0: 562.5, 1: 1687.5 } as const;
/** From the start of one message to the start of the next, while a button is held. */
export const NEC_EVERY_US = 110_000;
export interface NecMessage { address: number; command: number; /** All 32 bits, the first one lowest. */ raw: number; /** The button is still held. */ again: boolean }

/** How long the light is on, off, on and so forth for one message. */
export function necPulses(code: number, again: boolean, address = 0): number[] {
  if (again) return [LEAD, AGAIN, MARK];
  const bits = [address, ~address & 255, code, ~code & 255].flatMap((b) => Array.from({ length: 8 }, (_, i) => ((b >> i) & 1) as 0 | 1));
  return [LEAD, GAP, ...bits.flatMap((b) => [MARK, SPACE[b]]), MARK];
}

const near = (us: number, want: number) => Math.abs(us - want) < want * 0.25;
/** Turns a receiver's flanks back into numbers, the way the libraries do. */
export class NecReader {
  private since = -Infinity;
  private raw = 0;
  /** Bits so far, or -1 while waiting for a start. */
  private count = -1;
  private last: NecMessage | null = null;
  /** Tell it about every change of the pin. A message comes back with its last flank. */
  edge(level: 0 | 1, at: number): NecMessage | null {
    const us = at - this.since, before = this.was;
    this.since = at; this.was = level === 1 ? us : 0;
    if (level === 1) { // a flash just ended
      if (this.count === 32) { this.count = -1; const { raw } = this; if ((((raw >>> 16) ^ (raw >>> 24)) & 255) !== 255) return null; const low = raw & 0xffff, address = ((low ^ (low >> 8)) & 255) === 255 ? low & 255 : low; return (this.last = { address, command: (raw >>> 16) & 255, raw, again: false }); }
      if (this.count === -2) { this.count = -1; return this.last && { ...this.last, again: true }; }
      if (!near(us, MARK)) this.count = -1;
      return null;
    }
    if (near(before, LEAD)) { this.count = near(us, GAP) ? 0 : near(us, AGAIN) ? -2 : -1; this.raw = 0; return null; }
    if (this.count >= 0) { const one = near(us, SPACE[1]); if (!one && !near(us, SPACE[0])) { this.count = -1; return null; } if (one) this.raw = (this.raw | (1 << this.count)) >>> 0; this.count++; }
    return null;
  }
  /** How long the last flash was. */
  private was = 0;
}
