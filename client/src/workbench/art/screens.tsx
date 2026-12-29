import { memo } from "react";
import { lcdGlyph } from "../../runtime/font";
import type { LcdView } from "../../runtime/lcd";
import { OLED_H, OLED_W, type OledView } from "../../runtime/oled";

const Tag = ({ x, y, children, size = 4.6, fill = "#e8f0f8", mid = true }: { x: number; y: number; children: string; size?: number; fill?: string; mid?: boolean }) => <text x={x} y={y} fontSize={size} fill={fill} fontFamily="var(--font-mono)" textAnchor={mid ? "middle" : "start"}>{children}</text>;
const Holes = ({ at }: { at: [number, number][] }) => <>{at.map(([x, y], i) => <circle key={i} cx={x} cy={y} r="2.6" fill="#c9b45a" stroke="#8c7a34" strokeWidth=".6" />)}</>;
const Screws = ({ x0, y0, x1, y1 }: { x0: number; y0: number; x1: number; y1: number }) => <>{[[x0, y0], [x1, y0], [x0, y1], [x1, y1]].map(([x, y]) => <circle key={`${x} ${y}`} cx={x} cy={y} r="3.6" fill="#1b2128" stroke="#c9b45a" strokeWidth="1.2" />)}</>;

// ---- the 16x2 screen ----
const DOT = 2.75, CELL_W = 16, CELL_H = 26, PAD = 8;
const GLASS_W = 16 * CELL_W + PAD * 2, GLASS_H = 2 * CELL_H + PAD * 2;
const where = (i: number) => ({ x: PAD + (i & 15) * CELL_W + 1, y: PAD + (i >> 4) * CELL_H + 1 });
/** What a screen says, for tests and for people who can't see it. */
export const lcdText = (v: LcdView) => { const t = v.cells.map((c) => (c === 223 ? "°" : c === 255 ? "█" : c < 32 ? "?" : String.fromCharCode(c))).join(""); return `${t.slice(0, 16).trimEnd()}\n${t.slice(16).trimEnd()}`; };
function letters(v: LcdView): string {
  let d = "";
  v.cells.forEach((c, i) => {
    const { x, y } = where(i), rows = c < 8 ? v.glyphs.slice(c * 8, c * 8 + 8) : c === 255 ? Array<number>(8).fill(31) : lcdGlyph(c);
    rows.forEach((bits, r) => { for (let k = 0; k < 5; k++) if ((bits >> (4 - k)) & 1) d += `M${(x + k * DOT).toFixed(1)} ${(y + r * (DOT + 0.1)).toFixed(1)}h2.4v2.4h-2.4z`; });
  });
  return d;
}
const Letters = memo(function Letters({ v }: { v: LcdView }) { return <path d={letters(v)} />; }, (a, b) => a.v.cells.join() === b.v.cells.join() && a.v.glyphs.join() === b.v.glyphs.join());
const Cells = memo(function Cells() { return <path d={Array.from({ length: 32 }, (_, i) => { const { x, y } = where(i); return `M${x} ${y}h13.4v22.6h-13.4z`; }).join("")} />; });

function Glass({ view, x, y }: { view?: LcdView; x: number; y: number }) {
  const light = view?.light ?? 0, c = view?.cursor;
  return (
    <g transform={`translate(${x} ${y})`} data-screen={view ? lcdText(view) : ""} data-contrast={view?.contrast.toFixed(2)} data-light={light.toFixed(2)} role="img" aria-label={view && view.contrast > 0.3 ? `Screen shows: ${lcdText(view).replace("\n", ", ")}` : "Blank screen"}>
      <rect x="-8" y="-8" width={GLASS_W + 16} height={GLASS_H + 16} rx="3" fill="#20262c" stroke="#0f1418" />
      <rect width={GLASS_W} height={GLASS_H} rx="1.5" fill="#1d3a6b" /><rect width={GLASS_W} height={GLASS_H} rx="1.5" fill="#2f62e6" opacity={light} />
      <g fill="#0a1c4c" opacity=".16"><Cells /></g>
      {view && <>
        {view.boxes && <g fill="#fff" opacity=".28"><Cells /></g>}
        {/* The letters let the backlight through, so without it they can hardly be seen. */}
        <g fill="#f4f8ff" opacity={view.contrast * (0.22 + 0.78 * light)}>
          <Letters v={view} />
          {c?.line && <rect x={where(c.at).x} y={where(c.at).y + 7 * (DOT + 0.1)} width="13.4" height="2.4" />}
          {c?.block && <rect className="lcd-blink" {...where(c.at)} width="13.4" height="22.6" />}
        </g>
      </>}
    </g>
  );
}

