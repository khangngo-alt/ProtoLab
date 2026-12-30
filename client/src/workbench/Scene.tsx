import type { Part, Preview, ProjectDoc } from "@protolab/shared";
import { memo } from "react";
import { buildNetlist, placePin, type Netlist } from "../circuit/netlist";
import { ROOM_LIGHT } from "../parts/ldr";
import { SOIL } from "../parts/sensors";
import { turnOf } from "../parts/potentiometer";
import { sideOf } from "../parts/slideSwitch";
import type { Interaction } from "../parts/types";
import { RAILS, ROWS, breadboardFull, breadboardHalf } from "../parts/breadboard";
import { boardPart, boardSpec, defOf } from "../parts/registry";
import { resistorBands } from "../parts/resistor";
import { uno } from "../parts/uno";
import type { LedState, Snapshot } from "../runtime/simulation";
import { Controls, hasControls, HEADROOM } from "./art/controls";
import { BatteryPack, Buck, IrReceiver, StepDriver, Stepper, Transistor } from "./art/kit";
import { Climate, Driver, Eye, Motor, Restarting, Servo, Sonar } from "./art/motion";
import { Knob, AnalogChip, LightSensor, PlantPot, Slide } from "./art/inputs";
import { Nano } from "./art/nano";
import { Esp32, TouchPad } from "./art/esp32";
import { Pico, Scorched } from "./art/pico";
import { Pi4 } from "./art/pi4";
import { Buzzer, Capacitor, RgbLed, SevenSegment } from "./art/outputs";
import { Lcd1602, LcdI2c, Oled, Tilt } from "./art/screens";
import { stacked, wirePath } from "./edit";

/** Drawing units per breadboard hole. */
export const U = 10;

const Uno = memo(function Uno({ on, l }: { on: boolean; l: number }) {
  const label = (name: string) => name.replace(/^D/, "").replace(/^GND\d$/, "GND").replace("RESET", "RST").replace("IOREF", "IO");
  return (
    <g>
      <path d="M6 0H254L262 8V26L270 34V176L262 184V210H6A6 6 0 0 1 0 204V6A6 6 0 0 1 6 0Z" fill="#0d7680" stroke="#0a5b63" strokeWidth="1.5" />
      <rect x="-24" y="34" width="62" height="46" rx="2" fill="#b9c2ca" stroke="#8d98a3" />
      <rect x="-24" y="42" width="54" height="30" fill="#a4aeb8" />
      <rect x="-7" y="150" width="54" height="36" rx="2" fill="#20262c" />
      <rect x="90" y="4" width="98" height="12" rx="1.5" fill="#15191d" /><rect x="176" y="4" width="79" height="12" rx="1.5" fill="#15191d" />
      <rect x="114" y="194" width="72" height="12" rx="1.5" fill="#15191d" /><rect x="194" y="194" width="62" height="12" rx="1.5" fill="#15191d" />
      <rect x="116" y="134" width="138" height="32" rx="2" fill="#1b2025" /><circle cx="124" cy="150" r="3" fill="#0f1316" />
      <text x="185" y="153" fontSize="8" fill="#7d8a96" textAnchor="middle" fontFamily="var(--font-mono)">ATMEGA328P</text>
      <text x="160" y="92" fontSize="23" fontWeight="600" fill="#e8f6f7" textAnchor="middle">UNO</text>
      <text x="160" y="106" fontSize="8" fill="#bfe3e6" textAnchor="middle">R3</text>
      <circle cx="16" cy="16" r="6" fill="#c6ced6" /><circle cx="16" cy="16" r="3" fill="#8a2f2f" />
      <rect x="72" y="58" width="9" height="5" rx="1" fill={l > 0.02 ? "#ffd25c" : "#c9d3d6"} />
      {l > 0.02 && <circle cx="76.5" cy="60.5" r="11" fill="#ffd25c" opacity={0.4 * l} />}
      <text x="68" y="64" fontSize="7" fill="#e8f6f7" textAnchor="end">L</text>
      <rect x="226" y="58" width="9" height="5" rx="1" fill={on ? "#5cf0a4" : "#c9d3d6"} />
      {on && <circle cx="230.5" cy="60.5" r="9" fill="#5cf0a4" opacity=".35" />}
      <text x="222" y="64" fontSize="7" fill="#e8f6f7" textAnchor="end">ON</text>
      {uno.pins.map((p) => {
        const top = p.y < 5, x = p.x * U, y = p.y * U;
        return (
          <g key={p.name}>
            <rect x={x - 2.6} y={y - 2.6} width="5.2" height="5.2" fill="#050607" stroke="#4a545e" strokeWidth=".7" />
            <text x={x} y={top ? 20 : 190} fontSize="6.6" fill="#e8f6f7" fontFamily="var(--font-mono)" transform={`rotate(-90 ${x} ${top ? 20 : 190})`} dy="2.3" textAnchor={top ? "end" : "start"}>{label(p.name)}</text>
          </g>
        );
      })}
    </g>
  );
});

