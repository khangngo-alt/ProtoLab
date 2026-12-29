/** 1 is HIGH, 0 is LOW, 0.5 is a voltage the board can't call either, and -1 is a pin nothing is holding. */
export type Level = 0 | 1 | 0.5 | -1;
/** What a pin does from time `t` on, in virtual microseconds. Repeating and packed signals are one entry each, so a long recording stays small. */
export type Entry =
  | { t: number; k: "level"; v: Level }
  /** HIGH for the first `duty` of every cycle, counted from time 0. `flip` turns it upside down. */
  | { t: number; k: "pwm"; hz: number; duty: number; flip?: boolean }
  /** Bytes on a Serial wire: a start bit, eight bits from the lowest up, a stop bit. */
  | { t: number; k: "serial"; end: number; bit: number; bytes: number[] }
  /** One I2C message on one of its two wires. The first byte is the address. */
  | { t: number; k: "i2c"; end: number; bit: number; bytes: number[]; line: "sda" | "scl"; /** The pin with the other wire. */ mate: string; heard: boolean };
export interface Batch { /** Only what is new, unless `whole` is set. */ pins: Record<string, Entry[]>; restarts: number[]; whole?: boolean }
export interface Edge { t: number; v: Level }

/** How far back a recording goes, and the most changes it holds for one pin. */
export const KEEP_US = 20_000_000, KEEP_ENTRIES = 50_000;
export const restsAt = (e: Entry): Level => (e.k === "level" ? e.v : 1);

/** Bits of one I2C message, each a slot of `bit` microseconds: start, nine for every byte, stop. */
export const i2cSlots = (bytes: number) => 2 + 9 * bytes;
/** True where the receiver of byte `i` answers by pulling SDA low. */
const answered = (e: { bytes: number[]; heard: boolean }, i: number) => e.heard && !(e.bytes[0] & 1 && i === e.bytes.length - 1);

function burst(e: Extract<Entry, { k: "serial" | "i2c" }>, from: number, to: number, put: (t: number, v: Level) => void) {
  const { bit, bytes } = e;
  if (e.k === "serial") {
    for (let i = Math.max(0, Math.floor((from - e.t) / bit / 10)); i < bytes.length && e.t + i * 10 * bit < to; i++) {
      const t = e.t + i * 10 * bit;
      put(t, 0);
      for (let b = 0; b < 8; b++) put(t + (b + 1) * bit, ((bytes[i] >> b) & 1) as Level);
      put(t + 9 * bit, 1);
    }
    return;
  }
  const slots = i2cSlots(bytes.length), first = Math.max(0, Math.floor((from - e.t) / bit));
  // SDA only moves while SCL is LOW. Moving it while SCL is HIGH is what marks the start and the stop.
  for (let s = first; s < slots && e.t + s * bit < to; s++) {
    const t = e.t + s * bit;
    if (e.line === "scl") { if (s) put(t, 0); put(t + bit / 2, 1); continue; }
    if (!s) { put(t, 1); put(t + bit / 2, 0); }
    else if (s === slots - 1) { put(t + bit / 4, 0); put(t + bit * 0.75, 1); }
    else { const i = Math.floor((s - 1) / 9), b = (s - 1) % 9; put(t + bit / 4, (b === 8 ? (answered(e, i) ? 0 : 1) : (bytes[i] >> (7 - b)) & 1) as Level); }
  }
}

/** The entry in force at a time: the last one that began by then. -1 when the recording starts later. */
export function entryAt(entries: Entry[], t: number): number {
  let lo = 0, hi = entries.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (entries[mid].t <= t) lo = mid + 1; else hi = mid; }
  return lo - 1;
}

