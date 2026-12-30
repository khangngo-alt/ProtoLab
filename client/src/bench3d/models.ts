import type { Part, ProjectDoc } from "@protolab/shared";
import { placePin, rotate, type PlacedPin } from "../circuit/netlist";
import { cellsOf } from "../parts/power";
import { defOf, findDef } from "../parts/registry";
import { resistorBands } from "../parts/resistor";
import { MM } from "./shapes/kinds";
import { surfaceAt } from "./shapes/panels";

/** Everything here is in tenths of an inch, like the bench: x to the right, y up, z towards you. */
export type V3 = [x: number, y: number, z: number];
/**
 * A block whose face shows a piece of the part's own drawing. On a flat part that is its top. On a standing one it is the front.
 * `region` is in the drawing's units. `from` and `to` are how far the block reaches, upwards or towards you.
 */
export interface Slab { region: [x: number, y: number, w: number, h: number]; from: number; to: number; color: string; /** No drawing on it. */ plain?: boolean; metal?: boolean; /** Shows the drawing's own light, as a screen does. */ lit?: boolean }
export type Solid =
  | { shape: "box"; at: V3; size: V3; color: string; metal?: boolean }
  | { shape: "rod"; at: V3; r: number; /** Radius at the far end. */ r2?: number; long: number; axis: "x" | "y" | "z"; color: string; metal?: boolean }
  | { shape: "ball"; at: V3; r: number; /** Only the half towards this side. */ half?: "up" | "front"; color: string; /** How see-through it is. */ clear?: number };
export interface Model { lie: "flat" | "stand"; slabs: Slab[]; solids: Solid[] }

/** The top of a breadboard, where parts plug in. */
export const BOARD_TOP = 3.3;
const LEG = "#b8c0c8", GOLD = "#d9b64a", BLACK = "#1b2025", STEEL = "#b9c2ca";
const flat = (slabs: Slab[], solids: Solid[] = []): Model => ({ lie: "flat", slabs, solids }), stand = (slabs: Slab[], solids: Solid[] = []): Model => ({ lie: "stand", slabs, solids });
const slab = (x: number, y: number, w: number, h: number, from: number, to: number, color: string, more: Partial<Slab> = {}): Slab => ({ region: [x, y, w, h], from, to, color, ...more });
const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, color: string, metal?: boolean): Solid => ({ shape: "box", at: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], size: [x1 - x0, y1 - y0, z1 - z0], color, metal });
const rod = (axis: "x" | "y" | "z", at: V3, r: number, long: number, color: string, more: { r2?: number; metal?: boolean } = {}): Solid => ({ shape: "rod", axis, at, r, long, color, ...more });
const legs = (type: string, tall: number, color = LEG): Solid[] => defOf(type).pins.map((p) => rod("y", [p.x, tall / 2, p.y], 0.09, tall, color, { metal: true }));
/** Gold pins with a black strip around each row, under a board that plugs in. */
const strips = (type: string): Solid[] => [...new Set(defOf(type).pins.map((p) => p.y))].map((z) => { const xs = defOf(type).pins.filter((p) => p.y === z).map((p) => p.x); return box(Math.min(...xs) - 0.45, Math.max(...xs) + 0.45, 0, 1, z - 0.4, z + 0.4, BLACK); });
const LENS: Record<string, string> = { red: "#d8403f", yellow: "#e0b32c", green: "#36a35c", blue: "#3a72d8" };
export const lensColor = (part: Part) => LENS[String(part.props.color)] ?? LENS.red;

