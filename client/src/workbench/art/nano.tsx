import { memo } from "react";
import { nano } from "../../parts/nano";

/** Drawn 10 units to the breadboard hole, like everything on the bench. */
export const Nano = memo(function Nano({ on, l }: { on: boolean; l: number }) {
  const label = (name: string) => name.replace(/^GND\d$/, "GND").replace(/^RESET2?$/, "RST").replace("AREF", "REF");
  return (
    <g>
      <rect x="-10" y="-6" width="166" height="72" rx="3" fill="#0d7680" stroke="#0a5b63" strokeWidth="1.2" />
      <rect x="-17" y="20" width="24" height="20" rx="1.5" fill="#b9c2ca" stroke="#8d98a3" /><rect x="-17" y="24" width="18" height="12" fill="#a4aeb8" />
      <rect x="54" y="19" width="22" height="22" rx="1" transform="rotate(45 65 30)" fill="#1b2025" />
      <text x="98" y="33.5" fontSize="10" fontWeight="600" fill="#e8f6f7" textAnchor="middle">NANO</text>
      <rect x="117" y="24" width="7" height="12" rx="1" fill="#c6ced6" /><circle cx="120.5" cy="30" r="2.4" fill="#e8edf2" />
      <rect x="132" y="22" width="6" height="4" rx=".8" fill={l > 0.02 ? "#ffd25c" : "#c9d3d6"} />{l > 0.02 && <circle cx="135" cy="24" r="8" fill="#ffd25c" opacity={0.4 * l} />}
      <text x="141" y="26.4" fontSize="5.5" fill="#e8f6f7">L</text>
      <rect x="132" y="34" width="6" height="4" rx=".8" fill={on ? "#5cf0a4" : "#c9d3d6"} />{on && <circle cx="135" cy="36" r="7" fill="#5cf0a4" opacity=".35" />}
      <text x="141" y="38.4" fontSize="5.5" fill="#e8f6f7">ON</text>
      {nano.pins.map((p) => {
        const top = p.y < 3, x = p.x * 10, y = p.y * 10;
        return (
          <g key={p.name}>
            <circle cx={x} cy={y} r="3.4" fill="#d9b64a" /><circle cx={x} cy={y} r="1.7" fill="#8d98a3" />
            <text x={x} y={top ? 10.6 : 53.6} fontSize="4.8" fill="#e8f6f7" fontFamily="var(--font-mono)" textAnchor="middle">{label(p.name)}</text>
          </g>
        );
      })}
    </g>
  );
});
