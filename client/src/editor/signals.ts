import { edges, entryAt, type Edge, type Entry, type Level } from "../runtime/signals";

/** 170 -> "170 µs", 1500 -> "1.5 ms". */
export function time(us: number): string {
  const [v, unit] = us >= 999_950 ? [us / 1e6, "s"] : us >= 999.95 ? [us / 1000, "ms"] : [us, "µs"];
  return `${Number(v.toPrecision(v >= 100 ? 4 : 3))} ${unit}`;
}
export const hertz = (hz: number) => (hz >= 9995 ? `${Number((hz / 1000).toPrecision(3))} kHz` : `${Number(hz.toPrecision(3))} Hz`);

export interface Pulse {
  v: Level; from: number; to: number;
  /** Set when the signal repeats evenly around here. */
  hz?: number; /** Share of the time it is HIGH, 0 to 1. */ duty?: number;
}
const LOOK = [200, 5000, 100_000, 2_500_000];
/** The pulse under a moment, and how often it comes back. Null outside the recording. A pulse still going on ends at `now`. */
export function pulseAt(entries: Entry[], t: number, now: number): Pulse | null {
  if (!entries.length || t < entries[0].t || t > now) return null;
  let best: Pulse | null = null;
  // Most pulses are short, so look nearby first.
  for (const reach of LOOK) {
    const from = Math.max(entries[0].t, t - reach), to = Math.min(now, t + reach), list = edges(entries, from, to);
    let i = list.length - 1;
    while (i > 0 && list[i].t > t) i--;
    // The first edge is only where the window opens, unless the recording begins there.
    const began = i > 0 || from === entries[0].t, ended = i + 1 < list.length;
    best = { v: list[i].v, from: list[i].t, to: list[i + 1]?.t ?? to };
    if (!(began && ended) && !(from === entries[0].t && to === now)) continue;
    // Two cycles in a row have to match. A cycle is a HIGH and a LOW, starting with either.
    const cycle = (k: number) => (k > 0 && k + 2 < list.length && list[k].v + list[k + 1].v === 1 && list[k].v !== 0.5 ? list[k + 2].t - list[k].t : NaN);
    const same = (a: number, b: number) => Math.abs(a - b) < a * 0.03;
    const k = [i, i - 1].find((n) => same(cycle(n), cycle(n + 1)) || same(cycle(n), cycle(n - 1)));
    if (k !== undefined) Object.assign(best, { hz: 1e6 / cycle(k), duty: (list[k].v === 1 ? list[k + 1].t - list[k].t : list[k + 2].t - list[k + 1].t) / cycle(k) });
    // Bytes rarely repeat, and there are a great many of them, so don't search far.
    else if (!(from === entries[0].t && to === now) && !(reach >= 5000 && "end" in entries[entryAt(entries, t)])) continue;
    break;
  }
  return best;
}

export interface Said { t: number; end: number; text: string; /** Nobody answered, or the byte makes no sense. */ bad?: boolean; /** Where it stands in an I2C message. */ role?: "to" | "from" | "byte"; byte?: number }
const hex = (n: number) => `0x${n.toString(16).toUpperCase().padStart(2, "0")}`;
const letter = (b: number) => (b === 10 ? "\\n" : b === 13 ? "\\r" : b === 32 ? "space" : b > 32 && b < 127 ? String.fromCharCode(b) : hex(b));
/** The level at each of a rising list of moments. */
function reader(list: Edge[]) { let i = 0; return (t: number) => { while (i + 1 < list.length && list[i + 1].t <= t) i++; return list[i]?.v; }; }

/** Reads bytes off a Serial wire by timing its bits, as the computer at the other end does. */
export function readSerial(list: Edge[], bit: number): (Said & { byte: number })[] {
  const out: (Said & { byte: number })[] = [], at = reader(list);
  let free = -Infinity;
  for (let i = 1; i < list.length; i++) {
    const { t, v } = list[i];
    if (v !== 0 || list[i - 1].v !== 1 || t < free - bit / 4) continue;
    let byte = 0;
    for (let b = 0; b < 8; b++) if (at(t + (b + 1.5) * bit) === 1) byte |= 1 << b;
    const stop = at(t + 9.5 * bit) === 1;
    free = t + 10 * bit;
    out.push({ t, end: free, byte, text: stop ? letter(byte) : "?", ...(!stop && { bad: true }) });
  }
  return out;
}

