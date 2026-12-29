import { memo } from "react";
import { esp32, PRINTED } from "../../parts/esp32";

/** The 30-pin DevKit V1, drawn 10 units to the breadboard hole. `l` is the blue LED. */
export const Esp32 = memo(function Esp32({ l, on }: { l: number; on: boolean }) {
  const label = (name: string) => PRINTED[name] ?? name.replace(/^GND\d$/, "GND").replace("GPIO", "D");
  return (
    <g>
      <rect x="-9" y="-7" width="170" height="104" rx="3.5" fill="#1d2329" stroke="#0b0e11" strokeWidth="1.2" />
      <rect x="-12" y="35" width="22" height="20" rx="2" fill="#c3cbd2" stroke="#8d98a3" /><rect x="-12" y="39" width="15" height="12" fill="#a9b3bc" />
      <g stroke="#0b0e11" strokeWidth=".6">
        <rect x="16" y="22" width="11" height="9" rx="1.2" fill="#d5dbe0" /><circle cx="21.5" cy="26.5" r="2.6" fill="#3a424b" />
        <rect x="16" y="59" width="11" height="9" rx="1.2" fill="#d5dbe0" /><circle cx="21.5" cy="63.5" r="2.6" fill="#3a424b" />
      </g>
      <text x="21.5" y="19.6" fontSize="4.4" fill="#aab4bd" textAnchor="middle">EN</text><text x="21.5" y="73.4" fontSize="4.4" fill="#aab4bd" textAnchor="middle">BOOT</text>
      <rect x="34" y="37" width="14" height="14" rx="1" fill="#0d1013" stroke="#39424b" strokeWidth=".6" />
      <g data-led="power"><rect x="55" y="28" width="6" height="4" rx=".8" fill={on ? "#ff6b6b" : "#6d4a4a"} /></g>
      <g data-led="GPIO2"><rect x="55" y="57" width="6" height="4" rx=".8" fill={l > 0.02 ? "#7db8ff" : "#51637a"} />{l > 0.02 && <circle cx="58" cy="59" r="9" fill="#5ea6ff" opacity={0.5 * l} />}</g>
      <text x="58" y="68" fontSize="4.4" fill="#aab4bd" textAnchor="middle">D2</text>
      <rect x="70" y="19" width="84" height="52" fill="#12171b" />
      <rect x="72" y="21" width="58" height="48" rx="1.5" fill="#bfc7ce" stroke="#89949e" strokeWidth=".8" />
      <text x="101" y="44" fontSize="10" fontWeight="600" fill="#39424b" textAnchor="middle">ESP32</text><text x="101" y="53" fontSize="5" fill="#59646e" textAnchor="middle" fontFamily="var(--font-mono)">WROOM-32</text>
      <path d="M135 65V25H141V60H147V25H151V65" fill="none" stroke="#c9a94b" strokeWidth="1.8" />
      {esp32.pins.map((p) => {
        const top = p.y < 3, x = p.x * 10, y = p.y * 10;
        return (
          <g key={p.name}>
            {p.name.startsWith("GND") ? <rect x={x - 3.4} y={y - 3.4} width="6.8" height="6.8" fill="#d9b64a" /> : <circle cx={x} cy={y} r="3.4" fill="#d9b64a" />}<circle cx={x} cy={y} r="1.7" fill="#8d98a3" />
            <text x={x} y={top ? 10.6 : 83.4} fontSize="4.6" fill="#e9eef2" fontFamily="var(--font-mono)" textAnchor="middle">{label(p.name)}</text>
          </g>
        );
      })}
    </g>
  );
});
export const TouchPad = ({ pressed }: { pressed: boolean }) => (
  <g>
    <path d="M0 0V-10" stroke="#aab3bb" strokeWidth="1.8" strokeLinecap="round" />
    <circle cy="-26" r="15" fill={pressed ? "#e0a94a" : "#c98f3a"} stroke="#7d5620" strokeWidth="1.2" />
    <circle cy="-26" r="10.5" fill="none" stroke="#7d5620" strokeOpacity=".45" strokeWidth=".8" />
    {pressed ? <g fill="none" stroke="#fff" strokeOpacity=".9" strokeWidth="1.3"><circle cy="-26" r="6" /><circle cy="-26" r="17.5" strokeOpacity=".5" /></g> : <path d="M-9.5 -31A11 11 0 0 1 -2 -36.6" stroke="#fff" strokeOpacity=".5" strokeWidth="1.6" fill="none" strokeLinecap="round" />}
  </g>
);
