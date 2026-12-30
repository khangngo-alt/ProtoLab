import type { ProjectDoc } from "@protolab/shared";
import type { Board, Interaction, PinState } from "../parts/types";
import { boardPart, boardSpec, defOf } from "../parts/registry";
import { dhtKind } from "../parts/sensors";
import { buildNetlist, type Netlist } from "./netlist";
import { specOf } from "./board";
import { netsInUse, tryPins, type Trial } from "./rules";
import { analogSpots, pinBehind, readAt } from "./partChecks";
import { mcpPins } from "./piChecks";
import type { SpiPins } from "../runtime/python/pi";
import { i2cAddress, wiredBus } from "./screenChecks";
import { solveDoc } from "./solveDoc";

/** Current above which an LED visibly lights. */
export const LIT_A = 1e-3;

type InputMode = "input_pullup" | "input";
export interface Felt { name: string; mode: InputMode; /** What digitalRead gives while the button is held. */ pressed: 0 | 1 }
/** Board pins whose voltage changes when this button is pressed. */
export function pinsFeeling(doc: ProjectDoc, net: Netlist, board: string, button: string, down: Interaction = { pressed: true }, up: Interaction = {}): Felt[] {
  const spec = boardSpec(doc.parts.find((p) => p.id === board)?.type), ends = netsInUse(doc, net), io = spec?.io.filter((n) => !spec.analogOnly.includes(n)) ?? [];
  const hold = { [button]: down }, felt: Felt[] = [];
  for (const name of io) {
    if (!ends.has(net.netOf(board, name))) continue;
    for (const mode of spec!.inputOnly?.includes(name) ? ["input"] as const : ["input_pullup", "input"] as const) {
      const pins = { [board]: { [name]: { mode, level: 0 } as PinState } };
      const off = solveDoc(doc, { pins, act: { [button]: up } }, net).voltage(board, name), on = solveDoc(doc, { pins, act: hold }, net).voltage(board, name);
      if (Math.abs(off - on) > 1.5) { felt.push({ name, mode, pressed: on > off ? 1 : 0 }); break; }
    }
  }
  return felt;
}

export interface Lamp { id: string; color: string; pin: number; /** The pin as written on the board, on boards where that isn't just the number. */ at?: string; /** The level that lights it. */ on: 0 | 1 }
export interface Button { id: string; pin: number; mode: InputMode; pressed: 0 | 1 }
/** Parts that give a voltage which can be anything in between. */
export type DialKind = "knob" | "ldr" | "soil";
export const DIALS: Record<string, DialKind> = { potentiometer: "knob", ldr: "ldr", soil: "soil" };
/** Moves a dial's slider: 0 is turned left, dark or dry, and 1 is the other end. */
export const setDial = (kind: DialKind, v: number): Interaction => (kind === "knob" ? { turn: v } : kind === "ldr" ? { light: v } : { wet: Math.round(v * 100) });
/** A knob, light sensor or soil sensor on an analog pin. */
export interface Dial { id: string; kind: DialKind; pin: number; /** The analog chip's leg, on a board that measures through one. `pin` is then the channel. */ at?: string; /** The reading goes up as it is turned right, as light gets brighter, or as soil gets wetter. */ rising: boolean; /** The reading between a dim room and a normal one, or between dry soil and moist soil. */ limit: number; /** The readings at the two ends. */ ends: [number, number] }
export interface Buzzer { id: string; pin: number; active: boolean; /** The level that powers it. */ on: 0 | 1 }
export interface Rgb { id: string; pins: Record<"red" | "green" | "blue", number>; on: 0 | 1 }
export interface Digit { id: string; pins: Record<string, number>; on: 0 | 1 }
export interface Servo { id: string; pin: number }
/** A motor on a driver. `a` HIGH with `b` LOW turns it forwards. `side` is the driver pin that sets the speed, `speed` the board pin wired to it.
 * Behind a transistor there is only `a`, which switches it and sets its speed. */