const Breadboard = memo(function Breadboard({ full }: { full?: boolean }) {
  const def = full ? breadboardFull : breadboardHalf, w = def.box.w * U, cols = def.box.w - 3;
  return (
    <g>
      <rect width={w} height="210" rx="5" fill="#e4e2dc" stroke="#b9b6ae" />
      <rect x="0" y="100" width={w} height="10" fill="#cfccc4" />
      {RAILS.map((r) => (
        <g key={r.id}>
          <path d={`M20 ${(r.y + (r.y < 10 ? (r.sign === "-" ? -0.55 : 0.55) : r.sign === "-" ? -0.55 : 0.55)) * U}H${w - 18}`} stroke={r.sign === "+" ? "#d8434a" : "#2f6fc4"} strokeWidth="1" />
          {[11, w - 10].map((x) => <text key={x} x={x} y={r.y * U + 3.5} fontSize="11" fontWeight="600" textAnchor="middle" fill={r.sign === "+" ? "#c2353c" : "#245ba6"}>{r.sign === "+" ? "+" : "−"}</text>)}
        </g>
      ))}
      {Object.entries(ROWS).map(([row, y]) => [10, w - 8].map((x) => <text key={row + x} x={x} y={y * U + 2.4} fontSize="7" textAnchor="middle" fill="#77736a" fontFamily="var(--font-mono)">{row}</text>))}
      {Array.from({ length: cols }, (_, i) => i + 1).filter((c) => c === 1 || c % 5 === 0).map((c) =>
        [42, 172].map((y) => <text key={`${c}-${y}`} x={(1 + c) * U} y={y} fontSize="6.5" textAnchor="middle" fill="#77736a" fontFamily="var(--font-mono)">{c}</text>))}
      {def.pins.map((p) => <rect key={p.name} x={p.x * U - 2.3} y={p.y * U - 2.3} width="4.6" height="4.6" rx=".8" fill="#3a3a38" />)}
    </g>
  );
});

/** Breadboard for small pictures: a repeating pattern in place of 400 separate holes. */
const BreadboardLite = ({ w = 330 }: { w?: number }) => (
  <g>
    <defs><pattern id="holes" width="10" height="10" patternUnits="userSpaceOnUse"><rect x="2.7" y="2.7" width="4.6" height="4.6" fill="#4a4a47" /></pattern></defs>
    <rect width={w} height="210" rx="5" fill="#e4e2dc" />
    <rect y="100" width={w} height="10" fill="#cfccc4" />
    <g fill="url(#holes)">{[[25, 5, w - 40, 20], [15, 45, w - 30, 50], [15, 115, w - 30, 50], [25, 185, w - 40, 20]].map(([x, y, w, h]) => <rect key={y} x={x} y={y} width={w} height={h} />)}</g>
    {[5, 185].map((y) => <g key={y}><path d={`M20 ${y - 1}H${w - 18}`} stroke="#2f6fc4" /><path d={`M20 ${y + 21}H${w - 18}`} stroke="#d8434a" /></g>)}
  </g>
);
const Battery = () => (
  <g>
    <rect x="-12" y="8" width="54" height="88" rx="4" fill="#2a3138" stroke="#11161a" />
    <rect x="-12" y="8" width="54" height="24" rx="4" fill="#d79a35" /><rect x="-12" y="26" width="54" height="8" fill="#d79a35" />
    <text x="15" y="68" fontSize="22" fontWeight="600" fill="#f2f5f7" textAnchor="middle">9V</text>
    {[[0, "+"], [30, "−"]].map(([x, t]) => (
      <g key={t}><circle cx={Number(x)} cy="0" r="8" fill="#b9c2ca" stroke="#7f8a94" /><circle cx={Number(x)} cy="0" r="3.4" fill="#4a545d" />
        <text x={Number(x)} y="24" fontSize="13" fontWeight="600" fill="#1f262d" textAnchor="middle">{t}</text></g>
    ))}
  </g>
);
const Supply = ({ volts, amps, on }: { volts: number; amps: number; on: boolean }) => (
  <g>
    <rect width="150" height="110" rx="6" fill="#3a444e" stroke="#1b2126" strokeWidth="1.5" />
    <rect x="10" y="10" width="130" height="46" rx="3" fill="#10151a" />
    <g fontFamily="var(--font-mono)" textAnchor="end" fill={on ? "#ffc95c" : "#a8823a"}>
      <text x="104" y="32" fontSize="20" fontWeight="500">{volts.toFixed(1)}</text><text x="104" y="50" fontSize="13">{amps.toFixed(2)}</text>
      <text x="132" y="32" fontSize="12">V</text><text x="132" y="50" fontSize="10">A max</text>
    </g>
    {[[40, "#d8434a", "+"], [110, "#15191d", "−"]].map(([x, c, t]) => (
      <g key={t}><circle cx={Number(x)} cy="90" r="10" fill={String(c)} stroke="#0c1013" /><circle cx={Number(x)} cy="90" r="4" fill="#c9d1d8" />
        <text x={Number(x) + 16} y="95" fontSize="14" fontWeight="600" fill="#e8edf2">{t}</text></g>
    ))}
  </g>
);

