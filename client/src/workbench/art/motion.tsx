import type { Part } from "@protolab/shared";
import { dhtKind } from "../../parts/sensors";

const Pins = ({ n, y = -4 }: { n: number; y?: number }) => <>{Array.from({ length: n }, (_, i) => <path key={i} d={`M${i * 10} 0V${y}`} stroke="#c9b45a" strokeWidth="2" strokeLinecap="round" />)}</>;
const Tag = ({ x, y, children, size = 4.6, fill = "#e8f0f8" }: { x: number; y: number; children: string; size?: number; fill?: string }) => <text x={x} y={y} fontSize={size} fill={fill} fontFamily="var(--font-mono)" textAnchor="middle">{children}</text>;
type Live = Record<string, number> | undefined;

export const Servo = ({ live }: { live: Live }) => {
  const angle = live?.angle ?? 90;
  return (
    <g data-angle={Math.round(angle)}>
      {["#7a5230", "#d8434a", "#f08a3c"].map((c, i) => <path key={c} d={`M${i * 10} -6C${i * 10} -20 ${2 + i * 5} -18 ${3 + i * 5} -30`} fill="none" stroke={c} strokeWidth="2.6" />)}
      <rect x="-5" y="-8" width="30" height="9" rx="1.5" fill="#20262c" stroke="#5a6672" />
      {[0, 10, 20].map((x) => <circle key={x} cx={x} cy="0" r="1.8" fill="#c9b45a" />)}
      <rect x="-38" y="-68" width="94" height="8" rx="1.5" fill="#2f6fc0" transform="translate(0 16)" /><rect x="-30" y="-74" width="78" height="44" rx="3" fill="#2a63ad" stroke="#1c4377" />
      <circle cx="-33.5" cy="-48" r="1.8" fill="#16264b" /><circle cx="51.5" cy="-48" r="1.8" fill="#16264b" />
      <Tag x={-10} y={-42} size={6}>SERVO</Tag>
      <circle cx="26" cy="-52" r="16" fill="#3a79cb" stroke="#1c4377" />
      <g transform={`rotate(${90 - angle} 26 -52)`}><path d="M20.5 -50L23 -116A3.2 3.2 0 0 1 29 -116L31.5 -50Z" fill="#f2f5f7" stroke="#98a4af" />{[-70, -84, -98, -110].map((y) => <circle key={y} cx="26" cy={y} r="1.3" fill="#98a4af" />)}</g>
      <circle cx="26" cy="-52" r="7" fill="#f2f5f7" stroke="#98a4af" /><circle cx="26" cy="-52" r="2.4" fill="#7f8a94" />
    </g>
  );
};

/** The blurred disc still shows it is running when spinning is switched off. */
const still = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
export const Motor = ({ live }: { live: Live }) => {
  const speed = live?.speed ?? 0, blur = Math.min(0.5, Math.abs(speed) * 0.55);
  return (
    <g data-speed={speed.toFixed(2)}>
      <path d="M0 0V-18M20 0V-18" stroke="#c9b45a" strokeWidth="2.4" strokeLinecap="round" />
      <rect x="-10" y="-42" width="40" height="27" rx="4" fill="#b9c2ca" stroke="#7f8a94" /><rect x="-10" y="-23" width="40" height="8" rx="2" fill="#f2f5f7" stroke="#7f8a94" strokeWidth=".6" />
      <path d="M10 -42V-60" stroke="#7f8a94" strokeWidth="4" />
      <circle cx="10" cy="-65" r="33" fill="#f5b83d" opacity={blur * 0.5} />
      <g transform={`rotate(${still ? 0 : live?.turn ?? 0} 10 -65)`} fill="#f5b83d" stroke="#a87613" strokeWidth=".8" opacity={1 - blur}>
        {[0, 120, 240].map((a) => <path key={a} transform={`rotate(${a} 10 -65)`} d="M10 -65C0 -72 0 -92 9 -98C18 -94 18 -76 10 -65Z" />)}
      </g>
      <circle cx="10" cy="-65" r="4.5" fill="#dfe6ec" stroke="#7f8a94" />
    </g>
  );
};

