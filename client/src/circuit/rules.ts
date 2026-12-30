import type { ProjectDoc } from "@protolab/shared";
import { LED_MAX_A } from "../parts/led";
import { baseOhms, NPN_MAX_A } from "../parts/transistor";
import { formatOhms } from "../parts/resistor";
import type { PinStates } from "../parts/types";
import { boardPart, boardSpec, defOf, isSmall } from "../parts/registry";
import { isRail, pinLabel, specOf } from "./board";
import { pinsOf } from "./codePins";
import { checkPins } from "./espChecks";
import { checkDialect, checkPi } from "./piChecks";
import { checkParts, isJoined, travel } from "./partChecks";
import { checkTransistors } from "./transistorChecks";
import { checkVolts } from "./voltChecks";
import { buildNetlist, type Netlist } from "./netlist";
import { solveDoc, type CircuitState, type Solution } from "./solveDoc";

export interface Finding {
  rule: "short-circuit" | "led-no-resistor" | "led-overcurrent" | "led-reversed" | "pin-overcurrent" | "floating-input" | "overvoltage" | "no-common-ground" | "serial-not-started"
    | "analog-only" | "input-only" | "no-pull" | "adc-range" | "adc-wifi" | "ledc-limit" | "ledc-not-attached" | "touch-loaded" | "touch-pin" | "boot-pin" | "knob-short" | "knob-middle" | "knob-end" | "switch-short" | "switch-middle" | "cap-reversed" | "cap-overvoltage" | "light-stuck" | "common-open" | "common-wrong" | "buzzer-reversed" | "buzzer-steady"
    | "supply-overload" | "motor-on-pin" | "motor-on-board" | "part-unpowered" | "part-undervolt" | "part-overvolt" | "part-backwards" | "ground-apart" | "echo-swapped" | "jumper-on" | "servo-pwm" | "dht-type" | "dht-fast" | "dht-pullup" | "pir-warming"
    | "oled-not-sent" | "not-begun" | "wire-not-started" | "i2c-swapped" | "i2c-pins" | "i2c-open" | "i2c-address" | "i2c-shared" | "i2c-busy" | "lcd-rw" | "lcd-contrast" | "lcd-pins" | "lcd-println"
    | "not-output" | "pwm-shared" | "library-file" | "lcd-size" | "pin-overvolt" | "pin-damaged" | "signal-weak"
    | "callback-none" | "no-echo" | "program-ended" | "mcp-silent" | "mcp-power" | "mcp-wires" | "no-analog" | "pin-numbering" | "wrong-python" | "pins-together" | "vin-low" | "supplies-joined"
    | "base-no-resistor" | "base-weak" | "npn-legs" | "npn-no-load" | "npn-overload" | "buck-low" | "buck-ends" | "stepper-order" | "stepper-fast" | "stepper-red";
  severity: "danger" | "warning" | "info";
  title: string;
  message: string;
  parts: string[];
  wires: string[];
  measured?: string;
  /** Supply voltage behind this finding, for worked examples. */
  volts?: number;
  /** The board pins in danger. */
  pins?: string[];
  /** The leg at fault, on a part with several lights. */
  leg?: string;
}

const USB_MAX_A = 0.5;
/** A knob's sliding contact is rated for a few milliamps. Past this it scorches. */
const WIPER_MAX_A = 0.05;
/** Into a transistor's base. It works with far less. */
const BASE_MAX_A = 0.02;
/** A stepper motor needs its own kind of driver. */
export const STEPPER_ON_PIN = "Each of its coils takes about 100 mA, far more than a pin can give. Put a ULN2003 driver in between: the pins go to IN1 to IN4, and the motor's wires to OUT1 to OUT4 and COM.";
const mA = (a: number) => (a >= 1 ? `${a.toFixed(0)} A` : `${(a * 1000).toFixed(0)} mA`);
export { pinLabel };
const upper = (t: string) => t[0].toUpperCase() + t.slice(1);
/** "5V" on a board, "the battery" or "the bench supply" elsewhere. */
export const sourceName = (type: string | undefined, pin: string) => (type === "battery-9v" ? "the battery" : type === "battery-aa" ? "the battery pack" : type === "bench-supply" ? "the bench supply" : type === "buck" ? "the voltage converter" : pinLabel(pin));

