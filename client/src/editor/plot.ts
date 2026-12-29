/** What the serial plotter has collected so far. */
export interface Plot { /** Series names, in the order they first appeared. */ names: string[]; samples: { n: number; at: Record<string, number> }[]; /** Text after the last line break. */ rest: string; count: number; /** More series than can be told apart. */ dropped: boolean }
export const emptyPlot: Plot = { names: [], samples: [], rest: "", count: 0, dropped: false };
export const MAX_SERIES = 6;
const KEEP = 500;
const NUMBER = /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i;

/** "512", "20.5, 61", "1 2 3" or "knob:512 light:80". Null when any piece isn't a number, so messages are left out. */
export function parseLine(line: string): [name: string, value: number][] | null {
  const pieces = line.trim().replace(/\s*[:=]\s*/g, ":").split(/[\s,;]+/).filter(Boolean);
  if (!pieces.length) return null;
  const out: [string, number][] = [];
  for (const [i, piece] of pieces.entries()) {
    const cut = piece.lastIndexOf(":"), name = piece.slice(0, Math.max(0, cut)), value = piece.slice(cut + 1);
    if (!NUMBER.test(value) || cut === 0) return null;
    out.push([name || `Value ${i + 1}`, Number(value)]);
  }
  return out;
}

export function feed(plot: Plot, text: string): Plot {
  const lines = (plot.rest + text).split(/\r?\n/), rest = lines.pop()!.slice(-1000);
  const names = [...plot.names], samples = [...plot.samples];
  let { count, dropped } = plot;
  for (const line of lines) {
    const values = parseLine(line);
    if (!values) continue;
    const at: Record<string, number> = {};
    for (const [name, v] of values) {
      if (!names.includes(name)) { if (names.length >= MAX_SERIES) { dropped = true; continue; } names.push(name); }
      at[name] = v;
    }
    samples.push({ n: count++, at });
  }
  return { names, samples: samples.slice(-KEEP), rest, count, dropped };
}

/** Round numbers that cover the range, about `want` of them. */
export function ticks(lo: number, hi: number, want = 4): number[] {
  if (lo === hi) { const pad = Math.abs(lo) * 0.1 || 1; lo -= pad; hi += pad; }
  const raw = (hi - lo) / want, mag = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 5, 10].map((k) => k * mag).find((s) => s >= raw)!;
  const first = Math.floor(lo / step), last = Math.ceil(hi / step);
  return Array.from({ length: last - first + 1 }, (_, i) => Number(((first + i) * step).toPrecision(12)));
}
