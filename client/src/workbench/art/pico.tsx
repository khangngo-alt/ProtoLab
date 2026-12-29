import { memo } from "react";
import { pico } from "../../parts/pico";

/** Pins that took too much voltage, marked where they sit. */
export const Scorched = ({ pins }: { pins: { x: number; y: number; name: string }[] }) => (
  <g pointerEvents="none">{pins.map((p) => (
    <g key={p.name} transform={`translate(${p.x * 10} ${p.y * 10})`} data-dead={p.name}>
      <circle r="8" fill="#120d0b" opacity=".75" /><circle r="8" fill="none" stroke="#ff6b6b" strokeWidth="1.2" /><path d="M-3.6 -3.6L3.6 3.6M3.6 -3.6L-3.6 3.6" stroke="#ff6b6b" strokeWidth="1.8" strokeLinecap="round" />
    </g>
  ))}</g>
);

/** Drawn 10 units to the breadboard hole, like everything on the bench. */
export const Pico = memo(function Pico({ l }: { l: number }) {
  const label = (name: string) => name.replace(/^GND\d$/, "GND").replace("GP", "").replace("ADC_VREF", "REF").replace("3V3_EN", "EN");
  return (
    <g>
      <rect x="-7" y="-7" width="204" height="84" rx="3" fill="#0f7a45" stroke="#0a5a33" strokeWidth="1.2" />
      <rect x="-12" y="24" width="24" height="22" rx="2" fill="#c3cbd2" stroke="#8d98a3" /><rect x="-12" y="28" width="17" height="14" fill="#a9b3bc" />
      <rect x="82" y="22" width="26" height="26" rx="1.5" fill="#1b2025" /><text x="95" y="36.6" fontSize="4.6" fill="#8b97a3" textAnchor="middle" fontFamily="var(--font-mono)">RP2040</text>
      <rect x="28" y="28" width="12" height="16" rx="1.5" fill="#e9edf0" stroke="#aab4bd" strokeWidth=".6" /><circle cx="34" cy="36" r="3.6" fill="#c9d1d8" />
      <rect x="52" y="30" width="9" height="11" rx="1" fill="#2a3037" />
      <text x="146" y="38.6" fontSize="10" fontWeight="600" fill="#e9f7ef" textAnchor="middle">Pico</text>
      <rect x="18" y="19" width="6" height="4" rx=".8" fill={l > 0.02 ? "#7dff9a" : "#c9d3d6"} />{l > 0.02 && <circle cx="21" cy="21" r="8" fill="#7dff9a" opacity={0.45 * l} />}
      <text x="26.5" y="23" fontSize="4.8" fill="#e9f7ef">LED</text>
      {pico.pins.map((p) => {
        const top = p.y < 3, x = p.x * 10, y = p.y * 10, ground = p.name.startsWith("GND");
        return (
          <g key={p.name}>
            {ground ? <rect x={x - 3.4} y={y - 3.4} width="6.8" height="6.8" fill="#d9b64a" /> : <circle cx={x} cy={y} r="3.4" fill="#d9b64a" />}<circle cx={x} cy={y} r="1.7" fill="#8d98a3" />
            <text x={x} y={top ? 10.8 : 63.4} fontSize={label(p.name).length > 3 ? 4 : 4.8} fill="#e9f7ef" fontFamily="var(--font-mono)" textAnchor="middle">{label(p.name)}</text>
          </g>
        );
      })}
    </g>
  );
});
