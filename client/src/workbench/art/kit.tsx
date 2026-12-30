import type { Part } from "@protolab/shared";
import { buckVolts, cellsOf } from "../../parts/power";

type Live = Record<string, number> | undefined;
const Tag = ({ x, y, children, size = 4.6, fill = "#e8f0f8", anchor = "middle" }: { x: number; y: number; children: string; size?: number; fill?: string; anchor?: "start" | "middle" | "end" }) => <text x={x} y={y} fontSize={size} fill={fill} fontFamily="var(--font-mono)" textAnchor={anchor}>{children}</text>;
const Pad = ({ x, y }: { x: number; y: number }) => <g><circle cx={x} cy={y} r="4.6" fill="#d9b64a" stroke="#8a6d1f" /><circle cx={x} cy={y} r="2" fill="#2b2410" /></g>;
const Header = ({ x, y }: { x: number; y: number }) => <g><rect x={x - 4} y={y - 4} width="8" height="8" fill="#20262c" /><circle cx={x} cy={y} r="1.9" fill="#d9b64a" /></g>;

/** AA batteries side by side, every second one turned round, as holders have them. */
export const BatteryPack = ({ part }: { part: Part }) => {
  const n = cellsOf(part.props), w = 82 / n;
  return (
    <g>
      <path d="M0 0C0 8 4 8 6 14M30 0C30 8 26 8 24 14" fill="none" strokeWidth="2.6" stroke="#d8434a" /><path d="M30 0C30 8 26 8 24 14" fill="none" strokeWidth="2.6" stroke="#15191d" />
      <rect x="-30" y="12" width="90" height="92" rx="4" fill="#20262c" stroke="#5a6672" />
      {Array.from({ length: n }, (_, i) => {
        const x = -26 + i * w, up = i % 2 === 0, cap = Math.min(w - 3, 12);
        return (
          <g key={i} data-cell={i}>
            <rect x={x + 1} y="20" width={w - 2} height="76" rx="3" fill="#2f7d5b" stroke="#17452f" />
            <rect x={x + 1} y={up ? 20 : 74} width={w - 2} height="22" rx="3" fill="#d79a35" />
            <rect x={x + w / 2 - cap / 4} y={up ? 16.5 : 96} width={cap / 2} height="3.5" fill="#c6ced6" />
            <text x={x + w / 2} y={up ? 36 : 89} fontSize="11" fontWeight="600" fill="#1f262d" textAnchor="middle">+</text>
          </g>
        );
      })}
      <circle cx="0" cy="0" r="4.4" fill="#d8434a" stroke="#f2f5f7" strokeWidth="1" /><circle cx="30" cy="0" r="4.4" fill="#15191d" stroke="#f2f5f7" strokeWidth="1" />
      <Tag x={15} y={62} size={10} fill="#f2f5f7">{`${n * 1.5}V`}</Tag>
    </g>
  );
};

export const Buck = ({ part }: { part: Part }) => (
  <g>
    <rect x="-10" y="-5" width="190" height="90" rx="3" fill="#1f5fa8" stroke="#163f70" />
    {[[0, 10, "IN+"], [0, 70, "IN−"], [170, 10, "OUT+"], [170, 70, "OUT−"]].map(([x, y, t]) => <g key={t}><Pad x={+x} y={+y} /><Tag x={+x ? 160 : 10} y={+y + 2} size={6} anchor={+x ? "end" : "start"}>{String(t)}</Tag></g>)}
    {[38, 134].map((x) => <g key={x}><circle cx={x} cy="43" r="13" fill="#c6ced6" stroke="#7f8a94" /><path d={`M${x - 11.5} 49A13 13 0 0 1 ${x - 11.5} 37Z`} fill="#20262c" /></g>)}
    <rect x="56" y="30" width="22" height="24" rx="1.5" fill="#20262c" stroke="#0c0f12" /><Tag x={67} y={44} size={4}>LM2596</Tag>
    <rect x="84" y="28" width="30" height="30" rx="4" fill="#39424b" stroke="#20262c" /><circle cx="99" cy="43" r="10" fill="#b97a3c" stroke="#7a4d22" /><circle cx="99" cy="43" r="4" fill="#39424b" />
    <rect x="56" y="3" width="58" height="18" rx="2" fill="#10151a" stroke="#0c0f12" /><text x="85" y="16.5" fontSize="12.5" fill="#ff8b6b" fontFamily="var(--font-mono)" textAnchor="middle">{`${buckVolts(part.props).toFixed(1)}V`}</text>
    <rect x="72" y="66" width="26" height="12" rx="1.5" fill="#2a62c9" stroke="#16264b" /><circle cx="91" cy="72" r="3.6" fill="#d9b64a" /><path d="M88.5 72H93.5" stroke="#6b5312" />
  </g>
);

export const Transistor = () => (
  <g>
    <path d="M0 0V-10L3 -14M10 0V-14M20 0V-10L17 -14" stroke="#aab3bb" strokeWidth="1.8" fill="none" strokeLinecap="round" />
    <path d="M-4 -13V-24A14 11 0 0 1 24 -24V-13Z" fill="#20262c" stroke="#5a6672" /><path d="M-4 -13H24" stroke="#39424b" strokeWidth="2" />
    <Tag x={10} y={-21} size={5.4}>PN2222</Tag>
    {["E", "B", "C"].map((t, i) => <Tag key={t} x={i * 10} y={-14.6} size={4.6} fill="#ffc95c">{t}</Tag>)}
  </g>
);

