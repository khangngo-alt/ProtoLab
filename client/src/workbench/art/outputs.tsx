import { RGB, SEGMENTS } from "../../parts/lights";
import type { LedState } from "../../runtime/simulation";

type Leds = Record<string, LedState> | undefined;
const Smoke = ({ x, y }: { x: number; y: number }) => <>{[0, 0.7, 1.4].map((d) => <circle key={d} className="smoke" style={{ animationDelay: `${d}s` }} cx={x + d * 3} cy={y} r="6" fill="#c8ced4" opacity=".5" />)}</>;

export function RgbLed({ id, leds }: { id: string; leds: Leds }) {
  const parts = Object.keys(RGB).map((c) => leds?.[`${id}.${c}`]), level = parts.map((p) => p?.brightness ?? 0), top = Math.max(...level);
  // The brightest colour sets how strongly it glows; the balance between them sets the hue.
  const mix = top ? `rgb(${level.map((l) => Math.round((l / top) * 255)).join(" ")})` : "#fff", glow = `glow-${id}`;
  return (
    <g data-rgb={level.map((l) => l.toFixed(2)).join(" ")}>
      <defs><radialGradient id={glow}><stop offset="0" stopColor={mix} stopOpacity=".9" /><stop offset=".35" stopColor={mix} stopOpacity=".4" /><stop offset="1" stopColor={mix} stopOpacity="0" /></radialGradient></defs>
      <path d="M0 0V-8L5 -13M10 0V-13M20 0V-13M30 0V-8L25 -13" stroke="#aab3bb" strokeWidth="1.6" fill="none" strokeLinecap="round" />
      {top > 0 && <circle cx="15" cy="-21" r="34" fill={`url(#${glow})`} opacity={top} />}
      <path d="M3 -13V-21A12 12 0 0 1 27 -21V-13Z" fill="#dfe6ec" fillOpacity=".85" stroke="#7f8a94" strokeWidth=".8" /><path d="M1 -13H29" stroke="#9aa6b1" strokeWidth="2.4" strokeLinecap="round" />
      {top > 0 && <path d="M3 -13V-21A12 12 0 0 1 27 -21V-13Z" fill={mix} opacity={0.35 + top * 0.6} />}
      {["#d8434a", "#2f9e4f", "#2a62c9"].map((c, i) => <circle key={c} cx={10 + i * 5} cy="-19" r="1.5" fill={parts[i]?.burned ? "#2b2523" : c} />)}
      <path d="M7 -22A8 8 0 0 1 12 -29" stroke="#fff" strokeOpacity=".7" strokeWidth="1.5" fill="none" strokeLinecap="round" />
      {parts.some((p) => p?.burned) && <Smoke x={13} y={-32} />}
    </g>
  );
}

const BAR: Record<string, string> = {
  a: "M13 13H27L24.4 16.4H15.6Z", g: "M14 30L16 28.3H24L26 30L24 31.7H16Z", d: "M13 47H27L24.4 43.6H15.6Z",
  f: "M12 14L15.2 17.2V26.8L13 28.8L12 27.8Z", b: "M28 14L24.8 17.2V26.8L27 28.8L28 27.8Z", e: "M12 46L15.2 42.8V33.2L13 31.2L12 32.2Z", c: "M28 46L24.8 42.8V33.2L27 31.2L28 32.2Z",
};
export function SevenSegment({ id, leds }: { id: string; leds: Leds }) {
  const at = (s: string) => leds?.[`${id}.${s}`], burned = SEGMENTS.some((s) => at(s)?.burned);
  const fill = (s: string) => (at(s)?.burned ? "#141210" : "#4a2a2c");
  return (
    <g data-segments={SEGMENTS.filter((s) => (at(s)?.brightness ?? 0) > 0.05).join("")}>
      <rect x="-6" y="-6" width="52" height="72" rx="2.5" fill="#1b2025" stroke="#5a6672" />
      {[0, 10, 20, 30, 40].flatMap((x) => [0, 60].map((y) => <circle key={`${x}${y}`} cx={x} cy={y} r="1.9" fill="#aab3bb" />))}
      <g transform="translate(20 30) scale(1.28) skewX(-5) translate(-20 -30)">
        {Object.entries(BAR).map(([s, d]) => <g key={s}><path d={d} fill={fill(s)} />{at(s) && <path d={d} fill="#ff4d43" opacity={at(s)!.brightness} />}</g>)}
        <circle cx="31.6" cy="46" r="1.8" fill={fill("dp")} />{at("dp") && <circle cx="31.6" cy="46" r="1.8" fill="#ff4d43" opacity={at("dp")!.brightness} />}
      </g>
      {burned && <Smoke x={18} y={0} />}
    </g>
  );
}

export const Buzzer = ({ active, hz }: { active: boolean; hz?: number }) => (
  <g data-hz={hz}>
    <path d="M0 0H6M30 0H24" stroke="#aab3bb" strokeWidth="1.8" strokeLinecap="round" />
    <circle cx="15" cy="-3" r="20" fill="#20262c" stroke="#5a6672" /><circle cx="15" cy="-3" r="15.5" fill="none" stroke="#38434f" />
    <circle cx="15" cy="-3" r="4" fill="#0a0d10" stroke="#4a545e" />
    {active && <text x="1.5" y="-9" fontSize="10" fontWeight="600" fill="#c9d1d8" textAnchor="middle">+</text>}
    {!active && <path d="M9 7.5V11.5M21 7.5V11.5M12 9.5H18" stroke="#2f9e4f" strokeWidth="1.4" />}
    <circle cx="0" cy="0" r="1.9" fill="#aab3bb" /><circle cx="30" cy="0" r="1.9" fill="#aab3bb" />
    {!!hz && [0, 0.35].map((d) => <circle key={d} className="wave" style={{ animationDelay: `${d}s` }} cx="15" cy="-3" r="20" fill="none" stroke="#f5b83d" strokeWidth="2" />)}
  </g>
);

export const Capacitor = ({ ceramic, uf }: { ceramic: boolean; uf: number }) => {
  const text = uf >= 1 ? `${uf}µ` : uf >= 0.001 ? `${+(uf * 1000).toPrecision(3)}n` : `${+(uf * 1e6).toPrecision(3)}p`;
  return ceramic ? (
    <g>
      <path d="M0 0V-10M10 0V-10" stroke="#aab3bb" strokeWidth="1.6" strokeLinecap="round" />
      <circle cx="5" cy="-17" r="9.5" fill="#d9953f" stroke="#99631f" /><text x="5" y="-14.8" fontSize="6" fontWeight="600" fill="#3a2508" textAnchor="middle">{text}</text>
    </g>
  ) : (
    <g>
      <path d="M0 0V-7M10 0V-7" stroke="#aab3bb" strokeWidth="1.6" strokeLinecap="round" />
      <rect x="-6" y="-33" width="22" height="27" rx="2.5" fill="#27407c" stroke="#16264b" /><rect x="10" y="-33" width="6" height="27" rx="2" fill="#c9d1d8" />
      <path d="M11.4 -26H14.6M11.4 -19.5H14.6M11.4 -13H14.6" stroke="#27407c" strokeWidth="1.6" /><path d="M-6 -30.5H16" stroke="#16264b" strokeWidth=".8" />
      <text x="2" y="-17" fontSize={text.length > 4 ? 5 : 6} fontWeight="600" fill="#eef3fb" textAnchor="middle">{text}</text>
    </g>
  );
};