const MODELS: Record<string, (part: Part) => Model> = {
  "arduino-uno": () => flat([
    slab(0, 0, 270, 210, 0.4, 1, "#0d7680"), slab(-24, 34, 62, 46, 1, 5.2, STEEL, { metal: true, plain: true }), slab(-7, 150, 54, 36, 1, 5.3, "#20262c", { plain: true }),
    slab(90, 4, 86, 12, 1, 4.3, "#15191d"), slab(176, 4, 79, 12, 1, 4.3, "#15191d"), slab(114, 194, 72, 12, 1, 4.3, "#15191d"), slab(194, 194, 62, 12, 1, 4.3, "#15191d"), slab(116, 134, 138, 32, 1, 2.4, "#1b2025"),
  ], [rod("y", [1.6, 1.35, 1.6], 0.35, 0.7, "#8a2f2f"), box(-2.42, -2.3, 1.6, 4.7, 3.9, 7.5, "#39424b"), box(-2.44, -2.2, 2.4, 3.9, 4.6, 6.8, "#f2f5f7"), rod("x", [-0.7, 3.2, 16.8], 1.1, 0.06, "#4a545e"), rod("x", [-0.72, 3.2, 16.8], 0.35, 0.06, STEEL, { metal: true })]),
  "arduino-nano": () => flat([slab(-10, -6, 166, 72, 1, 1.6, "#0d7680"), slab(-17, 20, 24, 20, 1.6, 2.9, STEEL, { metal: true, plain: true })], [...strips("arduino-nano"), { shape: "box", at: [6.5, 1.75, 3], size: [1.9, 0.3, 1.9], color: BLACK }, rod("y", [12.05, 1.8, 3], 0.26, 0.4, "#e8edf2")]),
  "raspberry-pi-pico": () => flat([slab(-7, -7, 204, 84, 1, 1.5, "#0f7a45"), slab(-12, 24, 24, 22, 1.5, 2.5, STEEL, { metal: true, plain: true }), slab(82, 22, 26, 26, 1.5, 1.9, BLACK), slab(28, 28, 12, 16, 1.5, 2.1, "#e9edf0")], strips("raspberry-pi-pico")),
  "esp32-devkit": () => flat([slab(-9, -7, 170, 104, 1, 1.6, "#1d2329"), slab(-12, 35, 22, 20, 1.6, 2.6, STEEL, { metal: true, plain: true }), slab(72, 21, 58, 48, 1.6, 2.8, "#bfc7ce"), slab(34, 37, 14, 14, 1.6, 2, "#0d1013"), slab(16, 22, 11, 9, 1.6, 2.2, "#d5dbe0"), slab(16, 59, 11, 9, 1.6, 2.2, "#d5dbe0")], strips("esp32-devkit")),
  "raspberry-pi-4": () => flat([
    slab(-33, -9, 335, 220, 0.4, 1, "#0f7a45"), slab(-5.5, -5.5, 201, 21, 1, 2, "#15191d"), slab(52, 60, 58, 58, 1, 1.9, "#c9d0d6"), slab(128, 62, 44, 54, 1, 1.4, "#15191d"), slab(-22, 48, 42, 34, 1, 1.6, "#c3cbd2"),
    slab(-8, 190, 34, 26, 1, 2.3, "#c3cbd2"), slab(56, 194, 28, 22, 1, 2.2, "#c3cbd2"), slab(112, 194, 28, 22, 1, 2.2, "#c3cbd2"), slab(246, 0, 70, 58, 1, 6.3, "#c3cbd2"), slab(246, 70, 70, 56, 1, 7.2, "#c3cbd2"), slab(246, 140, 70, 56, 1, 7.2, "#c3cbd2"),
  ], [...defOf("raspberry-pi-4").pins.map((p) => box(p.x - 0.12, p.x + 0.12, 2, 3.4, p.y - 0.12, p.y + 0.12, GOLD, true)), rod("y", [17.2, 1.8, 20.2], 0.95, 1.6, "#15191d")]),
  "battery-9v": () => flat([slab(-12, 8, 54, 88, 0, 2.6, "#2a3138")], [rod("z", [0, 1.3, 0.35], 0.75, 0.9, STEEL, { metal: true }), rod("z", [3, 1.3, 0.35], 0.62, 0.9, STEEL, { metal: true })]),
  "battery-aa": (p) => {
    const n = cellsOf(p.props), w = 8.2 / n, r = Math.min(w / 2 - 0.05, 1.35), h = 0.4 + r;
    return flat([slab(-30, 12, 90, 92, 0, 0.5, "#20262c", { plain: true })], [
      ...[-3, 5.6].map((x) => box(x, x + 0.4, 0, h + 0.3, 1.2, 10.4, "#20262c")), ...[1.2, 10].map((z) => box(-3, 6, 0, h + 0.3, z, z + 0.4, "#20262c")),
      ...Array.from({ length: n }, (_, i): Solid[] => { const x = -2.6 + w * (i + 0.5), up = i % 2 === 0; return [rod("z", [x, h, 5.8], r, 7.4, "#2f7d5b"), rod("z", [x, h, up ? 3 : 8.6], r + 0.02, 1.9, "#d79a35"), rod("z", [x, h, up ? 1.9 : 9.7], r * 0.4, 0.4, STEEL, { metal: true })]; }).flat(),
      box(-0.35, 0.35, 0, 1.1, -0.35, 1.2, "#d8434a"), box(2.65, 3.35, 0, 1.1, -0.35, 1.2, "#15191d"),
    ]);
  },
  "bench-supply": () => flat([slab(0, 0, 150, 110, 0.3, 6, "#3a444e")], [...[[0.9, 1], [14.1, 1], [0.9, 10], [14.1, 10]].map(([x, z]) => rod("y", [x, 0.15, z], 0.5, 0.3, "#15191d")), rod("y", [4, 6.5, 9], 0.75, 1, "#d8434a"), rod("y", [11, 6.5, 9], 0.75, 1, "#15191d")]),
  buck: () => flat([slab(-10, -5, 190, 90, 0.4, 1, "#1f5fa8"), slab(56, 3, 58, 18, 1, 1.7, "#10151a", { lit: true }), slab(56, 30, 22, 24, 1, 2.2, BLACK), slab(84, 28, 30, 30, 1, 2.6, "#39424b"), slab(72, 66, 26, 12, 1, 2.8, "#2a62c9")], [3.8, 13.4].map((x) => rod("y", [x, 2.4, 4.3], 1.3, 2.8, "#c6ced6", { metal: true }))),
  "breadboard-half": () => flat([slab(0, 0, 330, 210, 0, BOARD_TOP, "#e4e2dc")]),
  "breadboard-full": () => flat([slab(0, 0, 660, 210, 0, BOARD_TOP, "#e4e2dc")]),
  resistor: (p) => flat([], [
    ...[0, 4].map((x) => rod("y", [x, 0.35, 0], 0.09, 0.7, LEG, { metal: true })), rod("x", [2, 0.7, 0], 0.09, 4.1, LEG, { metal: true }), rod("x", [2, 0.7, 0], 0.4, 1.9, "#dcc39a"), ...[1.05, 2.95].map((x) => rod("x", [x, 0.7, 0], 0.5, 0.55, "#dcc39a")),
    ...resistorBands(Number(p.props.ohms) || 220).map((b, i) => rod("x", [[1.1, 1.65, 2.1, 2.9][i], 0.7, 0], i === 0 || i === 3 ? 0.52 : 0.42, 0.24, BANDS[b] ?? BANDS.black)),
  ]),
  capacitor: (p) => p.props.kind === "ceramic"
    ? stand([], [...legs("capacitor", 1.1), rod("z", [0.5, 1.7, 0], 0.95, 0.45, "#d9953f")])
    : stand([], [...legs("capacitor", 0.7), rod("y", [0.5, 2, 0], 1.1, 2.6, "#27407c"), rod("y", [0.5, 3.31, 0], 0.95, 0.04, STEEL, { metal: true }), box(1.4, 1.64, 0.75, 3.2, -0.35, 0.35, "#c9d1d8")]),
  npn: () => stand([slab(-4, -33, 28, 20, -0.4, 0.4, "#20262c")], [...legs("npn", 1.4), rod("y", [1, 2.3, -0.4], 1.38, 2, "#20262c")]),
  pushbutton: () => flat([], [...legs("pushbutton", 0.5), box(-0.3, 2.3, 0.2, 1.2, -0.2, 3.2, "#333b43"), box(-0.1, 2.1, 1.2, 1.3, 0, 3, "#aab3bb", true)]),
  "touch-pad": () => flat([], [rod("y", [0, 0.45, -2.6], 1.5, 0.2, "#c98f3a", { metal: true }), rod("z", [0, 0.45, -0.6], 0.1, 1.2, LEG, { metal: true }), rod("y", [0, 0.22, 0], 0.1, 0.45, LEG, { metal: true })]),
  "slide-switch": () => stand([], [...legs("slide-switch", 0.4), box(-0.8, 2.8, 0.2, 1.6, -0.5, 0.5, "#aeb8c1", true), box(0, 2, 0.5, 1.3, 0.5, 0.54, "#1d242b")]),
  potentiometer: () => stand([slab(-11, -47, 42, 42, -0.5, 0.5, "#2b62a8")], legs("potentiometer", 0.8)),
  ldr: () => stand([], [...legs("ldr", 0.9), rod("z", [1, 1.5, 0], 1.05, 0.4, "#d8b98a"), ...[1.05, 1.35, 1.65, 1.95].map((y) => box(0.35, 1.65, y - 0.05, y + 0.05, 0.19, 0.24, "#b5432f")), ...[[1.6, 1.2], [0.4, 1.5], [1.6, 1.8]].map(([x, y]) => box(x - 0.05, x + 0.05, y - 0.2, y + 0.2, 0.19, 0.24, "#b5432f"))]),
  mcp3008: () => flat([slab(-5, 4, 80, 22, 0.35, 1.6, "#1d242b")], defOf("mcp3008").pins.map((p) => box(p.x - 0.17, p.x + 0.17, 0, 1, p.y - 0.08, p.y + 0.08, LEG, true))),
  "hc-sr04": () => stand([slab(-55, -74, 140, 72, -0.3, 0.2, "#1f5fa8")], [...legs("hc-sr04", 0.6, GOLD), ...[-2.2, 5.2].flatMap((x) => [rod("z", [x, 4, 1.3], 2.5, 2.2, "#c6ced6", { metal: true }), rod("z", [x, 4, 2.42], 2, 0.06, "#39424b")])]),
  dht: () => stand([slab(-14, -74, 58, 71, -1, 1, "#3f8fd6")], legs("dht", 0.5)),
  pir: () => stand([slab(-30, -84, 80, 81, -0.3, 0.2, "#2b7a46"), slab(-19, -75, 58, 58, 0.2, 0.9, "#dfe6ec", { plain: true })], [...legs("pir", 0.5, GOLD), { shape: "ball", at: [1, 4.6, 0.9], r: 2.6, half: "front", color: "#f2f5f7", clear: 0.12 }]),
  "ir-receiver": () => stand([slab(-5, -48, 30, 38, -0.7, 0.5, "#20262c")], [...legs("ir-receiver", 1.1), { shape: "ball", at: [1, 3.2, 0.5], r: 1.1, half: "front", color: "#2b333b" }]),
  soil: () => stand([slab(-7, -14, 34, 11, 0.9, 1.3, "#20262c")], [...legs("soil", 0.6, GOLD), rod("y", [1, 3, -1.6], 2, 4, "#c46a45", { r2: 2.5 }), rod("y", [1, 5.3, -1.6], 2.9, 0.9, "#d67c55"), rod("y", [1, 6.8, -1.6], 0.14, 2.6, "#4f9a4a"), box(2.2, 3.2, 5, 7.9, -1.1, -0.95, "#20262c")]),
  mpu6050: () => flat([], legs("mpu6050", 1.2, GOLD)),
  led: () => stand([], [...legs("led", 0.9), rod("y", [0.5, 0.95, 0], 1.08, 0.22, "#9aa6b1")]),
  "rgb-led": () => stand([], [...legs("rgb-led", 1.3), rod("y", [1.5, 1.35, 0], 1.35, 0.22, "#9aa6b1")]),
  "seven-segment": () => flat([slab(-6, -6, 52, 72, 0.2, 3, "#1b2025", { lit: true })]),
  "buzzer-active": () => flat([], [rod("y", [1.5, 1.4, -0.3], 2, 2.6, "#20262c"), rod("y", [1.5, 2.71, -0.3], 0.4, 0.04, "#0a0d10"), ...legs("buzzer-active", 0.2), box(-0.05, 0.35, 2.7, 2.74, -1.3, -1.15, "#c9d1d8"), box(0.08, 0.23, 2.7, 2.74, -1.42, -1.02, "#c9d1d8")]),
  "buzzer-passive": () => flat([], [rod("y", [1.5, 1.4, -0.3], 2, 2.6, "#20262c"), rod("y", [1.5, 2.71, -0.3], 0.4, 0.04, "#0a0d10"), rod("y", [1.5, 0.12, -0.3], 1.95, 0.2, "#2f9e4f"), ...legs("buzzer-passive", 0.2)]),
  servo: () => flat([], [box(-0.5, 2.5, 0, 1, -0.8, 0.4, "#20262c"), box(-3, 4.8, 0, 4.4, -7.4, -3, "#2a63ad"), box(-3.8, 5.6, 2.8, 3.1, -6.6, -3.8, "#2f6fc0"), rod("y", [2.6, 4.7, -5.2], 1.6, 0.8, "#3a79cb"), rod("y", [2.6, 5.3, -5.2], 0.6, 0.6, "#f2f5f7"), ...["#7a5230", "#d8434a", "#f08a3c"].map((c, i) => rod("z", [0.35 + i * 0.65, 0.5, -1.9], 0.16, 2.4, c))]),
  "dc-motor": () => stand([], [rod("y", [0, 0.9, 0], 0.13, 1.8, GOLD, { metal: true }), rod("y", [2, 0.9, 0], 0.13, 1.8, GOLD, { metal: true }), rod("z", [1, 3.4, -1.4], 1.9, 3.6, "#b9c2ca", { metal: true }), rod("z", [1, 3.4, -3], 1.92, 0.7, "#f2f5f7"), box(-0.6, 2.6, 0, 1.8, -2.8, -0.2, "#39424b"), rod("z", [1, 3.4, 0.9], 0.2, 1.2, "#7f8a94", { metal: true })]),
  l298n: () => flat([slab(-8, -8, 186, 186, 0.4, 1, "#a8323a")], [
    box(4.5, 12.5, 1, 3.4, 0.6, 6.4, "#20262c"), ...Array.from({ length: 9 }, (_, i) => box(4.8 + i * 0.87, 5.15 + i * 0.87, 3.4, 9, 0.7, 6.3, "#2b333b")),
    ...[[0, 5], [0, 8], [17, 5], [17, 8], [2, 17], [4, 17], [6, 17]].flatMap(([x, z]) => [box(x - 0.8, x + 0.8, 1, 3.4, z - 0.8, z + 0.8, "#2f8f5b"), rod("y", [x, 3.43, z], 0.42, 0.08, "#c6ced6", { metal: true })]),
    box(8.5, 14.5, 1, 1.9, 16.6, 17.4, BLACK), ...Array.from({ length: 6 }, (_, i) => rod("y", [9 + i, 2.3, 17], 0.12, 1.8, GOLD, { metal: true })), rod("y", [2.6, 2.2, 10.5], 1, 2.4, "#20262c"),
  ]),
  stepper: () => flat([], [box(-0.5, 4.5, 0, 0.9, -0.45, 0.45, "#f2f5f7"), rod("y", [2, 1.8, -6.5], 4.6, 3.6, "#c6ced6", { metal: true }), box(-2.8, 6.8, 3.2, 3.5, -7.2, -5.8, "#aeb8c1", true), box(0.4, 3.6, 0.6, 3, -2.9, -1.6, "#2a62c9"), ...["#4d8df0", "#ff9ac1", "#f2cf1d", "#f08a3c", "#d8434a"].map((c, i) => rod("z", [0.8 + i * 0.6, 0.6, -1], 0.13, 1.3, c)), rod("y", [2, 4, -6.5], 0.5, 0.8, "#d9b64a", { metal: true })]),
  uln2003: () => flat([slab(-9, -9, 148, 130, 0.4, 1, "#2b7a46"), slab(36, 38, 42, 24, 1, 2, "#20262c"), slab(123, 24, 14, 52, 1, 2.6, "#f2f5f7")], [...defOf("uln2003").pins.filter((p) => p.x === 0).flatMap((p) => [box(-0.4, 0.4, 1, 1.9, p.y - 0.45, p.y + 0.45, BLACK), rod("y", [0, 2.2, p.y], 0.12, 1.4, GOLD, { metal: true })])]),
  "lcd-i2c": () => flat([slab(-6, -50, 330, 140, 0.4, 1, "#1f7a4d"), slab(26, -22, 288, 84, 1, 2.9, "#20262c", { lit: true })], defOf("lcd-i2c").pins.map((p) => rod("y", [p.x, 1.4, p.y], 0.13, 1.4, GOLD, { metal: true }))),
  "lcd-1602": () => stand([slab(-10, -130, 320, 126, -0.3, 0.2, "#1f7a4d"), slab(6, -120, 288, 84, 0.2, 2.1, "#20262c", { lit: true })], legs("lcd-1602", 0.6, GOLD)),
  oled: () => stand([slab(-42, -114, 114, 110, -0.3, 0.1, "#1d3f78"), slab(-40, -98, 110, 70, 0.1, 0.5, "#0a0d10", { lit: true })], legs("oled", 0.6, GOLD)),
};
const BANDS: Record<string, string> = { black: "#1d1d1d", brown: "#7a4320", red: "#d0312d", orange: "#ec7a1c", yellow: "#f2cf1d", green: "#2f9e4f", blue: "#2a62c9", violet: "#8746b8", grey: "#8b8f94", white: "#f0f0f0", gold: "#c9a227" };