const COLORS = ["#4d8df0", "#ff9ac1", "#f2cf1d", "#f08a3c", "#d8434a"];
export const Stepper = ({ live }: { live: Live }) => {
  const angle = live?.angle ?? 0;
  return (
    <g data-angle={Math.round(angle)}>
      {COLORS.map((c, i) => <path key={c} d={`M${i * 10} 0C${i * 10} -10 ${12 + i * 4} -8 ${12 + i * 4} -18`} fill="none" stroke={c} strokeWidth="2.6" />)}
      <rect x="-5" y="-4" width="50" height="8" rx="1.5" fill="#f2f5f7" stroke="#98a4af" />{COLORS.map((c, i) => <circle key={c} cx={i * 10} cy="0" r="1.9" fill="#c9b45a" />)}
      <rect x="-28" y="-72" width="96" height="14" rx="7" fill="#aeb8c1" stroke="#7f8a94" />{[-21, 61].map((x) => <circle key={x} cx={x} cy="-65" r="3" fill="#39424b" />)}
      <circle cx="20" cy="-65" r="46" fill="#c6ced6" stroke="#7f8a94" strokeWidth="1.5" /><circle cx="20" cy="-65" r="38" fill="none" stroke="#aeb8c1" />
      <rect x="4" y="-29" width="32" height="13" rx="2" fill="#2a62c9" stroke="#16264b" />
      {/* Marks around the shaft make small turns easy to see. */}
      {Array.from({ length: 12 }, (_, i) => <path key={i} d="M20 -100V-105" transform={`rotate(${i * 30} 20 -65)`} stroke="#5a6672" strokeWidth={i % 3 ? 1 : 2} />)}
      <g transform={`rotate(${+angle.toFixed(1)} 20 -65)`}><path d="M15 -65L18.6 -96H21.4L25 -65Z" fill="#f5b83d" stroke="#a87613" /><circle cx="20" cy="-65" r="8" fill="#d9b64a" stroke="#8a6d1f" /><path d="M16 -61.5H24" stroke="#8a6d1f" strokeWidth="1.4" /></g>
    </g>
  );
};

export const StepDriver = ({ live }: { live: Live }) => (
  <g>
    <rect x="-9" y="-9" width="148" height="130" rx="4" fill="#2b7a46" stroke="#1a4f2c" />
    {[[0, 0], [130, 0], [0, 112], [130, 112]].map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r="4" fill="#171c22" stroke="#d9b64a" />)}
    <rect x="36" y="38" width="42" height="24" rx="2" fill="#20262c" stroke="#0c0f12" /><Tag x={57} y={52} size={6}>ULN2003</Tag>
    {[1, 2, 3, 4].map((n) => {
      const lit = live?.[n] ? 1 : 0, x = 34 + (n - 1) * 15.5;
      return (
        <g key={n}>
          <Header x={0} y={20 + n * 10} /><Tag x={8} y={22 + n * 10} size={6} anchor="start">{`IN${n}`}</Tag>
          <rect x={x - 3.5} y="10" width="7" height="10" rx="1.5" data-lit={lit} fill={lit ? "#ff4d43" : "#5b1a21"} stroke="#3a1015" />{!!lit && <circle cx={x} cy="15" r="9" fill="#ff4d43" opacity=".35" />}<Tag x={x} y={28} size={5}>{"ABCD"[n - 1]}</Tag>
          <Tag x={118} y={22 + n * 10} size={6} anchor="end">{`OUT${n}`}</Tag>
        </g>
      );
    })}
    <rect x="123" y="24" width="14" height="52" rx="2" fill="#f2f5f7" stroke="#98a4af" />{COLORS.map((c, i) => <circle key={c} cx="130" cy={30 + i * 10} r="2.6" fill={c} />)}<Tag x={118} y={72} size={6} anchor="end">COM</Tag>
    <Header x={0} y={90} /><Header x={0} y={100} /><Tag x={8} y={92.4} size={7.5} anchor="start">− GND</Tag><Tag x={8} y={102.4} size={7.5} anchor="start">+ 5V</Tag>
  </g>
);

export const IrReceiver = ({ hears }: { hears: boolean }) => (
  <g data-hears={hears ? 1 : 0}>
    {[0, 10, 20].map((x) => <path key={x} d={`M${x} 0V-12`} stroke="#aab3bb" strokeWidth="1.8" strokeLinecap="round" />)}
    <rect x="-5" y="-48" width="30" height="38" rx="3" fill="#20262c" stroke="#5a6672" /><circle cx="10" cy="-32" r="11" fill="#39424b" stroke="#5a6672" /><path d="M4 -37A8 8 0 0 1 11 -40" stroke="#9dabb9" strokeWidth="1.5" fill="none" strokeLinecap="round" />
    {hears && <circle cx="10" cy="-32" r="11" fill="#ff4d43" opacity=".6" />}
    {["OUT", "GND", "VCC"].map((t, i) => <Tag key={t} x={i * 10} y={-12.6} size={4}>{t}</Tag>)}
  </g>
);
