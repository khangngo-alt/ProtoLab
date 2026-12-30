import type { Part, ProjectDoc } from "@protolab/shared";
import type { Netlist } from "../circuit/netlist";
import { boardPart, boardSpec, findDef } from "../parts/registry";
import { route, type Job, type Port, type Pt } from "./route";
import { captions, prefixOf, STEP, symbolOf, type Box, type Dir, type Symbol, type Terminal, type Turn } from "./symbols";

/** A symbol in place of a long wire: GND, a supply such as 5V, or a name that two ends share. */
export interface Flag extends Pt { part: string; terminal: string; dir: Dir; text: string }
export interface DrawnWire { part: string; terminal: string; points: Pt[] }
export interface DrawnNet { id: number; kind: "signal" | "power" | "gnd"; name: string; wires: DrawnWire[]; flags: Flag[]; dots: Pt[]; /** Every terminal on it. */ ends: { part: string; terminal: string }[] }
export interface PlacedSymbol extends Symbol { /** R1, D2 and so on. */ name: string }
export interface Diagram { symbols: PlacedSymbol[]; nets: DrawnNet[]; box: Box }

interface Link { part: string; terminal: Terminal }
const sign = (d: Dir) => (d === "left" ? -1 : d === "right" ? 1 : 0);
/** The room a symbol needs, with its name, its value and what hangs off its terminals. */
const room = (s: Symbol): Box => {
  const text = captions(s).flatMap((b) => [Math.floor(b.x), Math.ceil(b.x + b.w)]);
  const xs = [s.body.x, s.body.x + s.body.w, ...text, ...s.terminals.map((t) => t.x + 2 * STEP[t.dir].x)], ys = [s.body.y - 2, s.body.y + s.body.h + 2, ...s.terminals.map((t) => t.y + 2 * STEP[t.dir].y)];
  const x = Math.min(...xs), y = Math.min(...ys); return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
};
const hits = (a: Box, b: Box, gap: number) => a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;
const around = (all: Box[]): Box => { if (!all.length) return { x: 0, y: 0, w: 0, h: 0 }; const x = Math.min(...all.map((b) => b.x)), y = Math.min(...all.map((b) => b.y)); return { x, y, w: Math.max(...all.map((b) => b.x + b.w)) - x, h: Math.max(...all.map((b) => b.y + b.h)) - y }; };

