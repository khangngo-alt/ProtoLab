import type { Part } from "@protolab/shared";
import { ROOM_LIGHT } from "../../parts/ldr";
import { CLIMATE, RANGE, SOIL } from "../../parts/sensors";
import { KEYS } from "../../parts/remote";
import type { Interaction } from "../../parts/types";

type Pt = { x: number; y: number };
/** A slider beside a sensor. Drawn above everything, so no part can cover it. Positions are in drawing units from the part's origin. */
interface Slider { key: string; x: number; y: number; w: number; min: number; max: number; start: number; step: number; icon: "light" | "temp" | "humid"; show?(v: number): string }
const SLIDERS: Record<string, Slider[]> = {
  ldr: [{ key: "light", x: -14, y: -40, w: 48, min: 0, max: 1, start: ROOM_LIGHT, step: 0.001, icon: "light" }],
  soil: [{ key: "wet", x: -18, y: -118, w: 48, min: 0, max: 100, start: SOIL.wet, step: 1, icon: "humid", show: (v) => `${v}%` }],
  dht: [
    { key: "temp", x: -20, y: -90, w: 56, min: -10, max: 50, start: CLIMATE.temp, step: 1, icon: "temp", show: (v) => `${v}°C` },
    { key: "humid", x: -20, y: -114, w: 56, min: 0, max: 100, start: CLIMATE.humid, step: 1, icon: "humid", show: (v) => `${v}%` },
  ],
};
/** Where the object in front of a distance sensor can go. Close distances get more room, since that is where the interesting ones are. */
const FAR = { x: 15, near: -94, far: -206, none: -222 };
const LOG = Math.log(RANGE.max / RANGE.min);
const objectY = (cm: number) => (cm > RANGE.max ? FAR.none : FAR.near + (FAR.far - FAR.near) * (Math.log(Math.max(RANGE.min, cm) / RANGE.min) / LOG));
export const distanceText = (cm: number) => (cm > RANGE.max ? "Nothing" : `${cm} cm`);
/** How far controls reach above a part, in grid units. */
export const HEADROOM: Record<string, number> = { "hc-sr04": 24.5, dht: 12.8, pir: 11.6, ldr: 5.2, soil: 13.2, mpu6050: 16.6, "ir-receiver": 21.5 };
/** The remote: three buttons to a row, above its receiver. */
const REMOTE = { x: -22, y: -210, w: 64, gap: 20, top: 11 };
/** The tilt pad: a square with a ball that rolls to the low side. */
const PAD = { x: 35, y: -120, half: 40, max: 90 };
export const hasControls = (type: string) => type in HEADROOM;

/** What moving a control to this spot sets. `p` is in drawing units, as the part sees it before rotation. */
export function setControl(type: string, key: string, p: Pt): Interaction {
  if (key.startsWith("key:")) return { key: Number(key.slice(4)) };
  if (key === "wave") return { wave: true };
  if (key === "tilt") {
    // Near the middle it settles flat, which is hard to hit by hand.
    const at = (d: number) => { const v = Math.round((Math.max(-1, Math.min(1, d / PAD.half)) * PAD.max)); return Math.abs(v) < 4 ? 0 : v; };
    return { tiltX: at(p.x - PAD.x), tiltY: at(PAD.y - p.y) };
  }
  if (key === "cm") {
    const t = (p.y - FAR.near) / (FAR.far - FAR.near);
    return { cm: t > 1.05 ? RANGE.none : Math.round(RANGE.min * Math.exp(LOG * Math.min(1, Math.max(0, t)))) };
  }
  const s = SLIDERS[type].find((x) => x.key === key)!, t = Math.min(1, Math.max(0, (p.x - s.x) / s.w));
  return { [key]: Number((Math.round((s.min + t * (s.max - s.min)) / s.step) * s.step).toFixed(3)) };
}

const Icon = ({ kind, x, y }: { kind: Slider["icon"]; x: number; y: number }) => kind === "light"
  ? <path d={`M${x + 1.6} ${y - 4.2}A4.6 4.6 0 1 0 ${x + 3.4} ${y + 2.4}A5.2 5.2 0 0 1 ${x + 1.6} ${y - 4.2}Z`} fill="#9dabb9" />
  : kind === "temp" ? <g><path d={`M${x} ${y - 5}V${y + 2}`} stroke="#ff8b6b" strokeWidth="3" strokeLinecap="round" /><circle cx={x} cy={y + 3.4} r="3" fill="#ff8b6b" /></g>
  : <path d={`M${x} ${y - 6}C${x + 5} ${y} ${x + 4} ${y + 5} ${x} ${y + 5}C${x - 4} ${y + 5} ${x - 5} ${y} ${x} ${y - 6}Z`} fill="#5aa9f0" />;

