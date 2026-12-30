import type { ReactNode } from "react";
import type { Diagram, DrawnNet, Flag, PlacedSymbol } from "./diagram";
import type { Pt } from "./route";
import { STEP, textWidth, type Kind } from "./symbols";

/** Drawing units for each step of the diagram's grid. */
export const G = 10;
/** Each colour has a dark one for paper, which a saved picture uses. */
export const INK = "var(--sch-ink, #16202a)", WIRE = "var(--sch-wire, #16202a)", FAINT = "var(--sch-faint, #5a6672)", FILL = "var(--sch-fill, #f4f7fa)", PAPER = "var(--sch-paper, #ffffff)", GND = "var(--sch-gnd, #16202a)", POWER = "var(--sch-power, #b3261e)";
/** A drawing as a file, where the page's own colours don't exist. */
export const printed = (svg: string) => svg.replaceAll("var(--font-mono), ", "").replace(/var\(--sch-[a-z]+, (#[0-9a-f]{6})\)/g, "$1");

const line = (points: Pt[]) => points.map((p, i) => `${i ? "L" : "M"}${p.x * G} ${p.y * G}`).join("");
const Text = ({ x, y, children, size = 10, anchor = "middle", fill = INK, bold }: { x: number; y: number; children: ReactNode; size?: number; anchor?: "start" | "middle" | "end"; fill?: string; bold?: boolean }) => (
  <text x={x} y={y} fontSize={size} textAnchor={anchor} fill={fill} fontWeight={bold ? 600 : undefined} fontFamily="var(--font-mono), Menlo, Consolas, monospace" stroke={PAPER} strokeWidth="3" paintOrder="stroke" strokeLinejoin="round">{children}</text>
);
const Arrow = ({ d, tip, turn }: { d: string; tip: [number, number]; turn: number }) => <><path d={d} /><path d="M0 0L-6 -2.6V2.6Z" transform={`translate(${tip[0]} ${tip[1]}) rotate(${turn})`} fill={INK} stroke="none" /></>;
const ZIGZAG = "M-30 0H-18L-15 -7L-9 7L-3 -7L3 7L9 -7L15 7L18 0H30";

/** The standard American symbols, before turning. Each reaches out to its terminals. */
const SHAPES: Record<Exclude<Kind, "box">, (s: PlacedSymbol) => ReactNode> = {
  resistor: () => <path d={ZIGZAG} />,
  ldr: () => <><path d={ZIGZAG} /><circle r="19" /><Arrow d="M-24 -25L-13 -14" tip={[-10, -11]} turn={45} /><Arrow d="M-12 -28L-3 -17" tip={[0, -13]} turn={50} /></>,
  potentiometer: () => <><path d="M0 -30V-18L-7 -15L7 -9L-7 -3L7 3L-7 9L7 15L0 18V30" /><Arrow d="M-30 0H-13" tip={[-7, 0]} turn={0} /></>,
  capacitor: () => <><path d="M-30 0H-4M-4 -10V10M30 0H4M9 -10Q-1 0 9 10" /><path d="M-15 -11V-5M-18 -8H-12" strokeWidth="1.2" /></>,
  led: () => <><path d="M-30 0H-8M8 0H30M8 -9V9" /><path d="M-8 -9L8 0L-8 9Z" fill={FILL} /><Arrow d="M-1 -11L5 -17" tip={[8, -20]} turn={-45} /><Arrow d="M6 -9L12 -15" tip={[15, -18]} turn={-45} /></>,
  npn: () => <><circle r="19" fill={FILL} /><path d="M-30 0H-7M-7 -11V11M-7 -5L10 -15V-30M-7 5L10 15V30" /><path d="M8 13.8L0.5 12.6L3.6 7.6Z" fill={INK} stroke="none" /></>,
  button: () => <><path d="M-30 0H-12M12 0H30M-13 -9H13M0 -9V-17M-6 -17H6" /><circle cx="-10" r="2.4" fill={PAPER} /><circle cx="10" r="2.4" fill={PAPER} /></>,
  switch: () => <><path d="M-30 0H-12M12 -10H30M12 10H30" /><circle cx="-10" r="2.4" fill={PAPER} /><circle cx="10" cy="-10" r="2.4" fill={PAPER} /><circle cx="10" cy="10" r="2.4" fill={PAPER} /></>,
  battery: () => <><path d="M0 -30V-9M-13 -9H13M-6 -3H6M-13 3H13M-6 9H6M0 9V30" /><path d="M10 -20V-14M7 -17H13" strokeWidth="1.2" /></>,
  supply: () => <><path d="M0 -30V-18M0 18V30" /><circle r="18" fill={FILL} /><path d="M0 -12V-4M-4 -8H4M-4 8H4" /></>,
  motor: () => <><path d="M-30 0H-13M13 0H30" /><circle r="13" fill={FILL} /></>,
  buzzer: () => <><path d="M-30 0H-9M9 0H30" /><path d="M-9 -9H9V4A9 7 0 0 1 -9 4Z" fill={FILL} /></>,
  pad: () => <><path d="M-30 0H-14" /><rect x="-14" y="-9" width="20" height="18" rx="2" fill={FILL} /></>,
};

function Shape({ s, glow, side }: { s: PlacedSymbol; glow: number; side: 0 | 1 }) {
  if (s.kind === "box") {
    const b = s.body, wide = (d: "left" | "right") => Math.max(0, ...s.terminals.filter((t) => t.dir === d).map((t) => textWidth(t.label))), middle = (b.x + (b.w + wide("left") - wide("right")) / 2) * G, longest = Math.max(4, s.value.length);
    // The name sits between the names of the pins on either side.
    return (
      <g>
        <rect x={b.x * G} y={b.y * G} width={b.w * G} height={b.h * G} rx="2" fill={FILL} stroke={INK} strokeWidth="1.8" />
        {s.terminals.map((t) => { const d = STEP[t.dir], x = t.x * G, y = t.y * G, side = d.x !== 0; return (
          <g key={t.key}><path d={`M${x} ${y}L${x - d.x * G} ${y - d.y * G}`} stroke={INK} strokeWidth="1.5" />
            {side ? <Text x={x - d.x * (G + 4)} y={y + 3.4} anchor={d.x < 0 ? "start" : "end"} size={9.5}>{t.label}</Text> : <Text x={x} y={y - d.y * G + (d.y < 0 ? 11 : -4)} size={9.5}>{t.label}</Text>}</g>
        ); })}
        <Text x={middle} y={(b.y + b.h / 2) * G - 2} bold size={11}>{s.name}</Text><Text x={middle} y={(b.y + b.h / 2) * G + 10} fill={FAINT} size={Math.min(10, ((b.w - wide("left") - wide("right")) * G) / longest / 0.6)}>{s.value}</Text>
      </g>
    );
  }
  const x = s.x * G, y = s.y * G, dirs = s.terminals.map((t) => t.dir), tall = dirs.includes("up") || dirs.includes("down"), right = !dirs.includes("right"), edge = (right ? s.body.x + s.body.w : s.body.x) * G + (right ? 6 : -6);
  const names: [number, number, "start" | "middle" | "end"][] = tall ? [[edge, y - 2, right ? "start" : "end"], [edge, y + 10, right ? "start" : "end"]] : [[x, s.body.y * G - (s.kind === "led" ? 13 : s.kind === "ldr" ? 18 : s.kind === "button" ? 12 : 9), "middle"], [x, (s.body.y + s.body.h) * G + (s.kind === "ldr" ? 20 : 12), "middle"]];
  return (
    <g>
      {glow > 0.02 && <circle data-glow={glow.toFixed(2)} cx={x} cy={y} r={14 + glow * 14} fill={GLOW[s.value] ?? GLOW.red} opacity={0.25 + glow * 0.45} />}
      <g transform={`translate(${x} ${y})${s.turn === 180 && !tall ? " scale(-1 1)" : s.turn ? ` rotate(${s.turn})` : ""}`} fill="none" stroke={INK} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{SHAPES[s.kind](s)}{s.kind === "switch" && <path d={side ? "M-8 1.2L8 9" : "M-8 -1.2L8 -9"} />}</g>
      {s.kind === "motor" && <Text x={x} y={y + 4.5} size={13} bold>M</Text>}
      <Text x={names[0][0]} y={names[0][1]} anchor={names[0][2]} bold>{s.name}</Text>
      <Text x={names[1][0]} y={names[1][1]} anchor={names[1][2]} fill={FAINT}>{s.value}</Text>
    </g>
  );
}
const GLOW: Record<string, string> = { red: "#ff5a4f", yellow: "#ffd23f", green: "#3fdc7c", blue: "#5c9dff" };

function FlagArt({ f, kind }: { f: Flag; kind: DrawnNet["kind"] }) {
  const d = STEP[f.dir], x = f.x * G, y = f.y * G, ex = x + d.x * G, ey = y + d.y * G;
  if (kind === "gnd") return <g data-flag="gnd" stroke={GND} strokeWidth="1.8" strokeLinecap="round" fill="none"><path d={`M${x} ${y}L${ex} ${ey}`} /><path d={f.dir === "up" ? `M${ex - 7} ${ey}h14M${ex - 4.4} ${ey - 3.4}h8.8M${ex - 1.8} ${ey - 6.8}h3.6` : `M${ex - 7} ${ey}h14M${ex - 4.4} ${ey + 3.4}h8.8M${ex - 1.8} ${ey + 6.8}h3.6`} /></g>;
  const color = kind === "power" ? POWER : INK, text = d.y ? { x: ex, y: ey + (d.y < 0 ? -5 : 13), a: "middle" as const } : { x: ex + d.x * 5, y: ey + 3.5, a: d.x < 0 ? "end" as const : "start" as const };
  return <g data-flag={kind === "power" ? "power" : "name"}><path d={`M${x} ${y}L${ex} ${ey}${d.y ? "m-6 0h12" : "m0 -6v12"}`} stroke={color} strokeWidth="1.8" fill="none" strokeLinecap="round" /><Text x={text.x} y={text.y} anchor={text.a} fill={color} bold size={9.5}>{f.text}</Text></g>;
}

export interface Look { /** Lights that are on, by part. */ leds?: Record<string, { brightness: number }>; /** Slide switches that are over to their second side. */ over?: Set<string>; selected?: string | null; /** The connection picked: a part's terminal. */ picked?: { part: string; terminal: string } | null; fault?: { parts: Set<string>; nets: Set<number> }; hint?: { parts: Set<string>; nets: Set<number> } }
/** The schematic itself. It takes no clicks: the view around it works out what is under the pointer. */
export function SchematicDrawing({ g, leds = {}, over, selected, picked, fault, hint }: { g: Diagram } & Look) {
  const mark = (set: "parts" | "nets", id: string | number) => (fault?.[set] as Set<string | number> | undefined)?.has(id) ? "#ff6b6b" : (hint?.[set] as Set<string | number> | undefined)?.has(id) ? "#f5b83d" : null;
  const joined = new Set(g.nets.flatMap((n) => n.ends.map((e) => `${e.part}.${e.terminal}`)));
  const isPicked = (w: { part: string; terminal: string }) => picked?.part === w.part && picked.terminal === w.terminal;
  return (
    <g>
      {g.nets.map((n) => { const halo = mark("nets", n.id); return (
        <g key={n.id} data-net={n.kind}>
          {n.wires.map((w) => { const h = isPicked(w) ? "#f5b83d" : halo; return <g key={`${w.part}.${w.terminal}`} data-net-wire={`${w.part}.${w.terminal}`} fill="none" strokeLinejoin="round" strokeLinecap="round">{h && <path d={line(w.points)} stroke={h} strokeWidth="6" opacity=".55" />}<path d={line(w.points)} stroke={WIRE} strokeWidth="1.8" /></g>; })}
          {n.dots.map((d) => <circle key={`${d.x},${d.y}`} cx={d.x * G} cy={d.y * G} r="3.2" fill={WIRE} />)}
          {n.flags.map((f) => { const h = isPicked(f) ? "#f5b83d" : halo, d = STEP[f.dir]; return <g key={`${f.part}.${f.terminal}`} data-flag-of={`${f.part}.${f.terminal}`}>{h && <path d={`M${f.x * G} ${f.y * G}l${d.x * G} ${d.y * G}`} stroke={h} strokeWidth="9" opacity=".55" strokeLinecap="round" />}<FlagArt f={f} kind={n.kind} /></g>; })}
        </g>
      ); })}
      {g.symbols.map((s) => { const m = s.id === selected ? "#f5b83d" : mark("parts", s.id), b = s.body; return (
        <g key={s.id} data-symbol={s.id}>
          {m && <rect x={b.x * G - 6} y={b.y * G - 6} width={b.w * G + 12} height={b.h * G + 12} rx="5" fill="none" stroke={m} strokeWidth="2" />}
          <Shape s={s} glow={leds[s.id]?.brightness ?? 0} side={over?.has(s.id) ? 1 : 0} />
          {s.terminals.map((t) => { const loose = !joined.has(`${s.id}.${t.key}`); return <circle key={t.key} data-terminal={`${s.id}.${t.key}`} data-loose={loose || undefined} cx={t.x * G} cy={t.y * G} r="2.2" fill={loose ? PAPER : "none"} stroke={loose ? FAINT : "none"} strokeWidth="1.1" />; })}
        </g>
      ); })}
    </g>
  );
}
