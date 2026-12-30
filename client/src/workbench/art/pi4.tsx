import { memo } from "react";
import { pi4 } from "../../parts/pi4";

const METAL = "#c3cbd2", EDGE = "#8d98a3", INK = "#e9f7ef";
/** A Raspberry Pi 4 with its header along the top, drawn 10 units to the breadboard hole. */
export const Pi4 = memo(function Pi4({ on }: { on: boolean }) {
  const port = (x: number, y: number, w: number, h: number, label: string, size = 5) => (
    <g><rect x={x} y={y} width={w} height={h} rx="1.5" fill={METAL} stroke={EDGE} strokeWidth=".8" /><rect x={x + 3} y={y + 3} width={w - 6} height={h - 6} rx="1" fill="#a9b3bc" /><text x={x + w / 2} y={y + h / 2 + 1.8} fontSize={size} fill="#39424b" textAnchor="middle">{label}</text></g>
  );
  return (
    <g>
      <rect x="-33" y="-9" width="335" height="220" rx="11" fill="#0f7a45" stroke="#0a5a33" strokeWidth="1.2" />
      {[[-19, 5], [209, 5], [-19, 197], [209, 197]].map(([x, y]) => <g key={`${x}${y}`}><circle cx={x} cy={y} r="8" fill="#d9b64a" /><circle cx={x} cy={y} r="5.2" fill="#171c21" /></g>)}
      <rect x="-5.5" y="-5.5" width="201" height="21" rx="1.5" fill="#15191d" stroke="#0b0e11" strokeWidth=".8" />
      {pi4.pins.map((p, i) => <g key={p.name}>{i === 0 ? <rect x={p.x * 10 - 3.4} y={p.y * 10 - 3.4} width="6.8" height="6.8" fill="none" stroke="#e9eef2" strokeWidth=".7" /> : null}<rect x={p.x * 10 - 2} y={p.y * 10 - 2} width="4" height="4" fill="#d9b64a" /></g>)}
      <g fontSize="4.2" fill={INK} fontFamily="var(--font-mono)" textAnchor="middle">
        {pi4.pins.map((p, i) => {
          const x = p.x * 10, even = i % 2 === 1, said = p.name.replace(/^GND\d$/, "GND").replace(/_2$/, "").replace("GPIO", "").replace("3V3", "3V").replace("ID_", "");
          return <text key={p.name} x={x} y={even ? 28.6 : 22.6} fillOpacity={even ? 0.75 : 1}>{said}</text>;
        })}
      </g>
      <text x="-10" y="22.6" fontSize="3.6" fill={INK} textAnchor="end">inner row</text><text x="-10" y="28.6" fontSize="3.6" fill={INK} fillOpacity=".75" textAnchor="end">edge row</text>
      <rect x="52" y="60" width="58" height="58" rx="2" fill="#c9d0d6" stroke={EDGE} strokeWidth=".8" /><text x="81" y="92" fontSize="6" fill="#59646e" textAnchor="middle" fontFamily="var(--font-mono)">BCM2711</text>
      <rect x="128" y="62" width="44" height="54" rx="1.5" fill="#15191d" /><text x="150" y="91" fontSize="5" fill="#8b97a3" textAnchor="middle">RAM</text>
      <rect x="-22" y="48" width="42" height="34" rx="2" fill={METAL} stroke={EDGE} strokeWidth=".8" /><text x="-1" y="67" fontSize="5" fill="#59646e" textAnchor="middle">Wi-Fi</text>
      <text x="112" y="46" fontSize="11" fontWeight="600" fill={INK} textAnchor="middle">Raspberry Pi 4</text>
      <g data-led="power"><rect x="-27" y="150" width="6" height="4" rx=".8" fill={on ? "#ff6b6b" : "#7a4444"} /></g><text x="-18" y="153.7" fontSize="4.4" fill={INK}>PWR</text>
      {port(-8, 190, 34, 26, "USB-C", 6)}{port(56, 194, 28, 22, "HDMI")}{port(112, 194, 28, 22, "HDMI")}<circle cx="172" cy="202" r="10" fill="#15191d" /><circle cx="172" cy="202" r="4.4" fill="#39424b" />
      {port(246, 0, 70, 58, "Ethernet", 8)}{port(246, 70, 70, 56, "USB", 9)}{port(246, 140, 70, 56, "USB", 9)}
    </g>
  );
});