/** Motors that can be stood on their edge, so that the shaft points towards you. They are made of solids only. */
export const TIPS_OVER = new Set(["servo", "stepper"]);
export const sideways = (part: Pick<Part, "type" | "props">) => TIPS_OVER.has(part.type) && part.props.shaft === "sideways";
/** Its plug and leads, which bend, so they stay on the table when the motor is tipped over. */
const loose = (s: Solid) => extent({ lie: "flat", slabs: [], solids: [s] }).max[2] > -1.5;
const shifts = new Map<string, [up: number, out: number]>();
/** How far a tipped motor is moved to stand on the table, over the place its drawing takes. */
function shift(part: Pick<Part, "type">): [up: number, out: number] {
  let s = shifts.get(part.type); if (s) return s;
  const m = MODELS[part.type]({ ...part, id: "", x: 0, y: 0, rotation: 0, props: {} }), e = extent({ ...m, solids: m.solids.filter((s) => !loose(s)) }), b = defOf(part.type).box; shifts.set(part.type, (s = [e.max[2], b.y + b.h / 2 - (e.min[1] + e.max[1]) / 2])); return s;
}
/** Where a point of a part goes when it's tipped over. */
export function lay(part: Pick<Part, "type" | "props">, [x, y, z]: V3): V3 { if (!sideways(part)) return [x, y, z]; const [up, out] = shift(part); return [x, up - z, y + out]; }
export const laid = (part: Pick<Part, "type" | "props">, s: Solid): Solid => (!sideways(part) ? s : s.shape === "box" ? { ...s, at: lay(part, s.at), size: [s.size[0], s.size[2], s.size[1]] } : s.shape === "rod" ? { ...s, at: lay(part, s.at), axis: { x: "x", y: "z", z: "y" }[s.axis] as "x" } : { ...s, at: lay(part, s.at) });
/** The parts of a model that stay still. What moves or lights up is in `Moving.tsx`. */
export function modelOf(part: Part): Model { const m = MODELS[part.type]?.(part) ?? { lie: "flat" as const, slabs: [], solids: [] }; if (!sideways(part)) return m;
  // The leads run from the plug to the middle of the body, so they pass under whatever is on the shaft.
  const back = lay(part, [0, 1.5, 0])[2]; return { ...m, solids: m.solids.map((s) => (!loose(s) ? laid(part, s) : s.shape === "rod" ? { ...s, at: [s.at[0], s.r, (back - 0.7) / 2], len: -0.7 - back } : s)) };
}