const BANDS: Record<string, string> = { black: "#1d1d1d", brown: "#7a4320", red: "#d0312d", orange: "#ec7a1c", yellow: "#f2cf1d", green: "#2f9e4f", blue: "#2a62c9", violet: "#8746b8", grey: "#8b8f94", white: "#f5f5f5", gold: "#b98a2f", silver: "#b7bcc1" };
const Resistor = ({ ohms }: { ohms: number }) => (
  <g>
    <path d="M0 0H40" stroke="#aab3bb" strokeWidth="1.8" strokeLinecap="round" />
    <path d="M8 -3.6C8 -5.4 13 -5.2 14 -4H26C27 -5.2 32 -5.4 32 -3.6V3.6C32 5.4 27 5.2 26 4H14C13 5.2 8 5.4 8 3.6Z" fill="#dcc39a" stroke="#ad956b" strokeWidth=".6" />
    {resistorBands(ohms).map((b, i) => <rect key={i} x={[11, 15.6, 19.8, 27][i]} y={i === 0 || i === 3 ? -4.6 : -4} width="2.3" height={i === 0 || i === 3 ? 9.2 : 8} fill={BANDS[b]} />)}
  </g>
);

const LENS: Record<string, [string, string]> = { red: ["#a92f33", "#ff5a4f"], yellow: ["#a98a22", "#ffe14a"], green: ["#2c8048", "#52f58c"], blue: ["#2c55a8", "#5c9dff"] };
function Led({ color, state }: { color: string; state?: LedState }) {
  const [off, lit] = LENS[color] ?? LENS.red;
  const b = state?.brightness ?? 0;
  return (
    <g data-brightness={b.toFixed(2)} data-burned={state?.burned || undefined}>
      <path d="M0 0V-7L2 -10M10 0V-10" stroke="#aab3bb" strokeWidth="1.6" fill="none" strokeLinecap="round" />
      {b > 0 && <circle cx="5" cy="-17" r="30" fill={`url(#glow-${color})`} opacity={b} />}
      <path d="M-5 -17A10 10 0 0 1 13.5 -22.3V-11.7A10 10 0 0 1 -5 -17Z" fill={state?.burned ? "#2b2523" : off} stroke="#0007" strokeWidth=".6" />
      {!state?.burned && <path d="M-5 -17A10 10 0 0 1 13.5 -22.3V-11.7A10 10 0 0 1 -5 -17Z" fill={lit} opacity={b} />}
      <path d="M-1 -20A7 7 0 0 1 4 -24" stroke="#fff" strokeOpacity=".55" strokeWidth="1.5" fill="none" strokeLinecap="round" />
      {state?.burned && [0, 0.7, 1.4].map((d) => <circle key={d} className="smoke" style={{ animationDelay: `${d}s` }} cx={5 + d * 3} cy="-26" r="6" fill="#c8ced4" opacity=".5" />)}
    </g>
  );
}
const Button = ({ pressed }: { pressed: boolean }) => (
  <g>
    <rect x="-3" y="-2" width="26" height="34" rx="2.5" fill="#333b43" stroke="#1a1f24" />
    {[[0, 0], [20, 0], [0, 30], [20, 30]].map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r="2" fill="#c3cbd2" />)}
    <circle cx="10" cy="15" r="8.5" fill={pressed ? "#a8323a" : "#d64550"} stroke="#0005" />
    {!pressed && <path d="M4.5 12A6 6 0 0 1 10 8.5" stroke="#fff" strokeOpacity=".5" strokeWidth="1.5" fill="none" strokeLinecap="round" />}
  </g>
);