const Terminal = ({ x, y }: { x: number; y: number }) => <g><rect x={x - 7} y={y - 7} width="14" height="14" fill="#2f8f5b" stroke="#1d5c3a" /><circle cx={x} cy={y} r="4" fill="#c6ced6" stroke="#5a6672" strokeWidth=".6" /><path d={`M${x - 2.4} ${y - 2.4}L${x + 2.4} ${y + 2.4}`} stroke="#5a6672" /></g>;
export const Driver = ({ part, live }: { part: Part; live: Live }) => (
  <g>
    <rect x="-8" y="-8" width="186" height="186" rx="4" fill="#a8323a" stroke="#74212a" />
    {[[2, 2], [168, 2], [2, 168], [168, 168]].map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r="4.5" fill="#171c22" stroke="#d9b64a" />)}
    <rect x="45" y="6" width="80" height="58" rx="2" fill="#20262c" stroke="#0c0f12" />{Array.from({ length: 9 }, (_, i) => <path key={i} d={`M${51 + i * 8.5} 8V62`} stroke="#4a545e" strokeWidth="3" />)}
    <Tag x={85} y={80} size={9}>L298N</Tag>
    {[[0, 50, "OUT1"], [0, 80, "OUT2"], [170, 50, "OUT3"], [170, 80, "OUT4"]].map(([x, y, t]) => <g key={t}><Terminal x={+x} y={+y} /><Tag x={+x ? 151 : 20} y={+y + 2}>{String(t)}</Tag></g>)}
    {[[20, "12V"], [40, "GND"], [60, "5V"]].map(([x, t]) => <g key={t}><Terminal x={+x} y={170} /><Tag x={+x} y={158}>{String(t)}</Tag></g>)}
    {["ENA", "IN1", "IN2", "IN3", "IN4", "ENB"].map((t, i) => <g key={t}><rect x={86 + i * 10} y="166" width="8" height="8" fill="#20262c" /><circle cx={90 + i * 10} cy="170" r="1.9" fill="#d9b64a" /><text x={91.8 + i * 10} y="148" fontSize="4.6" fill="#e8f0f8" fontFamily="var(--font-mono)" transform={`rotate(-90 ${91.8 + i * 10} 148)`} textAnchor="middle">{t}</text></g>)}
    {(["ena", "enb"] as const).map((k, i) => part.props[k] !== "off" && <g key={k} data-jumper={k}><rect x={85 + i * 50} y="154" width="10" height="10" rx="1.5" fill="#2a62c9" stroke="#16264b" /></g>)}
    {[[30, live?.a ?? 0, "A"], [140, live?.b ?? 0, "B"]].map(([x, d, t]) => <g key={t} transform={`translate(${x} 105)`}><circle r="8" fill={d ? "#3dd68c" : "#74212a"} stroke="#5b1a21" />{!!d && <path d={+d > 0 ? "M-3 -4L4 0L-3 4Z" : "M3 -4L-4 0L3 4Z"} fill="#0d2a1b" />}<Tag x={0} y={16}>{`Motor ${t}`}</Tag></g>)}
    <rect x="16" y="128" width="8" height="5" rx="1" fill={live?.on ? "#ff4d43" : "#5b1a21"} />
  </g>
);

export const Sonar = ({ live, now }: { live: Live; now: number }) => {
  const age = live?.pinged === undefined ? 1e9 : now - live.pinged;
  return (
    <g>
      <Pins n={4} />
      <rect x="-55" y="-74" width="140" height="72" rx="3" fill="#1f5fa8" stroke="#163f70" />
      {[-22, 52].map((x) => <g key={x}><circle cx={x} cy="-40" r="25" fill="#c6ced6" stroke="#7f8a94" strokeWidth="1.5" /><circle cx={x} cy="-40" r="19" fill="#39424b" />{[5, 10, 15].map((r) => <circle key={r} cx={x} cy="-40" r={r} fill="none" stroke="#6b7783" strokeWidth=".8" />)}<circle cx={x} cy="-40" r="25" fill="none" stroke="#f5b83d" strokeWidth="2" opacity={age < 150 ? 1 - age / 150 : 0} /></g>)}
      <Tag x={15} y={-62} size={6}>HC-SR04</Tag>
      {["Vcc", "Trig", "Echo", "Gnd"].map((t, i) => <Tag key={t} x={i * 10} y={-7} size={4.2}>{t}</Tag>)}
    </g>
  );
};
export const Climate = ({ part }: { part: Part }) => {
  const white = dhtKind(part) === "DHT22";
  return (
    <g>
      <Pins n={4} />
      <rect x="-14" y="-74" width="58" height="71" rx="3" fill={white ? "#eef1f4" : "#3f8fd6"} stroke={white ? "#9aa6b1" : "#235d92"} />
      {Array.from({ length: 5 }, (_, i) => Array.from({ length: 5 }, (_, k) => <rect key={`${i}${k}`} x={-9 + k * 10} y={-68 + i * 9.5} width="7" height="6" rx="1" fill={white ? "#b4bec7" : "#235d92"} />))}
      <Tag x={15} y={-10} size={6.5} fill={white ? "#29323c" : "#eef5fc"}>{dhtKind(part)}</Tag>
    </g>
  );
};
export const Eye = ({ live }: { live: Live }) => (
  <g data-motion={live?.out ? 1 : 0}>
    <Pins n={3} />
    <rect x="-30" y="-84" width="80" height="81" rx="3" fill="#2b7a46" stroke="#1a4f2c" />
    <rect x="-19" y="-75" width="58" height="58" rx="6" fill="#dfe6ec" stroke="#aeb8c1" /><circle cx="10" cy="-46" r="26" fill="#f2f5f7" stroke="#c3cbd2" />
    <path d="M10 -72V-20M-16 -46H36M-8 -64L28 -28M-8 -28L28 -64" stroke="#d3dae0" strokeWidth="1" /><circle cx="10" cy="-46" r="13" fill="none" stroke="#d3dae0" />
    {!!live?.out && <circle cx="10" cy="-46" r="26" fill="#ff4d43" opacity=".35" />}
    {["VCC", "OUT", "GND"].map((t, i) => <Tag key={t} x={i * 10} y={-7} size={4.2}>{t}</Tag>)}
  </g>
);

/** Shown on a board that has lost power and is starting over. */
export const Restarting = ({ w }: { w: number }) => (
  <g data-testid="restarting" pointerEvents="none">
    <rect x={w / 2 - 88} y="70" width="176" height="30" rx="6" fill="#171c22" stroke="#ff6b6b" strokeWidth="2" /><text x={w / 2} y="89.5" fontSize="12.5" fontWeight="600" fill="#ff8a8a" textAnchor="middle">Power dipped. Restarting…</text>
  </g>
);