/** Where a slab ends up: its middle and its size. */
export function slabBox(m: Model, s: Slab): { at: V3; size: V3 } {
  const [x, y, w, h] = s.region.map((n) => n / 10), mid = (s.from + s.to) / 2, deep = s.to - s.from;
  return m.lie === "flat" ? { at: [x + w / 2, mid, y + h / 2], size: [w, deep, h] } : { at: [x + w / 2, -(y + h / 2), mid], size: [w, h, deep] };
}
/** The space a model takes up. */
export function extent(m: Model): { min: V3; max: V3 } {
  const min: V3 = [Infinity, Infinity, Infinity], max: V3 = [-Infinity, -Infinity, -Infinity];
  const grow = (at: V3, half: V3) => { for (const i of [0, 1, 2] as const) { min[i] = Math.min(min[i], at[i] - half[i]); max[i] = Math.max(max[i], at[i] + half[i]); } };
  for (const s of m.slabs) { const b = slabBox(m, s); grow(b.at, b.size.map((n) => n / 2) as V3); }
  for (const s of m.solids) {
    if (s.shape === "box") grow(s.at, s.size.map((n) => n / 2) as V3);
    else if (s.shape === "ball") grow(s.at, [s.r, s.r, s.r]);
    else { const r = Math.max(s.r, s.r2 ?? 0), l = s.long / 2; grow(s.at, s.axis === "x" ? [l, r, r] : s.axis === "y" ? [r, l, r] : [r, r, l]); }
  }
  return { min, max };
}