/** "This LED", or "The red part of your RGB LED". */
const lightName = (type: string | undefined, name?: string) => (type === "rgb-led" ? `The ${name} part of your RGB LED` : type === "seven-segment" ? `Segment ${name} of your display` : type === "lcd-1602" ? "The screen's backlight" : "This LED");

/** Overload checks on one solved state. */
export function inspect(doc: ProjectDoc, s: Solution): Finding[] {
  const found: Finding[] = [], spec = specOf(doc), high = pinLabel(spec.rails.signal);
  const hot = s.elements.findIndex((e, k) => Math.abs(s.amps[k]) > WIPER_MAX_A && doc.parts.find((p) => p.id === e.part)?.type === "potentiometer");
  if (hot >= 0) return [{
    rule: "knob-short", severity: "danger", parts: [s.elements[hot].part], wires: [], title: "This knob can short out the power",
    message: `At one end of its turn, the middle leg touches an outer leg with almost no resistance between them. Yours has power on one and GND on the other, so the knob would burn. ${high} and GND belong on the two outer legs, and the middle leg goes to an analog pin.`,
    measured: `About ${mA(Math.abs(s.amps[hot]))} through the knob; its contact is made for a few mA.`,
  }];
  const net = s.net;
  const typeOf = (id: string) => doc.parts.find((p) => p.id === id)?.type;
  const isBoard = (id: string) => !!boardSpec(typeOf(id));
  const supplies = s.elements.flatMap((e, k) => (e.el.kind === "V" && e.el.role === "supply" ? [{ ...e, el: e.el, amps: s.amps[k] }] : []));
  const outside = supplies.filter((e) => !isBoard(e.part));

  // Motors are meant to draw a lot, so what they take isn't a short.
  const isLoad = (e: (typeof s.elements)[number]) => e.el.kind === "M" || (e.el.kind === "R" && !!e.el.load);
  const loads = s.elements.flatMap((e, k) => (isLoad(e) && Math.abs(s.amps[k]) > 0.02 ? [{ part: e.part, amps: Math.abs(s.amps[k]) }] : []));
  const pulled = loads.reduce((a, l) => a + l.amps, 0);

  // A weaker supply on a rail the board already feeds. Current runs backwards into it.
  for (const e of supplies) for (const o of outside) if (isBoard(e.part) && o.i === e.i && o.el.volts < e.el.volts - 0.1) {
    const rail = pinLabel(e.el.pin), source = sourceName(typeOf(o.part), o.el.pin);
    return [{
      rule: "supplies-joined", severity: "danger", parts: [o.part], wires: [], leg: o.el.p, volts: e.el.volts, title: `Two supplies are pushing against each other on ${rail}`,
      message: `The board already has ${e.el.volts} V on ${rail}, and ${source} only gives ${o.el.volts} V. The stronger one pushes current backwards into the weaker one. Batteries get hot from that and can leak. Let ${source} power the motors or lights by itself, and join only the GNDs.`,
      measured: `${e.el.volts} V against ${o.el.volts} V on the same wire.`,
    }];
  }
  for (const e of supplies) {
    const across = s.voltage(e.part, e.el.p) - s.voltage(e.part, e.el.n);
    const shorted = e.el.volts > 0.5 && (e.el.limit !== undefined ? across < 0.3 && e.amps > e.el.limit * 0.99 : isBoard(e.part) ? e.amps - pulled > USB_MAX_A : across < e.el.volts * 0.3);
    if (!shorted) continue;
    const bridges = s.elements.flatMap((x) => {
      if (x.el.kind !== "R" || x.el.ohms >= 1) return [];
      const a = net.pin(x.part, x.el.a), z = net.pin(x.part, x.el.b);
      return a && z ? [{ a, b: z }] : [];
    });
    const from = net.pin(e.part, e.el.p)!, wires = net.wiresBetween(from, net.pin(e.part, e.el.n)!, bridges);
    const source = sourceName(typeOf(e.part), e.el.pin);
    found.push({
      rule: "short-circuit", severity: "danger", parts: [], wires, volts: e.el.volts,
      title: isBoard(e.part) ? `Short circuit: ${source} goes straight to GND` : `Short circuit across ${source}`,
      message: "Electricity takes the easiest path, and this one has almost nothing to slow it down. Remove one of the red wires, or put a component in that path.",
      measured: isBoard(e.part) ? "USB can give about 500 mA. This path asks for far more." : e.el.limit !== undefined ? `The supply is stuck at its ${mA(e.el.limit)} limit.` : `A battery would push about ${mA(e.amps)} through this and get very hot.`,
    });
  }
  if (found.length) return found; // every other reading is meaningless during a short

  const strained = supplies.find((e) => isBoard(e.part) && e.amps > USB_MAX_A);
  if (strained && pulled) {
    const ids = [...new Set(loads.map((l) => l.part))], what = defOf(typeOf(ids[0])!).spoken!, many = ids.length > 1;
    found.push({
      rule: "supply-overload", severity: "danger", parts: ids, wires: [], volts: strained.el.volts,
      title: many ? "These motors need more than the board can give" : `This ${what} needs more than the board can give`,
      message: `The ${pinLabel(spec.rails.five)} pin shares what comes in over USB, about 500 mA for everything. A motor pulls the most just as it starts. That drags the 5V down, the board loses power for a moment and starts your sketch over. Give ${many ? "them" : "it"} a separate supply and join its GND to the board's GND.`,
      measured: `About ${mA(strained.amps)} asked for; about 500 mA available.`,
    });
  }

  for (const board of doc.parts.filter((p) => isBoard(p.id))) {
    const ground = s.island(net.netOf(board.id, "GND1"));
    for (const src of outside) {
      const reach = s.island(src.i), pins = net.pins.filter((p) => p.ref.part === board.id && reach.has(p.net));
      if (!pins.length) continue;
      const source = sourceName(typeOf(src.part), src.el.pin);
      if (!ground.has(src.i)) {
        found.push({
          rule: "no-common-ground", severity: "warning", parts: [src.part], wires: [], volts: src.el.volts,
          title: "These two supplies don't share a GND",
          message: `Voltage is always measured between two points. Until ${source} and the board have their GNDs joined, the board can't tell what ${src.el.volts} V from it even means.`,
        });
        continue;
      }
      for (const p of pins) {
        const v = s.voltage(board.id, p.ref.pin), name = p.ref.pin, label = isRail(spec, name) ? `the ${pinLabel(name)} pin` : pinLabel(name);
        const max = spec.most[name] ?? spec.vcc + 0.5;
        const forced = ((name === spec.rails.five && name !== spec.rails.outside) || name === "3V3") && supplies.some((x) => x.part === board.id && x.el.pin === name && x.amps < -0.02);
        if (/^GND|^IOREF$/.test(name) || (v <= max && v >= -0.5 && !forced)) continue;
        // With several supplies, the one wired to this very pin is to blame.
        const by = outside.find((o) => o.i === p.net) ?? src, feeder = sourceName(typeOf(by.part), by.el.pin);
        found.push(v < -0.5
          ? { rule: "overvoltage", severity: "danger", parts: [board.id], wires: [], volts: by.el.volts, title: `The power going into ${label} is backwards`, message: `The + and - of ${feeder} are swapped, so ${label} gets a negative voltage. That can destroy the board. Swap the two wires.`, measured: `${v.toFixed(1)} V on ${label}.` }
          : { rule: "overvoltage", severity: "danger", parts: [board.id], wires: [], volts: by.el.volts, title: `${by.el.volts} V is too much for ${label}`, message: `${upper(label)} connects straight to the chip, which only survives about ${name === "3V3" ? "3.3" : isRail(spec, name) ? "5" : spec.vcc} V. ${upper(feeder)} supplies ${by.el.volts} V. ${name !== "5V" || spec.rails.outside !== "VIN" ? "Use a voltage divider, or a lower supply." : "Bigger supplies go into VIN, where the board steps the voltage down safely."}` });
        break;
      }
    }
  }
  if (found.some((f) => f.rule === "overvoltage")) return found;

  for (const p of doc.parts) {
    if (p.type !== "capacitor" || s.isFloating(p.id, "P") || s.isFloating(p.id, "N")) continue;
    const v = s.voltage(p.id, "P") - s.voltage(p.id, "N"), max = Number(p.props.volts) || 16;
    if (v < -1 && p.props.kind !== "ceramic") found.push({
      rule: "cap-reversed", severity: "danger", parts: [p.id], wires: [], title: "This capacitor is in backwards",
      message: "An electrolytic capacitor has a + side. Backwards, the layer inside breaks down, and it can heat up and burst. Turn it around so the long leg faces the positive side and the stripe faces GND.",
      measured: `${v.toFixed(1)} V across it. It should never go below 0.`,
    });
    else if (Math.abs(v) > max) found.push({
      rule: "cap-overvoltage", severity: "danger", parts: [p.id], wires: [], title: "Too much voltage for this capacitor",
      message: "Past its rating the insulation inside gives way, and it can burst. Use one rated well above your supply. A common rule is at least one and a half times the voltage it will see.",
      measured: `${Math.abs(v).toFixed(1)} V across it, and it is rated for ${max} V.`,
    });
  }
  s.elements.forEach((e, k) => {
    if (e.el.kind !== "D" || e.el.silent || e.el.junction || s.amps[k] <= LED_MAX_A) return;
    const type = typeOf(e.part), { name } = e.el, who = lightName(type, name), leg = name && { leg: e.el.a.startsWith("COM") ? e.el.k : e.el.a };
    // Only a resistor the current really passes through protects the LED.
    const hasResistor = s.elements.some((r, i) => doc.parts.find((p) => p.id === r.part)?.type === "resistor" && Math.abs(s.amps[i]) > s.amps[k] / 2);
    const volts = Math.max(...s.elements.map((x) => (x.el.kind === "V" ? x.el.volts : 0)));
    found.push(hasResistor
      ? {
          rule: "led-overcurrent", severity: "warning", volts, ...leg, parts: [e.part], wires: [], title: `${who} is getting too much current`,
          message: "The resistor is too small. Ohm's Law gives the value: subtract the LED's voltage from the supply, then divide by the current you want. " + (spec.vcc < 5 && volts <= 5 ? "For a red LED on 3.3V, (3.3 - 1.8) / 0.007 is about 220 Ω, which is a safe pick." : "For a red LED on 5V, (5 - 2) / 0.015 is 200 Ω, so 220 Ω is a safe pick."),
          measured: `${mA(s.amps[k])} through the LED; about 20 mA is its limit.`,
        }
      : {
          rule: "led-no-resistor", severity: "danger", volts, ...leg, parts: [e.part], wires: [], title: `Whoa! ${who} has no resistor`,
          message: "Without a 220 Ω-330 Ω resistor, too much current will flow through this LED and can burn it out in real life. An LED barely limits current by itself, so something in series has to.",
          measured: `About ${mA(s.amps[k])} when switched on; about 20 mA is its limit.`,
        });
  });
  if (found.some((f) => f.rule.startsWith("led-"))) return found; // the LED is the cause; the pin overload is only its symptom

  s.elements.forEach((e, k) => {
    if (typeOf(e.part) !== "npn") return;
    if (e.el.kind === "D" && s.amps[k] > BASE_MAX_A) {
      const small = s.elements.some((r, i) => typeOf(r.part) === "resistor" && Math.abs(s.amps[i]) > s.amps[k] / 2);
      found.push({
        rule: "base-no-resistor", severity: "danger", parts: [e.part], wires: [], title: small ? "The transistor's base resistor is too small" : "The transistor's base has no resistor",
        message: `Inside, the base is like an LED: once it has about 0.7 V, almost nothing limits the current. That can ruin both the transistor and the pin. Put ${formatOhms(baseOhms(spec.vcc))} between the pin and the base.`,
        measured: `About ${mA(s.amps[k])} into the base; 5 mA is plenty.`,
      });
    }
    if (e.el.kind === "V" && s.amps[k] > NPN_MAX_A) found.push({
      rule: "npn-overload", severity: "danger", parts: [e.part], wires: [], title: "This is too much current for the transistor",
      message: "A small transistor like this one is made for about 600 mA, and past 1 A it burns out. Use a smaller load, or a motor driver.",
      measured: `About ${s.amps[k].toFixed(1)} A through it.`,
    });
  });
  if (found.some((f) => f.rule === "base-no-resistor")) return found; // the pin's overload is only its symptom

  s.elements.forEach((e, k) => {
    const amps = Math.abs(s.amps[k]);
    if (e.el.kind !== "V" || e.el.role !== "io" || amps <= spec.amps.good) return;
    const danger = amps > spec.amps.most;
    const pin = pinLabel(e.el.pin), load = loads.find((l) => l.amps > amps / 2);
    if (load) {
      const what = defOf(typeOf(load.part)!).spoken!, isServo = what === "servo";
      found.push({
        rule: "motor-on-pin", severity: "danger", parts: [load.part], wires: [], title: what === "stepper motor" ? "Pins can't power a stepper motor" : `${upper(pin)} can't power a ${what}`,
        message: isServo ? "A pin can only send the servo its signal. The red wire needs real power, so move it to " + pinLabel(spec.rails.five) + ". The orange wire is the one that goes to a pin."
          : what === "stepper motor" ? STEPPER_ON_PIN : "A motor wants hundreds of milliamps and a pin is damaged above " + mA(spec.amps.most).replace(" mA", "") + ". A driver such as the L298N takes the pin's small signal and switches a battery for the motor.",
        measured: `The ${what} tries to pull ${mA(amps)} through ${pin}; ${mA(spec.amps.most)} is the absolute maximum.`,
      });
      return;
    }
    found.push({
      rule: "pin-overcurrent", severity: danger ? "danger" : "warning", parts: [e.part], wires: [],
      title: `Too much current through ${pin}`,
      message: `A pin is a signal, not a power supply. ${danger ? "This is past the chip's absolute limit and can permanently damage the pin." : "It works, but it is more than the chip is meant to give all day."} Add resistance to the path, or switch the load with a transistor.`,
      measured: `${mA(amps)} through ${pin}; ${mA(spec.amps.good)} recommended, ${mA(spec.amps.most)} absolute maximum${spec.chip === "rp2040" || spec.chip === "bcm2711" ? " for all pins together" : ""}.`,
    });
  });
  // These two chips also have a limit for everything their pins give at the same moment.
  const giving = s.elements.flatMap((e, k) => (e.el.kind === "V" && e.el.role === "io" && s.amps[k] > 0.0005 ? [s.amps[k]] : [])), total = giving.reduce((a, x) => a + x, 0);
  if ((spec.chip === "rp2040" || spec.chip === "bcm2711") && giving.length > 1 && total > spec.amps.most && !found.length) found.push({
    rule: "pins-together", severity: "warning", parts: [boardPart(doc)!.id], wires: [], title: "Your pins are giving too much between them",
    message: `Each pin is fine by itself, but all the pins of a ${spec.short} share about ${mA(spec.amps.most)}. Use bigger resistors, such as 470 Ω for each LED, or have fewer things on at once.`,
    measured: `${mA(total)} from ${giving.length} pins at the same moment; about ${mA(spec.amps.most)} is the limit.`,
  });
  return found;
}