export function PartArt({ part, snap, running, pressed, lite, act }: { lite?: boolean; part: Part; snap?: Snapshot | null; running?: boolean; pressed?: boolean; act?: Interaction}) {
  const d13 = snap?.pins[boardSpec(part.type)?.led ?? ""], l = d13?.mode === "output" ? (d13.duty ?? d13.level) : 0;
  const live = snap?.live[part.id], on = !!running && !snap?.starting;
  const screen = snap?.screens?.[part.id], lcd = screen?.kind === "lcd" ? screen : undefined;
  switch (part.type) {
    case "arduino-uno": return <><Uno on={on} l={l} />{running && snap?.starting && <Restarting w={270} />}</>;
    case "arduino-nano": return <><Nano on={on} l={l} />{running && snap?.starting && <g transform="translate(0 -110)"><Restarting w={146} /></g>}</>;
    case "raspberry-pi-pico": return <><Pico l={l} />{running && snap && snap.dead.length > 0 && <Scorched pins={defOf(part.type).pins.filter((p) => snap.dead.includes(p.name))} />}{running && snap?.starting && <g transform="translate(0 -110)"><Restarting w={190} /></g>}</>;
    case "esp32-devkit": return <><Esp32 on={on} l={l} />{running && snap && snap.dead.length > 0 && <Scorched pins={defOf(part.type).pins.filter((p) => snap.dead.includes(p.name))} />}{running && snap?.starting && <g transform="translate(0 -110)"><Restarting w={152} /></g>}</>;
    case "raspberry-pi-4": return <><Pi4 on={on} />{running && snap && snap.dead.length > 0 && <Scorched pins={defOf(part.type).pins.filter((p) => snap.dead.includes(p.name))} />}{running && snap?.starting && <Restarting w={270} />}</>;
    case "touch-pad": return <TouchPad pressed={!!pressed} />;
    case "servo": return <Servo live={live} />;
    case "dc-motor": return <Motor live={live} />;
    case "l298n": return <Driver part={part} live={live} />;
    case "hc-sr04": return <Sonar live={live} now={snap?.timeMs ?? 0} />;
    case "dht": return <Climate part={part} />;
    case "lcd-i2c": return <LcdI2c view={lcd} contrast={Number(part.props.contrast ?? 0.6)} />;
    case "lcd-1602": return <Lcd1602 view={lcd} />;
    case "oled": return <Oled view={screen?.kind === "oled" ? screen : undefined} />;
    case "mpu6050": return <Tilt x={Number(act?.tiltX ?? 0)} y={Number(act?.tiltY ?? 0)} />;
    case "pir": return <Eye live={live} />;
    case "breadboard-half": return lite ? <BreadboardLite /> : <Breadboard />;
    case "breadboard-full": return lite ? <BreadboardLite w={660} /> : <Breadboard full />;
    case "potentiometer": return <Knob turn={turnOf(part, act)} />;
    case "slide-switch": return <Slide side={sideOf(part, act)} />;
    case "soil": return <PlantPot wet={Number(act?.wet ?? SOIL.wet)} />;
    case "ldr": return <LightSensor light={Number(act?.light ?? ROOM_LIGHT)}/>;
    case "mcp3008": return <AnalogChip flipped={part.rotation === 180} />;
    case "capacitor": return <Capacitor ceramic={part.props.kind === "ceramic"} uf={Number(part.props.uf) || 100} />;
    case "rgb-led": return <RgbLed id={part.id} leds={snap?.leds} />;
    case "seven-segment": return <SevenSegment id={part.id} leds={snap?.leds} />;
    case "buzzer-active": case "buzzer-passive": return <Buzzer active={part.type === "buzzer-active"} hz={snap?.sounds[part.id]} />;
    case "battery-9v": return <Battery />;
    case "battery-aa": return <BatteryPack part={part} />;
    case "buck": return <Buck part={part} />;
    case "npn": return <Transistor />;
    case "stepper": return <Stepper live={live} />;
    case "uln2003": return <StepDriver live={live} />;
    case "ir-receiver": return <IrReceiver hears={(live?.key ?? -1) >= 0} />;
    case "bench-supply": return <Supply volts={Number(part.props.volts) || 0} amps={Number(part.props.amps) || 0} on={!!running} />;
    case "resistor": return <Resistor ohms={Number(part.props.ohms) || 220} />;
    case "led": return <Led color={String(part.props.color)} state={snap?.leds[part.id]} />;
    case "pushbutton": return <Button pressed={!!pressed} />;
    default: return null;
  }
}