/** The middle of a part, seen from above. */
export function centre(p: Part): { x: number; y: number } { const b = defOf(p.type).box, q = rotate(b.x + b.w / 2, b.y + b.h / 2, p.rotation); return { x: p.x + q.x, y: p.y + q.y }; }
/** How high every part stands: on the table, on a plate or in a box, or on top of a breadboard. */
export function footing(doc: Pick<ProjectDoc, "parts" | "shapes">): Map<string, number> {
  const boards = doc.parts.filter((p) => findDef(p.type)?.isBreadboard), ground = (p: Part) => { if (!doc.shapes?.length) return 0; const { x, y } = centre(p); return surfaceAt(doc.shapes, x * MM, y * MM) / MM; };
  const over = (x: number, y: number) => boards.find((b) => { const q = rotate(x - b.x, y - b.y, (360 - b.rotation) % 360), { w, h } = defOf(b.type).box; return q.x >= 0 && q.x <= w && q.y >= 0 && q.y <= h; });
  return new Map(doc.parts.map((p) => {
    const d = findDef(p.type); if (!d) return [p.id, 0]; if (d.isBreadboard) return [p.id, ground(p)];
    const mid = centre(p), at = d.pins.map((q) => placePin(p, q)), on = !boards.length ? undefined : d.pluggable ? at.map((q) => over(q.x, q.y)).find(Boolean) : over(mid.x, mid.y);
    return [p.id, on ? ground(on) + BOARD_TOP : ground(p)];
  }));
}
/** How far above its own foot each part takes a wire. A leg in a breadboard takes it at the hole. */
const TIPS: Record<string, number> = { "arduino-uno": 4.3, "arduino-nano": 1.6, "raspberry-pi-pico": 1.5, "esp32-devkit": 1.6, "raspberry-pi-4": 3.2, "battery-9v": 1.9, "battery-aa": 1.1, "bench-supply": 7, buck: 1, "breadboard-half": BOARD_TOP, "breadboard-full": BOARD_TOP, servo: 1, "dc-motor": 1.4, l298n: 3.4, stepper: 0.9, uln2003: 2.6, "lcd-i2c": 1.9 };
export function tipOf(doc: Pick<ProjectDoc, "parts">, foot: Map<string, number>, pin: PlacedPin): V3 {
  const part = doc.parts.find((p) => p.id === pin.ref.part)!;
  const up = foot.get(part.id) ?? 0, tall = TIPS[part.type] ?? 0;
  return [pin.x, up + tall, pin.y];
}
/** How long the stiff end of a jumper wire is. */
export const PLUG = 1.3;
/** The points a wire runs through: straight up out of one pin, over its bends, and straight down into the other. */
export function wireLine(a: V3, b: V3, bends: { x: number; y: number }[]): V3[] {
  const far = Math.hypot(a[0] - b[0], a[2] - b[2]), over = Math.max(a[1], b[1]) + PLUG + Math.min(4, 0.8 + far * 0.09), up = (p: V3): V3 => [p[0], p[1] + PLUG, p[2]];
  const mid: V3[] = bends.length ? bends.map((p) => [p.x, over, p.y]) : [0.25, 0.75].map((t) => [a[0] + (b[0] - a[0]) * t, over, a[2] + (b[2] - a[2]) * t]);
  return [a, up(a), ...mid, up(b), b];
}