/** The exact changes between two moments, starting with the level at `from`. */
export function edges(entries: Entry[], from: number, to: number): Edge[] {
  const out: Edge[] = [];
  for (let i = Math.max(0, entryAt(entries, from)); i < entries.length && entries[i].t < to; i++) expand(entries, i, from, to, (t, v) => {
    if (t >= to) return;
    const last = out.at(-1);
    // Anything before the window only decides the level it opens with.
    if (t <= from && last) { last.v = v; return; }
    if (last?.v !== v) out.push({ t: Math.max(t, from), v });
  });
  return out;
}
/** Hands over the changes one entry makes within the window, up to where the next entry begins. */
export function expand(entries: Entry[], i: number, from: number, to: number, put: (t: number, v: Level) => void) {
  const e = entries[i], end = Math.min(to, entries[i + 1]?.t ?? Infinity), start = Math.max(from, e.t);
  if (e.k === "level") return put(e.t, e.v);
  if (e.k !== "pwm") { if (e.k === "i2c" || from > e.t) put(e.t, 1); return burst(e, from, end, put); }
  const period = 1e6 / e.hz, [up, down] = e.flip ? [0, 1] as const : [1, 0] as const;
  let n = Math.floor(start / period + 1e-9);
  put(start, start - n * period < e.duty * period - 1e-6 ? up : down);
  for (; n * period < end; n++) for (const [t, v] of [[n * period, up], [(n + e.duty) * period, down]] as const) if (t > start && t < end) put(t, v);
}

/** The first moment after `after` when a pin arrives at a level. */
export function firstTurn(entries: Entry[], to: 0 | 1, after: number, before: number): number | null {
  const list = edges(entries, after, before);
  for (let i = 1; i < list.length; i++) if (list[i].v === to && list[i].t > after) return list[i].t;
  return null;
}

/** Drops what is too old. The entry still in force at the cut-off stays. */
export function trim(entries: Entry[], now: number): number {
  const old = Math.max(entryAt(entries, now - KEEP_US), entries.length - KEEP_ENTRIES);
  // In batches, because removing from the front of a long list is slow.
  if (old < 2000 && !(old > 0 && entries[old].t < now - KEEP_US * 1.25)) return 0;
  entries.splice(0, old);
  return old;
}

/** Keeps the history of every pin while a sketch runs. */
export class Recorder {
  readonly pins: Record<string, Entry[]> = {};
  restarts: number[] = [];
  private sent: Record<string, number> = {};
  private sentRestarts = 0;
  /** Pins whose signal comes from a library rather than from their level. */
  private readonly owned = new Set<string>();

  /** The pin's state from time `t`, as the circuit has it. */
  level(pin: string, t: number, v: Level) { if (!this.owned.has(pin)) this.put(pin, { t, k: "level", v }); }
  pwm(pin: string, t: number, hz: number, duty: number, flip = false) { if (!this.owned.has(pin)) this.put(pin, { t, k: "pwm", hz, duty, ...(flip && { flip }) }); }
  /** From here on only a library speaks for this pin, starting at this level. */
  own(pin: string, t: number, v: Level) { this.owned.add(pin); this.put(pin, { t, k: "level", v }); }
  free(pin: string) { this.owned.delete(pin); }
  owns(pin: string) { return this.owned.has(pin); }
  /** Adds something whatever the circuit says, such as bytes going out. */
  put(pin: string, e: Entry) {
    const list = (this.pins[pin] ??= []), last = list.at(-1);
    if (last) {
      // Bytes can be booked ahead of the clock. Whatever comes next waits for them.
      const busy = "end" in last ? last.end : last.t;
      if (e.t < busy) { if ("end" in e) e.end += busy - e.t; e.t = busy; }
      if (e.k === "level" && restsAt(last) === e.v && last.k !== "pwm") return;
      if (e.k === "pwm" && last.k === "pwm" && last.hz === e.hz && last.duty === e.duty && last.flip === e.flip) return;
    }
    list.push(e);
    if (list.length > KEEP_ENTRIES + 2000 || (list.length & 1023) === 0) this.age(pin, e.t);
  }
  private age(pin: string, now: number) { this.sent[pin] = Math.max(0, (this.sent[pin] ?? 0) - trim(this.pins[pin], now)); }
  /** The board starts over, so no library holds a pin any more. */
  restart(t: number) { this.restarts.push(t); this.owned.clear(); }
  /** What was added since the last call, or everything. */
  take(whole = false): Batch {
    const pins: Record<string, Entry[]> = {};
    for (const pin in this.pins) {
      const from = whole ? 0 : this.sent[pin] ?? 0, list = this.pins[pin];
      if (list.length > from) pins[pin] = list.slice(from);
      this.sent[pin] = list.length;
    }
    const restarts = this.restarts.slice(whole ? 0 : this.sentRestarts);
    this.sentRestarts = this.restarts.length;
    return { pins, restarts, ...(whole && { whole }) };
  }
}