/** Reads I2C off its two wires: a start, then nine bits a byte, the last of them the answer. */
export function readI2c(sda: Edge[], scl: Edge[]): (Said & { byte: number })[] {
  const out: (Said & { byte: number })[] = [], all = [...sda.slice(1).map((e) => ({ ...e, clock: false })), ...scl.slice(1).map((e) => ({ ...e, clock: true }))].sort((a, b) => a.t - b.t);
  let data = sda[0]?.v, clock = scl[0]?.v, bits: number[] | null = null, began = 0, first = true;
  for (const e of all) {
    if (!e.clock) {
      data = e.v;
      if (clock === 1) { bits = e.v === 0 ? [] : null; first = true; }
      continue;
    }
    clock = e.v;
    if (clock === 0 && bits && !bits.length) began = e.t;
    if (clock !== 1 || !bits) continue;
    bits.push(data === 0 ? 0 : 1);
    if (bits.length < 9) continue;
    const byte = bits.slice(0, 8).reduce((n, b) => n * 2 + b, 0), quiet = bits[8] === 1, end = e.t + (e.t - began) / 17;
    if (first) out.push({ t: began, end, byte, role: byte & 1 ? "from" : "to", text: `${byte & 1 ? "from" : "to"} ${hex(byte >> 1)}${quiet ? ", nobody answered" : ""}`, ...(quiet && { bad: true }) });
    else out.push({ t: began, end, byte, role: "byte", text: hex(byte) });
    first = false; bits = [];
  }
  return out;
}

/** The bit length in use on a pin around a moment, when a library is sending bytes there. */
export function bitAt(entries: Entry[], from: number, to: number): Extract<Entry, { k: "serial" | "i2c" }> | null {
  for (let i = Math.max(0, entryAt(entries, from)); i < entries.length && entries[i].t < to; i++) { const e = entries[i]; if ((e.k === "serial" || e.k === "i2c") && e.end > from) return e; }
  return null;
}
/** The messages sent between two moments, taken from what is stored. For views too wide to read each byte. */
export function bursts(entries: Entry[], from: number, to: number): Said[] {
  const out: Said[] = [];
  for (let i = Math.max(0, entryAt(entries, from)); i < entries.length && entries[i].t < to; i++) {
    const e = entries[i];
    if (!("end" in e) || e.end <= from) continue;
    if (e.k === "i2c") out.push({ t: e.t, end: e.end, text: `${hex(e.bytes[0] >> 1)}${e.heard ? "" : " no answer"}`, ...(!e.heard && { bad: true }) });
    else out.push({ t: e.t, end: e.end, text: e.bytes.slice(0, 60).map((b) => (b === 32 ? " " : b === 13 || b === 10 ? "" : letter(b))).join("") });
  }
  return out;
}
/** Everything readable on a pin between two moments. SDA needs its clock to make sense. */
export function decode(pins: Record<string, Entry[]>, pin: string, from: number, to: number): Said[] {
  const own = pins[pin], kind = own && bitAt(own, from, to);
  if (!kind) return [];
  // Start at the front of whatever is under way, or its bits would be misread.
  const lead = entryAt(own, from), e = own[lead], start = e && "end" in e && e.end > from ? e.t - kind.bit : from;
  if (kind.k === "serial") {
    // Bytes are a fixed length, so one far into a long message can be found without reading the rest.
    const skip = e?.k === "serial" && e.end > from ? Math.max(0, Math.floor((from - e.t) / kind.bit / 10)) : 0;
    return readSerial(edges(own, start + skip * 10 * kind.bit - (skip ? kind.bit / 2 : 0), to), kind.bit).filter((s) => s.end > from);
  }
  if (kind.line !== "sda" || !pins[kind.mate]) return [];
  return readI2c(edges(own, start, to), edges(pins[kind.mate], start, to)).filter((s) => s.end > from);
}

/** Everything there is to say about one moment on one pin, in a sentence. */
export function sayAt(pins: Record<string, Entry[]>, pin: string, t: number, now: number): string {
  const list = pins[pin], e = list?.[entryAt(list, t)], p = list && pulseAt(list, t, now);
  if (!p) return "Nothing recorded here";
  if (p.v === -1) return "Nothing holds this pin HIGH or LOW";
  if (p.v === 0.5) return "Between LOW and HIGH, so it could read as either";
  const word = p.v ? "HIGH" : "LOW", byte = "end" in e && t < e.end ? decode(pins, pin, t, t + 0.01)[0] : undefined;
  if (byte) return `${byte.text === "\\n" ? "new line" : byte.text}${byte.role ? "" : `, byte ${byte.byte}`}, ${word} for ${time(p.to - p.from)}`;
  return `${word} for ${time(p.to - p.from)}${p.to >= now ? " so far" : ""}${p.hz ? `, ${hertz(p.hz)}, HIGH ${Math.round(p.duty! * 100)}% of the time` : ""}`;
}
/** Where to start a live view so that a repeating signal seems to stand still: at a moment the pin goes HIGH. */
export function steady(entries: Entry[], now: number, span: number): number | null {
  const list = edges(entries, Math.max(0, now - span * 3), now - span * 0.9);
  for (let i = list.length - 1; i > 0; i--) if (list[i].v === 1) return list[i].t - span * 0.1;
  return null;
}