export interface Marks { parts: Set<string>; wires: Set<string> }
interface Props {
  doc: ProjectDoc; net: Netlist; snap?: Snapshot | null; running?: boolean; pressed?: string | null;
  act?: Record<string, Interaction>; selected?: string | null; lite?: boolean; fault?: Marks; /** Quieter marks for advice that isn't about danger. */ hint?: Marks;
}
/** Everything on the bench. Pure drawing: input handling lives in Workbench. */
export function Scene({ doc, net, snap, running, pressed, act, selected, fault, hint, lite }: Props) {
  const liveNets = new Set<number>();
  const board = boardPart(doc);
  if (running && snap && board) for (const [name, s] of Object.entries(snap.pins)) if (s.mode === "output" && s.level && net.pin(board.id, name)) liveNets.add(net.netOf(board.id, name));
  return (
    <>
      <defs>
        {Object.entries(LENS).map(([c, [, lit]]) => (
          <radialGradient key={c} id={`glow-${c}`}><stop offset="0" stopColor={lit} stopOpacity=".85" /><stop offset=".35" stopColor={lit} stopOpacity=".4" /><stop offset="1" stopColor={lit} stopOpacity="0" /></radialGradient>
        ))}
      </defs>
      {stacked(doc).map((p) => {
        const b = defOf(p.type).box;
        const ring = fault?.parts.has(p.id) ? "#ff6b6b" : selected === p.id || hint?.parts.has(p.id) ? "#f5b83d" : null;
        return (
          <g key={p.id} data-part={p.id} data-type={p.type} transform={`translate(${p.x * U} ${p.y * U}) rotate(${p.rotation})`}>
            <PartArt lite={lite} part={p} snap={snap} running={running} pressed={pressed === p.id} act={act?.[p.id]} />
            {ring && <rect className={fault?.parts.has(p.id) ? "fault" : ""} x={b.x * U - 3} y={b.y * U - 3} width={b.w * U + 6} height={b.h * U + 6} rx="5" fill="none" stroke={ring} strokeWidth="1.8" />}
          </g>
        );
      })}
      {doc.wires.map((w) => {
        const a = net.pin(w.from.part, w.from.pin), z = net.pin(w.to.part, w.to.pin);
        if (!a || !z) return null;
        const d = wirePath([a, ...w.bends, z].map((p) => ({ x: p.x * U, y: p.y * U })));
        const bad = fault?.wires.has(w.id), noted = selected === w.id || hint?.wires.has(w.id), live = liveNets.has(a.net);
        return (
          <g key={w.id} data-wire={w.id} data-live={live || undefined} fill="none" strokeLinecap="round">
            <path d={d} stroke="transparent" strokeWidth="10" />
            <path d={d} stroke={bad ? "#ff3b3b" : noted ? "#f5b83d" : w.color === "#24282d" ? "#75828f" : "#0b0e11"} strokeWidth={bad || noted ? 6.4 : 4.6} className={bad ? "fault" : ""} />
            <path d={d} stroke={bad ? "#ff6b6b" : w.color} strokeWidth="3.2" />
            {live && <path d={d} stroke="#fff" strokeOpacity=".8" strokeWidth="1.3" className="wire-live" />}
            {[a, z].map((p, i) => <circle key={i} cx={p.x * U} cy={p.y * U} r="2.5" fill={w.color} stroke="#0b0e11" strokeWidth=".8" />)}
          </g>
        );
      })}
      {running && snap && board && Object.entries(snap.pins).map(([name, s]) => {
        const pin = net.pin(board.id, name);
        return pin && s.mode === "output" && s.level ? <circle key={name} data-live-pin={name} cx={pin.x * U} cy={pin.y * U} r="5" fill="none" stroke="#3dd68c" strokeWidth="2" /> : null;
      })}
      {!lite && act && doc.parts.filter((p) => hasControls(p.type) && (running || selected === p.id)).sort((a, b) => Number(a.id === selected) - Number(b.id === selected)).map((p) => (
        <g key={p.id} transform={`translate(${p.x * U} ${p.y * U}) rotate(${p.rotation})`}><Controls part={p} act={act[p.id]} live={snap?.live[p.id]} /></g>
      ))}
    </>
  );
}

