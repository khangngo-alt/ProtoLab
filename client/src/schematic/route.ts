import { type Box, type Dir } from "./symbols";

export interface Pt { x: number; y: number }
export interface Port extends Pt { id: string; dir: Dir }
export interface Job { net: number; ports: Port[] }
export interface Drawn { /** The way to each port after the first. */ wires: { port: string; points: Pt[] }[]; /** Where a wire splits. */ dots: Pt[]; /** Ports that no wire could reach. */ lost: string[] }

const DIRS: Dir[] = ["right", "down", "left", "up"], BACK = [2, 3, 0, 1], TURN = 3, CROSS = 4, FREE = 0, ALONG = 1, UPDOWN = 2, FULL = 3, RING = 32;

/** What a cell with writing in it costs. A wire only goes there when the way around is longer still. */
const WRITING = 9;
/** Draws every net with square corners. Wires may cross at a right angle, but never share a line or run through a symbol. */
export function route(jobs: Job[], bodies: Box[], kept: Pt[], names: Box[] = []): Map<number, Drawn> {
  const all = [...jobs.flatMap((j) => j.ports), ...kept, ...bodies.flatMap((b) => [b, { x: b.x + b.w, y: b.y + b.h }])], out = new Map<number, Drawn>();
  if (!all.length) return out;
  const x0 = Math.min(...all.map((p) => p.x)) - 5, y0 = Math.min(...all.map((p) => p.y)) - 5, W = Math.max(...all.map((p) => p.x)) + 6 - x0, H = Math.max(...all.map((p) => p.y)) + 6 - y0;
  const at = (p: Pt) => (p.y - y0) * W + p.x - x0, point = (c: number): Pt => ({ x: (c % W) + x0, y: Math.floor(c / W) + y0 }), move = [1, W, -1, -W];
  const shut = new Uint8Array(W * H), use = new Uint8Array(W * H), owner = new Int32Array(W * H).fill(-1), only = new Int32Array(W * H).fill(-1);
  for (let x = 0; x < W; x++) shut[x] = shut[(H - 1) * W + x] = 1;
  for (let y = 0; y < H; y++) shut[y * W] = shut[y * W + W - 1] = 1;
  for (const b of bodies) for (let y = b.y; y <= b.y + b.h; y++) for (let x = b.x; x <= b.x + b.w; x++) shut[at({ x, y })] = 1;
  for (const p of kept) shut[at(p)] = 1;
  const slow = new Uint8Array(W * H); for (const b of names) for (let y = Math.ceil(b.y); y <= b.y + b.h; y++) for (let x = Math.ceil(b.x); x <= b.x + b.w; x++) if (x > x0 && x < x0 + W && y > y0 && y < y0 + H) slow[at({ x, y })] = WRITING;
  // The first step out of every port belongs to its net, so that no other wire can wall it in.
  for (const j of jobs) for (const p of j.ports) { shut[at(p)] = 1; const c = at(p) + move[DIRS.indexOf(p.dir)]; if (only[c] < 0) only[c] = j.net; }

  const cost = new Int32Array(W * H * 4), from = new Int32Array(W * H * 4);
  const size = (j: Job) => Math.max(...j.ports.map((p) => p.x)) - Math.min(...j.ports.map((p) => p.x)) + Math.max(...j.ports.map((p) => p.y)) - Math.min(...j.ports.map((p) => p.y));
  for (const j of [...jobs].sort((a, b) => size(a) - size(b))) {
    const drawn: Drawn = { wires: [], dots: [], lost: [] }, [first, ...rest] = j.ports, goals = new Map(rest.map((p) => [at(p), p])), tree = new Set<number>();
    const seen = (c: number, d: number, price: number, came: number, ring: number[][]) => { const s = c * 4 + d; if (price < cost[s]) { cost[s] = price; from[s] = came; ring[price % RING].push(s); } };
    while (goals.size) {
      cost.fill(2 ** 30); const ring: number[][] = Array.from({ length: RING }, () => []); let end = -1;
      /** One step from a cell. `d` is the way it goes, and `price` what it cost to get here. */
      const step = (c: number, d: number, price: number, came: number) => {
        const n = c + move[d], goal = goals.get(n);
        if (goal) { if (DIRS[BACK[d]] === goal.dir) seen(n, d, price + 1, came, ring); return; }
        if (shut[n] || tree.has(n) || use[n] === FULL || (only[n] >= 0 && only[n] !== j.net)) return;
        // Over another net's wire only straight across.
        if (use[n] !== FREE && use[n] === (d % 2 ? UPDOWN : ALONG)) return;
        seen(n, d, price + 1 + (use[n] === FREE ? 0 : CROSS) + slow[n], came, ring);
      };
      const start = at(first);
      if (!tree.size) step(start, DIRS.indexOf(first.dir), 0, -1 - start);
      else for (const c of tree) if (c === start) continue; else if (owner[c] === j.net) for (let d = 0; d < 4; d++) step(c, d, 0, -1 - c);
      for (let price = 0, idle = 0; idle < RING && end < 0; price++) {
        const now = ring[price % RING]; if (!now.length) { idle++; continue; }
        idle = 0; ring[price % RING] = [];
        for (const s of now) {
          if (cost[s] !== price) continue;
          const c = s >> 2, d = s & 3;
          if (goals.has(c)) { end = s; break; }
          step(c, d, price, s);
          if (use[c] === FREE) for (const e of [(d + 1) % 4, (d + 3) % 4]) step(c, e, price + TURN, s);
        }
      }
      if (end < 0) break;
      const cells: number[] = []; let s = end; while (s >= 0) { cells.push(s >> 2); s = from[s]; }
      cells.push(-1 - s); cells.reverse();
      const joint = cells[0]; if (joint !== start) { drawn.dots.push(point(joint)); use[joint] = FULL; }
      cells.forEach((c, i) => {
        if (i === 0 || i === cells.length - 1) return;
        const a = c - cells[i - 1], b = cells[i + 1] - c, straight = a === b;
        if (use[c] !== FREE) { use[c] = FULL; owner[c] = -1; return; } // two wires cross here, so neither may split here
        use[c] = straight ? (Math.abs(a) === 1 ? ALONG : UPDOWN) : FULL; owner[c] = j.net; tree.add(c);
      });
      tree.add(start); const goal = goals.get(cells.at(-1)!)!; goals.delete(cells.at(-1)!);
      drawn.wires.push({ port: goal.id, points: cells.filter((c, i) => i === 0 || i === cells.length - 1 || c - cells[i - 1] !== cells[i + 1] - c).map(point) });
    }
    drawn.lost = [...goals.values()].map((p) => p.id); out.set(j.net, drawn);
  }
  return out;
}