function wiredNets(doc: ProjectDoc, net: Netlist): Set<number> {
  const nets = new Set<number>();
  for (const w of doc.wires) for (const r of [w.from, w.to]) { const p = net.pin(r.part, r.pin); if (p) nets.add(p.net); }
  return nets;
}
/** Connections with a wire or a circuit part on them. */
export function netsInUse(doc: ProjectDoc, net: Netlist): Set<number> {
  const used = wiredNets(doc, net), small = new Set(doc.parts.filter((p) => isSmall(p.type)).map((p) => p.id));
  for (const p of net.pins) if (small.has(p.ref.part)) used.add(p.net);
  return used;
}

export interface Trial { pin?: { board: string; name: string; level: 0 | 1 }; solution: Solution }
/** Solves the circuit at rest, then with each connected pin HIGH and LOW on its own, since a sketch could do either. */
export function tryPins(doc: ProjectDoc, act: CircuitState["act"], net: Netlist): Trial[] {
  const trials: Trial[] = [{ solution: solveDoc(doc, { act }, net) }];
  const wired = netsInUse(doc, net);
  for (const board of doc.parts.filter((p) => boardSpec(p.type))) {
    // Pins tied to a rail are only a problem if the sketch drives them, which the live check catches.
    // The same goes for pins fed by a knob or switch that touches a rail anywhere in its travel: those are there to be read.
    const rails = new Set(["3V3", "GND1", ...Object.values(boardSpec(board.type)!.rails)].map((r) => net.netOf(board.id, r)));
    for (const n of rails) for (const p of net.pinsOnNet(n)) {
      const legs = { potentiometer: ["W"], "slide-switch": ["1", "C", "2"] }[doc.parts.find((x) => x.id === p.ref.part)!.type];
      for (const leg of legs ?? []) rails.add(net.netOf(p.ref.part, leg));
    }
    const { io, analogOnly, numberOf } = boardSpec(board.type)!;
    // A plugged-in board shares a row with whatever sits beside it. That only matters for pins the sketch drives.
    const uses = defOf(board.type).pluggable ? pinsOf(doc) : null, touched = wiredNets(doc, net);
    const spare = (name: string, n: number) => !!uses?.known && uses.outputs.length > 0 && !touched.has(n) && !uses.outputs.includes(numberOf(name));
    for (const name of io) {
      if (analogOnly.includes(name)) continue;
      const n = net.netOf(board.id, name);
      if (!wired.has(n) || rails.has(n) || spare(name, n)) continue;
      for (const level of [1, 0] as const) trials.push({ pin: { board: board.id, name, level }, solution: solveDoc(doc, { act, pins: { [board.id]: { [name]: { mode: "output", level } } as PinStates } }, net) });
    }
  }
  return trials;
}