/** What a suggestion would change, and the pins where its parts and wires would go. */
export function differences(doc: ProjectDoc, next: ProjectDoc) {
  const net = buildNetlist(next);
  const parts = next.parts.filter((p) => !same(p, doc.parts.find((o) => o.id === p.id)));
  const wires = next.wires.filter((w) => !same(w, doc.wires.find((o) => o.id === w.id)));
  const gone = doc.wires.filter((w) => !next.wires.some((n) => n.id === w.id));
  const spots = [
    ...parts.flatMap((p) => defOf(p.type).pins.map((d) => net.pin(p.id, d.name)!)),
    ...wires.flatMap((w) => { const old = doc.wires.find((o) => o.id === w.id); return (["from", "to"] as const).filter((e) => !old || !same(w[e], old[e])).map((e) => net.pin(w[e].part, w[e].pin)!); }),
  ];
  return { net, parts, wires, gone, spots };
}
/** Previews a suggestion: whatever differs between the two versions, drawn as a dashed ghost with its landing spots marked. */
export function Ghost({ doc, next }: { doc: ProjectDoc; next: ProjectDoc }) {
  const { net, parts, wires, gone, spots } = differences(doc, next), was = buildNetlist(doc);
  const line = (n: Netlist, w: ProjectDoc["wires"][number]) => wirePath([n.pin(w.from.part, w.from.pin)!, ...w.bends, n.pin(w.to.part, w.to.pin)!].map((p) => ({ x: p.x * U, y: p.y * U })));
  return (
    <g pointerEvents="none" data-testid="ghost">
      {parts.map((p) => <g key={p.id} opacity=".6" transform={`translate(${p.x * U} ${p.y * U}) rotate(${p.rotation})`}><PartArt part={p} /></g>)}
      {wires.map((w) => <path key={w.id} d={line(net, w)} fill="none" stroke="#0b0e11" strokeWidth="5.5" strokeLinecap="round" opacity=".55" />)}
      {wires.map((w) => <path key={`${w.id}+`} d={line(net, w)} fill="none" stroke="#3dd68c" strokeWidth="3" strokeDasharray="7 5" strokeLinecap="round" />)}
      {gone.map((w) => <path key={w.id} d={line(was, w)} fill="none" stroke="#ff6b6b" strokeWidth="7" strokeDasharray="4 5" className="fault" />)}
      {spots.map((p) => (
        <g key={p.index} data-spot={p.ref.pin}>
          <circle cx={p.x * U} cy={p.y * U} r="5" fill="none" stroke="#0b0e11" strokeWidth="4" opacity=".5" />
          <circle cx={p.x * U} cy={p.y * U} r="5" fill="none" stroke="#3dd68c" strokeWidth="2.4" />
          <circle cx={p.x * U} cy={p.y * U} r="5" fill="none" stroke="#3dd68c" strokeWidth="2" className="ping" />
        </g>
      ))}
    </g>
  );
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** `controls` leaves room for the sliders and objects around sensors. */
export function bounds(doc: Preview, controls = false) {
  if (!doc.parts.length) return { x: 0, y: 0, w: 60, h: 30 };
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  const grow = (x: number, y: number) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); };
  for (const p of doc.parts) {
    const b = defOf(p.type).box;
    for (const [x, y] of [[b.x, controls ? Math.min(b.y, -(HEADROOM[p.type] ?? 0)) : b.y], [b.x + b.w, b.y + b.h]]) { const q = placePin(p, { x, y, name: "", about: "" }); grow(q.x, q.y); }
  }
  for (const w of doc.wires) for (const b of w.bends) grow(b.x, b.y);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