export interface MotorDrive { id: string; a: number; b?: number; side?: "ENA" | "ENB"; speed?: number; jumper: boolean }
export interface Sonar { id: string; trig: number; echo: number }
export interface Climate { id: string; pin: number; kind: "DHT11" | "DHT22" }
export interface MotionSensor { id: string; pin: number }
/** `address` is for I2C screens. `pins` are the classic LCD's, in the order its library wants them. */
export interface ScreenRig { id: string; kind: "lcd-i2c" | "lcd" | "oled"; address?: number; pins?: number[] }
/** A touch pad on a pin that can feel it. */
export interface PadRig { id: string; pin: number }
/** A stepper motor on a driver: the pins on IN1 to IN4, in the order of its coils. */
export interface StepperRig { id: string; pins: number[] }
/** A remote control's receiver. */
export interface RemoteRig { id: string; pin: number }
export interface TiltRig { id: string; address: number }
export interface Rig { steppers: StepperRig[]; remotes: RemoteRig[]; board: Board; /** The pins an analog chip's data legs are wired to. */ spi?: SpiPins; /** The pins the I2C parts share. */ bus: [sda: string, scl: string]; screens: ScreenRig[]; tilts: TiltRig[]; servos: Servo[]; motors: MotorDrive[]; sonars: Sonar[]; climates: Climate[]; motions: MotionSensor[]; lamps: Lamp[]; buttons: Button[]; /** `pressed` is what the pin reads with the switch slid right. */ switches: Button[]; dials: Dial[]; buzzers: Buzzer[]; rgbs: Rgb[]; digits: Digit[]; pads: PadRig[] }