/** Safety checks on wiring, before any code runs. */
export function checkCircuit(doc: ProjectDoc, act: CircuitState["act"] = {}, net: Netlist = buildNetlist(doc), trials = tryPins(doc, act, net)): Finding[] {
  const all = new Map<string, Finding>(), high = pinLabel(specOf(doc).rails.signal);
  const lit = new Set<string>(), reversed = new Set<string>();
  const shorted = () => [...all.values()].some((f) => f.rule === "short-circuit" || f.rule === "knob-short");
  for (const { solution: s } of trials) {
    for (const f of inspect(doc, s)) { const key = `${f.rule}:${f.parts}:${f.title}`; if (!all.has(key)) all.set(key, f); }
    if (shorted()) return [...all.values()];
    s.elements.forEach((e, k) => {
      if (e.el.kind !== "D" || e.el.junction) return;
      if (s.amps[k] > 1e-4) lit.add(e.part);
      else if (s.voltage(e.part, e.el.k) - s.voltage(e.part, e.el.a) > 2 && !s.isFloating(e.part, e.el.a) && !s.isFloating(e.part, e.el.k)) reversed.add(e.part);
    });
  }
  for (const id of reversed) if (!lit.has(id)) {
    const p = doc.parts.find((x) => x.id === id)!, base = { severity: "warning" as const, parts: [id], wires: [] };
    if (p.type === "led") all.set(`rev:${id}`, {
      ...base, rule: "led-reversed", title: "This LED is in backwards",
      message: "Current only flows through an LED from the long leg (anode, +) to the short leg (cathode, -). Nothing will break, but it won't light.",
    });
    else if (p.type === "buzzer-active") all.set(`rev:${id}`, {
      ...base, rule: "buzzer-reversed", title: "This buzzer is in backwards",
      message: "An active buzzer has a small circuit inside that only runs one way round. The long leg goes towards the pin and the short leg towards GND. Nothing broke, but it can't beep like this.",
    });
    else if (p.type === "lcd-1602") all.set(`rev:${id}`, { ...base, rule: "led-reversed", title: "The screen's backlight is in backwards", message: `The light behind the screen is an LED. A is its + side and goes to ${pinLabel(specOf(doc).rails.five)} through a 220 Ω resistor, and K goes to GND. Yours are swapped, so it stays dark. Nothing is damaged.` });
    else if (isJoined(doc, net, id, p.type === "rgb-led" ? "COM" : "COM1")) {
      const anode = p.props.common === "anode", what = p.type === "rgb-led" ? "RGB LED" : "display";
      all.set(`rev:${id}`, {
        ...base, rule: "common-wrong", title: `This ${what} is wired for the other kind`,
        message: `Yours is common ${anode ? "anode" : "cathode"}, so its shared leg goes to ${anode ? high : "GND"} and each ${p.type === "rgb-led" ? "colour" : "segment"} lights when its pin is ${anode ? "LOW" : "HIGH"}. Move the common wire to ${anode ? high : "GND"}. If the part in your kit is common ${anode ? "cathode" : "anode"}, change its setting instead.`,
      });
    }
  }
  for (const { part, act: moved } of travel(doc)) {
    const knob = part.type === "potentiometer";
    if ([...all.values()].some((f) => f.parts.includes(part.id) && f.rule.endsWith("-short"))) continue;
    const f = inspect(doc, solveDoc(doc, { act: { ...act, ...moved } }, net)).find((x) => x.rule === "knob-short" || x.rule === "short-circuit");
    if (f && knob) all.set(`turn:${part.id}`, f);
    else if (f) all.set(`slide:${part.id}`, {
      rule: "switch-short", severity: "danger", parts: [part.id], wires: [], title: "Sliding this switch would short the power",
      message: `One position is fine, but the other joins ${high} straight to GND through the middle leg. Put ${high} and GND on the two outer legs and take the middle leg to a pin. Then it can only ever touch one of them.`,
      measured: f.measured,
    });
  }
  for (const f of checkParts(doc, net)) all.set(`${f.rule}:${f.parts}`, f);
  for (const f of checkTransistors(doc, net)) all.set(`${f.rule}:${f.parts}`, f);
  for (const f of [...checkDialect(doc), ...checkPi(doc, net)]) all.set(`${f.rule}:${f.parts}`, f);
  for (const f of checkPins(doc, net)) all.set(`${f.rule}:${f.parts}`, f);
  if (![...all.values()].some((f) => f.rule === "overvoltage" || f.rule.endsWith("-short") || f.rule === "short-circuit")) for (const f of checkVolts(doc, net)) all.set(`${f.rule}:${f.parts}`, f);
  return [...all.values()];
}