/** The whole schematic for a project: symbols where they were put, or else arranged, and the wires between them. */
export function diagram(doc: ProjectDoc, net: Netlist): Diagram {
  const parts = doc.parts.filter((p) => { const d = findDef(p.type); return d && !d.isBreadboard; }), board = boardPart(doc), io = boardSpec(board?.type)?.io ?? [];
  const nets = new Map<number, Link[]>();
  for (const p of parts) for (const terminal of symbolOf(p, 0).terminals) { const n = net.netOf(p.id, terminal.pins[0]), l = nets.get(n); if (l) l.push({ part: p.id, terminal }); else nets.set(n, [{ part: p.id, terminal }]); }
  for (const [n, l] of nets) if (l.length < 2) nets.delete(n);
  const kindOf = (links: Link[]): DrawnNet["kind"] => {
    const mine = links.filter((l) => l.part === board?.id && !io.includes(l.terminal.key));
    return mine.some((l) => l.terminal.label === "GND") ? "gnd" : mine.some((l) => /^(5V|3V3|VIN|VBUS|VSYS)/.test(l.terminal.key)) ? "power" : "signal";
  };
  const kinds = new Map([...nets].map(([n, l]) => [n, kindOf(l)])), wired = [...nets].filter(([n]) => kinds.get(n) === "signal");

  const placed = arrange(parts, board?.id, wired.map(([, l]) => l), doc.schematic ?? {}), byId = new Map(placed.map((s) => [s.id, s])), count = new Map<string, number>();
  const symbols = parts.map((p): PlacedSymbol => { const prefix = prefixOf(p.type), n = (count.get(prefix) ?? 0) + 1; count.set(prefix, n); return { ...byId.get(p.id)!, name: `${prefix}${n}` }; });

  const where = (l: Link) => ({ part: l.part, t: byId.get(l.part)!.terminals.find((t) => t.key === l.terminal.key)! });
  const flag = ({ part, t }: ReturnType<typeof where>, text: string): Flag => ({ part, terminal: t.key, x: t.x, y: t.y, dir: t.dir, text });
  const drawn: DrawnNet[] = [], kept: Pt[] = [], jobs: Job[] = [];
  for (const [id, links] of nets) {
    const kind = kinds.get(id)!, ends = links.map(where), pin = links.find((l) => l.part === board?.id && (kind !== "signal") === !io.includes(l.terminal.key));
    const name = kind === "gnd" ? "GND" : pin?.terminal.label ?? `N${id}`;
    drawn.push({ id, kind, name, wires: [], dots: [], flags: kind === "signal" ? [] : ends.map((e) => flag(e, name)), ends: ends.map((e) => ({ part: e.part, terminal: e.t.key })) });
    if (kind === "signal") jobs.push({ net: id, ports: ends.map(({ part, t }): Port => ({ id: `${part}\u0000${t.key}`, x: t.x, y: t.y, dir: t.dir })) });
    else for (const { t } of ends) { const d = STEP[t.dir]; kept.push(...[1, 2].map((n) => ({ x: t.x + d.x * n, y: t.y + d.y * n })), ...(kind === "gnd" && d.y === 0 ? [{ x: t.x + d.x, y: t.y + 1 }] : [])); }
  }
  // Terminals with nothing on them, or with a flag, are still in the way of other wires.
  const busy = new Set(jobs.flatMap((j) => j.ports.map((p) => p.id)));
  for (const s of symbols) for (const t of s.terminals) if (!busy.has(`${s.id}\u0000${t.key}`)) kept.push({ x: t.x, y: t.y });
  const ways = route(jobs, symbols.map((s) => s.body), kept, symbols.flatMap(captions));
  let unnamed = 0;
  for (const n of drawn) {
    const way = ways.get(n.id); if (!way) continue;
    if (/^N\d+$/.test(n.name)) n.name = `N${++unnamed}`;
    n.dots = way.dots; n.wires = way.wires.map((w) => { const [part, terminal] = w.port.split("\u0000"); return { part, terminal, points: w.points }; });
    // Where no wire fits, both ends get the same name instead.
    if (way.lost.length) n.flags = [way.wires.length ? n.ends.find((e) => way.wires[0].port === `${e.part}\u0000${e.terminal}`)! : n.ends[0], ...way.lost.map((id) => { const [part, terminal] = id.split("\u0000"); return { part, terminal }; })].map((e) => flag({ part: e.part, t: byId.get(e.part)!.terminals.find((t) => t.key === e.terminal)! }, n.name));
  }
  const lines = drawn.flatMap((n) => n.wires.flatMap((w) => w.points.map((p) => ({ ...p, w: 0, h: 0 }))));
  return { symbols, nets: drawn, box: around([...symbols.map(room), ...lines]) };
}