const spot = (id: string, key: string) => ({ "data-control": id, "data-key": key });
export function Controls({ part, act, live }: { part: Part; act: Interaction | undefined; live: Record<string, number> | undefined }) {
  // Text stays readable whichever way the part is turned.
  const level = (x: number, y: number) => `rotate(${-part.rotation} ${x} ${y})`;
  const on = (key: string) => spot(part.id, key);
  if (part.type === "hc-sr04") {
    const cm = Number(act?.cm ?? RANGE.start), y = objectY(cm), none = cm > RANGE.max;
    return (
      <g>
        <path d={`M${FAR.x} -78V${FAR.none}`} stroke="#9dabb9" strokeWidth="1.2" strokeDasharray="2 5" pointerEvents="none" />
        {!none && <path d={`M${FAR.x - 22} -78L${FAR.x - 26} ${y + 8}M${FAR.x + 22} -78L${FAR.x + 26} ${y + 8}`} stroke="#f5b83d" strokeOpacity=".55" strokeWidth="1.2" pointerEvents="none" />}
        <g {...on("cm")} style={{ cursor: "ns-resize" }}>
          <rect x={FAR.x - 34} y={y - 10} width="68" height="20" rx="4" fill={none ? "#1f262e" : "#b98a57"} stroke={none ? "#5a6672" : "#6f4d28"} strokeWidth="1.4" strokeDasharray={none ? "4 3" : undefined} />
          <text x={FAR.x} y={y + 4} transform={level(FAR.x, y)} fontSize="11" fontWeight="600" fill={none ? "#9dabb9" : "#1d1206"} textAnchor="middle">{distanceText(cm)}</text>
        </g>
      </g>
    );
  }
  if (part.type === "mpu6050") {
    const tx = Number(act?.tiltX ?? 0), ty = Number(act?.tiltY ?? 0), { x, y, half } = PAD, bx = x + (tx / PAD.max) * half, by = y - (ty / PAD.max) * half;
    return (
      <g {...on("tilt")} style={{ cursor: "move" }}>
        <rect x={x - half - 6} y={y - half - 6} width={half * 2 + 12} height={half * 2 + 12} rx="10" fill="#1f262e" stroke="#38434f" />
        <path d={`M${x - half} ${y}H${x + half}M${x} ${y - half}V${y + half}`} stroke="#38434f" strokeWidth="1.2" /><circle cx={x} cy={y} r="13" fill="none" stroke="#38434f" strokeWidth="1.2" />
        <path d={`M${x} ${y}L${bx} ${by}`} stroke="#f5b83d" strokeWidth="2.4" strokeLinecap="round" /><circle cx={bx} cy={by} r="7" fill="#f2f5f7" stroke="#0b0e11" />
        <text x={x} y={y + half + 2} transform={level(x, y)} fontSize="9" fill="#9dabb9" textAnchor="middle" pointerEvents="none">{tx || ty ? `${tx}° ${ty}°` : "Flat. Drag to tilt"}</text>
      </g>
    );
  }
  if (part.type === "ir-receiver") {
    const down = live?.key ?? -1, { x, y, w, gap, top } = REMOTE, h = 7 * gap + top + 3;
    return (
      <g>
        <rect x={x} y={y} width={w} height={h} rx="8" fill="#171c22" stroke="#5a6672" strokeWidth="1.4" /><rect x={x + w / 2 - 6} y={y - 3} width="12" height="5" rx="2" fill={down >= 0 ? "#ff4d43" : "#39424b"} />
        {KEYS.map((k, i) => {
          const cx = x + 12 + (i % 3) * gap, cy = y + top + 3 + Math.floor(i / 3) * gap, on = down === k.code;
          return (
            <g key={k.code} {...spot(part.id, `key:${k.code}`)} style={{ cursor: "pointer" }}>
              <title>{k.name}</title><circle cx={cx} cy={cy} r="8.6" fill={on ? "#f5b83d" : i ? "#e8edf2" : "#d8434a"} stroke="#0b0e11" />
              <text x={cx} y={cy + 3.4} transform={level(cx, cy)} fontSize={k.face.length > 1 ? 7.5 : 9.5} fontWeight="600" fill={!i && !on ? "#fff" : "#171c22"} textAnchor="middle">{k.face}</text>
            </g>
          );
        })}
      </g>
    );
  }
  if (part.type === "pir") {
    const warm = live?.warm ?? 0;
    return (
      <g {...on("wave")} style={{ cursor: warm ? "default" : "pointer" }}>
        <rect x="-32" y="-112" width="84" height="20" rx="10" fill={warm ? "#1f262e" : "#f5b83d"} stroke={warm ? "#5a6672" : "#a87613"} />
        <text x="10" y="-98" transform={level(10, -102)} fontSize="10.5" fontWeight="600" fill={warm ? "#9dabb9" : "#171c22"} textAnchor="middle">{warm ? `Warming up ${Math.ceil(warm)}` : live?.out ? "Seen!" : "Wave at it"}</text>
      </g>
    );
  }
  return (
    <>
      {(SLIDERS[part.type] ?? []).map((s) => {
        const v = Number(act?.[s.key] ?? s.start), at = s.x + (s.w * (v - s.min)) / (s.max - s.min), tail = s.show ? 40 : 18;
        return (
          <g key={s.key} {...on(s.key)} style={{ cursor: "ew-resize" }}>
            <rect x={s.x - 18} y={s.y - 10} width={s.w + 18 + tail} height="20" rx="10" fill="#1f262e" stroke="#38434f" />
            <path d={`M${s.x} ${s.y}h${s.w}`} stroke="#38434f" strokeWidth="3" strokeLinecap="round" /><path d={`M${s.x} ${s.y}H${at}`} stroke="#f5b83d" strokeWidth="3" strokeLinecap="round" />
            <Icon kind={s.icon} x={s.x - 10} y={s.y} />
            {s.show ? <text x={s.x + s.w + 23} y={s.y + 3.6} transform={level(s.x + s.w + 23, s.y)} fontSize="10" fill="#e8edf2" fontFamily="var(--font-mono)" textAnchor="middle">{s.show(v)}</text>
              : <g stroke="#f5b83d" strokeWidth="1.2" strokeLinecap="round"><circle cx={s.x + s.w + 9} cy={s.y} r="2.8" fill="#f5b83d" stroke="none" />{Array.from({ length: 8 }, (_, i) => <path key={i} d={`M${s.x + s.w + 9} ${s.y - 4.4}v-1.6`} transform={`rotate(${i * 45} ${s.x + s.w + 9} ${s.y})`} />)}</g>}
            <circle cx={at} cy={s.y} r="5.5" fill="#f2f5f7" stroke="#0b0e11" />
          </g>
        );
      })}
    </>
  );
}