export const LcdI2c = ({ view, contrast }: { view?: LcdView; contrast: number }) => (
  <g>
    <rect x="-6" y="-50" width="330" height="140" rx="4" fill="#1f7a4d" stroke="#145436" /><Screws x0={2} y0={-42} x1={316} y1={82} />
    <Holes at={[[0, 0], [0, 10], [0, 20], [0, 30]]} />
    {["GND", "VCC", "SDA", "SCL"].map((n, i) => <Tag key={n} x={5} y={i * 10 + 1.8} size={5} mid={false}>{n}</Tag>)}
    <Glass view={view} x={34} y={-14} />
    <g transform="translate(270 77)"><rect x="-8" y="-6" width="16" height="12" rx="1.5" fill="#2a63ad" /><g transform={`rotate(${-135 + contrast * 270})`}><circle r="4.2" fill="#d9dee3" /><path d="M-3.4 0H3.4" stroke="#5a6672" strokeWidth="1.4" /></g></g>
    <Tag x={240} y={79} size={5.4}>CONTRAST</Tag>
  </g>
);
const LEGS = ["VSS", "VDD", "V0", "RS", "RW", "E", "D0", "D1", "D2", "D3", "D4", "D5", "D6", "D7", "A", "K"];
export const Lcd1602 = ({ view }: { view?: LcdView }) => (
  <g>
    {LEGS.map((_, i) => <path key={i} d={`M${i * 10} 0V-6`} stroke="#c9b45a" strokeWidth="2" strokeLinecap="round" />)}
    <rect x="-10" y="-130" width="320" height="126" rx="4" fill="#1f7a4d" stroke="#145436" /><Screws x0={-2} y0={-122} x1={302} y1={-12} />
    <Holes at={LEGS.map((_, i) => [i * 10, -9])} />
    {LEGS.map((n, i) => <text key={n} x={i * 10} y={-14} fontSize="5" fill="#e8f0f8" fontFamily="var(--font-mono)" transform={`rotate(-90 ${i * 10} -14)`} dy="1.7">{n}</text>)}
    <Glass view={view} x={14} y={-112} />
  </g>
);

// ---- the OLED ----
/** The dots as a tiny two-colour picture. The browser draws one image instead of up to 8,192 shapes. */
export function oledImage(bits: Uint8Array): string {
  const file = new Uint8Array(62 + 1024), h = new DataView(file.buffer);
  file[0] = 0x42; file[1] = 0x4d; h.setUint32(2, file.length, true); h.setUint32(10, 62, true); h.setUint32(14, 40, true); h.setInt32(18, OLED_W, true); h.setInt32(22, OLED_H, true); h.setUint16(26, 1, true); h.setUint16(28, 1, true); h.setUint32(34, 1024, true);
  file.set([0x10, 0x07, 0x05, 0, 0xff, 0xf7, 0xe6, 0], 54);
  // Rows run from the bottom up.
  for (let y = 0; y < OLED_H; y++) for (let x = 0; x < OLED_W; x++) if ((bits[x + (y >> 3) * OLED_W] >> (y & 7)) & 1) file[62 + (OLED_H - 1 - y) * 16 + (x >> 3)] |= 128 >> (x & 7);
  return `data:image/bmp;base64,${btoa(String.fromCharCode(...file))}`;
}
const Picture = memo(function Picture({ bits }: { bits: Uint8Array }) {
  const lit = bits.reduce((n, b) => { for (; b; b &= b - 1) n++; return n; }, 0);
  return <image data-lit={lit} href={oledImage(bits)} width="104" height="52" preserveAspectRatio="none" style={{ imageRendering: "pixelated" }} />;
}, (a, b) => a.bits.every((v, i) => v === b.bits[i]));
export const Oled = ({ view }: { view?: OledView }) => (
  <g>
    {[0, 10, 20, 30].map((x) => <path key={x} d={`M${x} 0V-6`} stroke="#c9b45a" strokeWidth="2" strokeLinecap="round" />)}
    <rect x="-42" y="-114" width="114" height="110" rx="4" fill="#1d3f78" stroke="#122a52" /><Screws x0={-34} y0={-106} x1={64} y1={-12} />
    <Holes at={[[0, -9], [10, -9], [20, -9], [30, -9]]} />
    {["GND", "VCC", "SCL", "SDA"].map((n, i) => <Tag key={n} x={i * 10} y={-15} size={4.4}>{n}</Tag>)}
    <rect x="-40" y="-98" width="110" height="70" rx="2" fill="#0a0d10" stroke="#2b333b" />
    <g transform="translate(-37 -91)" role="img" aria-label={view?.on ? "OLED screen, on" : "OLED screen, off"} style={view?.on && view.inverted ? { filter: "invert(1)" } : undefined}><rect width="104" height="52" fill="#050710" />{view?.on && <Picture bits={view.bits} />}</g>
  </g>
);

// ---- the tilt sensor ----
export const Tilt = ({ x, y }: { x: number; y: number }) => {
  const rad = Math.PI / 180;
  // Seen from above, a tilted board looks narrower. The legs stay in the breadboard.
  const lean = `translate(35 -34) matrix(${Math.max(0.3, Math.cos(x * rad)).toFixed(3)} ${(x / 400).toFixed(3)} ${(y / 400).toFixed(3)} ${Math.max(0.3, Math.cos(y * rad)).toFixed(3)} 0 0) translate(-35 34)`;
  return (
    <g data-tilt={`${x},${y}`}>
      {Array.from({ length: 8 }, (_, i) => <path key={i} d={`M${i * 10} 0V-8`} stroke="#c9b45a" strokeWidth="2" strokeLinecap="round" />)}
      <g transform={lean}>
        <rect x="-8" y="-66" width="86" height="62" rx="3" fill="#2a4d9c" stroke="#18306a" /><Screws x0={1} y0={-57} x1={69} y1={-57} />
        <Holes at={Array.from({ length: 8 }, (_, i) => [i * 10, -9])} />
        {["VCC", "GND", "SCL", "SDA", "XDA", "XCL", "AD0", "INT"].map((n, i) => <Tag key={n} x={i * 10} y={-15} size={4.2}>{n}</Tag>)}
        <rect x="26" y="-48" width="18" height="18" rx="1" fill="#15191d" stroke="#3a444e" /><circle cx="29.5" cy="-44.5" r="1.2" fill="#8b97a2" />
        <Tag x={35} y={-54} size={5.4}>MPU6050</Tag>
        <rect x="54" y="-44" width="6" height="3" fill="#c98d4a" /><rect x="54" y="-37" width="6" height="3" fill="#c98d4a" /><rect x="8" y="-44" width="9" height="5" fill="#20262c" />
      </g>
    </g>
  );
};