/** Finds a place for every symbol that has none. The board goes in the middle, and what its pins lead to goes out from it, step by step. */
function arrange(parts: Part[], board: string | undefined, wired: Link[][], saved: NonNullable<ProjectDoc["schematic"]>): Symbol[] {
  const done = new Map<string, Symbol>(), byId = new Map(parts.map((p) => [p.id, p]));
  const near = new Map<string, { own: Terminal; to: string; there: Terminal }[]>(parts.map((p) => [p.id, []]));
  for (const links of wired) for (const a of links) for (const b of links) if (a.part !== b.part) near.get(a.part)!.push({ own: a.terminal, to: b.part, there: b.terminal });
  for (const p of parts) if (saved[p.id]) { const { x, y, turn } = saved[p.id]; done.set(p.id, symbolOf(p, turn, { x: Math.round(x), y: Math.round(y) })); }
  /** Turned so that the terminal the neighbour uses looks its way. `side` is where the symbol goes: 1 is right of the neighbour. */
  const facing = (p: Part, from: string, side: number): Symbol => {
    const best = ([0, 180, 90, 270] as Turn[]).map((turn) => { const s = symbolOf(p, turn); return { s, score: near.get(p.id)!.filter((l) => l.to === from).reduce((n, l) => n + (sign(s.terminals.find((t) => t.key === l.own.key)!.dir) === -side ? 1 : 0), 0) - (turn % 180 ? 0.5 : 0) }; });
    return best.reduce((a, b) => (b.score > a.score ? b : a)).s;
  };
  const shift = (s: Symbol, x: number, y: number) => symbolOf(byId.get(s.id)!, s.turn, { x: s.x + x, y: s.y + y });

  if (done.size) {
    for (const p of parts) {
      if (done.has(p.id)) continue;
      const link = near.get(p.id)!.find((l) => done.has(l.to)), there = link && done.get(link.to)!.terminals.find((t) => t.key === link.there.key)!, side = there ? sign(there.dir) || 1 : 1;
      const s = link ? facing(p, link.to, side) : symbolOf(p, 0), own = link && s.terminals.find((t) => t.key === link.own.key)!, all = around([...done.values()].map(room));
      const want = own ? { x: there!.x + side * 4 - own.x, y: there!.y - own.y } : { x: all.x - room(s).x, y: all.y + all.h + 2 - room(s).y };
      const taken = [...done.values()].map(room), free = (x: number, y: number) => { const r = room(shift(s, x, y)); return !taken.some((t) => hits(r, t, 1)); };
      search: for (let r = 0; ; r += 2) for (let dy = -r; dy <= r; dy += 2) for (let dx = -r; dx <= r; dx += 2) if (Math.max(Math.abs(dx), Math.abs(dy)) === r && free(want.x + dx, want.y + dy)) { done.set(p.id, shift(s, want.x + dx, want.y + dy)); break search; }
    }
    return parts.map((p) => done.get(p.id)!);
  }

  // One group for everything that wires hold together, starting with the board's.
  const left = new Set(parts.map((p) => p.id)), rank = (p: Part) => (p.id === board ? 0 : /^(battery|bench)/.test(p.type) ? 1 : 2), groups: Symbol[][] = [];
  for (const root of [...parts].sort((a, b) => rank(a) - rank(b))) {
    if (!left.delete(root.id)) continue;
    const start = symbolOf(root, 0), columns = new Map<number, Symbol[]>([[0, [start]]]), spot = new Map([[root.id, { s: start, col: 0 }]]);
    let ring = [root.id];
    while (ring.length) {
      const next = new Map<string, { from: string; side: number; want: number }>();
      for (const id of ring) {
        const { s, col } = spot.get(id)!;
        for (const l of near.get(id)!) {
          if (!left.has(l.to) || next.has(l.to)) continue;
          const t = s.terminals.find((x) => x.key === l.own.key)!, side = Math.sign(col) || sign(t.dir) || 1;
          next.set(l.to, { from: id, side, want: t.y });
        }
      }
      const fresh = new Map<number, { s: Symbol; want: number }[]>();
      for (const [id, { from, side, want }] of next) {
        left.delete(id); const s = facing(byId.get(id)!, from, side), col = spot.get(from)!.col + side, own = s.terminals.find((t) => near.get(id)!.some((l) => l.to === from && l.own.key === t.key))!;
        const list = fresh.get(col); if (list) list.push({ s, want: want - own.y }); else fresh.set(col, [{ s, want: want - own.y }]);
      }
      for (const [col, list] of fresh) {
        list.sort((a, b) => a.want - b.want); let floor = -Infinity;
        const ys = list.map(({ s, want }) => { const r = room(s), y = Math.max(want, floor + 1 - r.y); floor = y + r.y + r.h; return y; });
        const back = Math.round(list.reduce((n, l, i) => n + ys[i] - l.want, 0) / list.length / 2) * 2, base = columns.get(Math.abs(col) > 1 ? col - Math.sign(col) : 0)!.map(room);
        // Room for one line of wire per connection, so that they don't have to go around.
        const gap = 3 + Math.min(14, list.reduce((n, l) => n + new Set(near.get(l.s.id)!.map((x) => x.own.key)).size, 0));
        const edge = around(base), wide = around(list.map((l) => room(l.s)));
        const made = list.map(({ s }, i) => { const r = room(s); return shift(s, col > 0 ? edge.x + edge.w + gap - r.x : edge.x - gap - wide.w + (wide.w - r.w) - r.x, ys[i] - back); });
        columns.set(col, made); for (const s of made) spot.set(s.id, { s, col });
      }
      ring = [...next.keys()];
    }
    groups.push([...columns.values()].flat());
  }
  // The groups go in rows under each other, no wider than the first.
  const out: Symbol[] = []; let x = 0, y = 0, tall = 0, wide = 0;
  for (const g of groups) {
    const b = around(g.map(room)); if (x > 0 && x + b.w > wide) { x = 0; y += tall + 3; tall = 0; }
    wide ||= Math.max(b.w, 60);
    out.push(...g.map((s) => shift(s, x - b.x, y - b.y))); x += b.w + 3; tall = Math.max(tall, b.h);
  }
  return out;
}