/** What a sketch could control on this bench. Parts no pin can switch or sense are left out. */
export function readRig(doc: ProjectDoc): Rig {
  const board = boardPart(doc)?.id, spec = specOf(doc), { numberOf } = spec, rig: Rig = { board: spec, bus: spec.i2c[0], screens: [], tilts: [], servos: [], motors: [], sonars: [], climates: [], motions: [], lamps: [], buttons: [], switches: [], dials: [], buzzers: [], rgbs: [], digits: [], pads: [], steppers: [], remotes: [] };
  if (!board) return rig;
  const net = buildNetlist(doc);
  const lit = new Map<string, Set<0 | 1>>();
  const trials = tryPins(doc, {}, net);
  for (const t of trials) t.solution.elements.forEach((e, k) => {
    if (e.el.kind !== "D" || !t.pin || t.solution.amps[k] <= LIT_A) return;
    const key = `${e.part}${e.el.name ? `.${e.el.name}` : ""}|${t.pin.name}`;
    lit.set(key, (lit.get(key) ?? new Set()).add(t.pin.level));
  });
  for (const p of doc.parts) {
    if (p.type === "led") {
      const by = [...lit].find(([k, levels]) => k.startsWith(`${p.id}|`) && levels.size === 1);
      if (by) rig.lamps.push({ id: p.id, color: String(p.props.color ?? "red"), pin: numberOf(by[0].slice(p.id.length + 1)), ...(spec.chip !== "avr" && { at: by[0].slice(p.id.length + 1) }), on: [...by[1]][0] });
    }
    if (p.type === "pushbutton") {
      const [f] = pinsFeeling(doc, net, board, p.id);
      if (f) rig.buttons.push({ id: p.id, pin: numberOf(f.name), mode: f.mode, pressed: f.pressed });
    }
  }
  // Which single pin lights each part of a multi-light component. Null unless all of them have one, switched the same way.
  const legs = (id: string, names: readonly string[]) => {
    const pins: Record<string, number> = {}, levels = new Set<0 | 1>();
    for (const n of names) {
      const by = [...lit].filter(([k, l]) => k.startsWith(`${id}.${n}|`) && l.size === 1);
      if (by.length !== 1) return null;
      pins[n] = numberOf(by[0][0].slice(`${id}.${n}|`.length));
      for (const l of by[0][1]) levels.add(l);
    }
    return levels.size === 1 && new Set(Object.values(pins)).size === names.length ? { pins, on: [...levels][0] } : null;
  };
  const spots = analogSpots(doc), viaChip = !spec.analog.length, chip = viaChip ? spots[0]?.ref.part : undefined;
  if (chip) { const s = solveDoc(doc, {}, net), v = (a: string, b: string) => s.voltage(chip, a) - s.voltage(chip, b), pins = mcpPins(doc, net, chip); if (pins && v("VDD", "DGND") > 2.7 && v("VREF", "AGND") > 2.7) rig.spi = pins; }
  for (const p of doc.parts) switch (p.type) {
    case "slide-switch": {
      const [f] = pinsFeeling(doc, net, board, p.id, { side: 1 }, { side: 0 });
      if (f) rig.switches.push({ id: p.id, pin: numberOf(f.name), mode: f.mode, pressed: f.pressed });
      break;
    }
    case "potentiometer": case "ldr": case "soil": {
      const kind = DIALS[p.type];
      if (viaChip && !rig.spi) break;
      for (const { ref, name, number } of spots) {
        const at = (v: number) => readAt(doc, net, ref, { [p.id]: setDial(kind, v) }) ?? 0, low = at(0), high = at(1);
        if (Math.abs(high - low) < 0.3) continue;
        rig.dials.push({ id: p.id, kind, pin: number, ...(viaChip && { at: name }), rising: high > low, limit: Math.round(((at(0.15) + at(0.5)) / 2) * spec.reading), ends: [Math.round(low * spec.reading), Math.round(high * spec.reading)] });
        break;
      }
      break;
    }
    case "rgb-led": { const r = legs(p.id, ["red", "green", "blue"]); if (r) rig.rgbs.push({ id: p.id, pins: r.pins as Rgb["pins"], on: r.on }); break; }
    case "seven-segment": { const d = legs(p.id, [..."abcdefg"]); if (d) rig.digits.push({ id: p.id, ...d }); break; }
    case "buzzer-active": case "buzzer-passive": {
      const active = p.type === "buzzer-active";
      const volts = (t: Trial) => t.solution.voltage(p.id, "P") - t.solution.voltage(p.id, "N");
      for (const t of trials) {
        if (!t.pin || t.pin.level !== 1) continue;
        const other = trials.find((o) => o.pin?.name === t.pin!.name && o.pin.level === 0)!, swing = volts(t) - volts(other);
        if (Math.abs(swing) < 0.4 * spec.vcc) continue;
        rig.buzzers.push({ id: p.id, pin: numberOf(t.pin.name), active, on: swing > 0 ? 1 : 0 });
        break;
      }
    }
  }
  // These parts talk over a plain wire, so what matters is which pin shares their net and whether they have power.
  const { io } = spec, idle = solveDoc(doc, {}, net);
  const pinOf = (part: string, pin: string): number | undefined => { const at = net.netOf(part, pin), name = io.find((n) => net.netOf(board, n) === at); return name === undefined ? undefined : numberOf(name); };
  const heardOn = (part: string, pin: string) => { const name = pinBehind(doc, net, part, pin); return name === undefined ? undefined : numberOf(name); };
  const powered = (id: string, type: string) => { const p = defOf(type).power!, v = idle.voltage(id, p.plus) - idle.voltage(id, p.minus); return v >= p.min && v <= p.max; };
  rig.bus = wiredBus(doc, net);
  const [sda, scl] = rig.bus.map((n) => net.netOf(board, n)), heard = new Set<number>();
  for (const p of doc.parts) {
    if (["servo", "hc-sr04", "dht", "pir", "lcd-i2c", "lcd-1602", "oled", "mpu6050", "ir-receiver"].includes(p.type) && !powered(p.id, p.type)) continue;
    switch (p.type) {
      case "lcd-i2c": case "oled": case "mpu6050": {
        const address = i2cAddress(net, p);
        if (net.netOf(p.id, "SDA") !== sda || net.netOf(p.id, "SCL") !== scl || heard.has(address)) break;
        heard.add(address);
        if (p.type === "mpu6050") rig.tilts.push({ id: p.id, address }); else rig.screens.push({ id: p.id, kind: p.type, address });
        break;
      }
      case "lcd-1602": {
        const [rs, rw, ...rest] = ["RS", "RW", "E", "D4", "D5", "D6", "D7"].map((n) => pinOf(p.id, n)), grounded = idle.voltage(p.id, "RW") - idle.voltage(p.id, "VSS") < 0.5;
        const pins = [rs, ...(rw === undefined ? [] : [rw]), ...rest];
        if (pins.every((x) => x !== undefined) && new Set(pins).size === pins.length && (rw !== undefined || grounded)) rig.screens.push({ id: p.id, kind: "lcd", pins: pins as number[] });
        break;
      }
      case "touch-pad": { const pin = pinOf(p.id, "PAD"); if (pin !== undefined && spec.touch?.includes(spec.nameOf(pin))) rig.pads.push({ id: p.id, pin }); break; }
      case "servo": { const pin = pinOf(p.id, "SIG"); if (pin !== undefined) rig.servos.push({ id: p.id, pin }); break; }
      case "pir": { const pin = heardOn(p.id, "OUT"); if (pin !== undefined) rig.motions.push({ id: p.id, pin }); break; }
      case "dht": { const pin = pinOf(p.id, "DATA"); if (pin !== undefined) rig.climates.push({ id: p.id, pin, kind: dhtKind(p) }); break; }
      case "hc-sr04": { const trig = pinOf(p.id, "TRIG"), echo = heardOn(p.id, "ECHO"); if (trig !== undefined && echo !== undefined && trig !== echo) rig.sonars.push({ id: p.id, trig, echo }); break; }
      case "ir-receiver": { const pin = heardOn(p.id, "OUT"); if (pin !== undefined) rig.remotes.push({ id: p.id, pin }); break; }
      case "stepper":
        for (const d of doc.parts.filter((x) => x.type === "uln2003" && powered(x.id, x.type))) {
          if (net.netOf(p.id, "5") !== net.netOf(d.id, "COM")) continue;
          const pins = ["1", "2", "3", "4"].map((coil) => { const at = net.netOf(p.id, coil), n = [1, 2, 3, 4].find((k) => net.netOf(d.id, `OUT${k}`) === at); return n && pinOf(d.id, `IN${n}`); });
          if (pins.every((x) => x !== undefined) && new Set(pins).size === 4) { rig.steppers.push({ id: p.id, pins: pins as number[] }); break; }
        }
        break;
      case "dc-motor":
        for (const d of doc.parts.filter((x) => x.type === "l298n" && powered(x.id, x.type))) for (const [one, two, side] of [[1, 2, "ENA"], [3, 4, "ENB"]] as const) {
          const [m1, m2] = ["1", "2"].map((n) => net.netOf(p.id, n)), [o1, o2] = [one, two].map((n) => net.netOf(d.id, `OUT${n}`)), same = m1 === o1 && m2 === o2;
          if (m1 === m2 || (!same && !(m1 === o2 && m2 === o1))) continue;
          const [x, y] = [pinOf(d.id, `IN${one}`), pinOf(d.id, `IN${two}`)], speed = pinOf(d.id, side), jumper = d.props[side.toLowerCase()] !== "off";
          if (x === undefined || y === undefined || (speed === undefined && !jumper)) continue;
          rig.motors.push({ id: p.id, a: same ? x : y, b: same ? y : x, side, jumper, ...(speed !== undefined && { speed }) });
        }
        for (const q of doc.parts.filter((x) => x.type === "npn")) {
          const name = pinBehind(doc, net, q.id, "B"), runs = (level: 0 | 1) => { const s = trials.find((t) => t.pin?.name === name && t.pin?.level === level)?.solution, k = s?.elements.findIndex((e) => e.part === p.id) ?? -1; return !!s && Math.abs(s.amps[k]) > 0.05; };
          if (name && !rig.motors.some((m) => m.id === p.id) && runs(1) && !runs(0)) rig.motors.push({ id: p.id, a: numberOf(name), jumper: false });
        }
    }
  }
  return rig;
}
