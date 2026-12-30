import type { Part, PinRef, ProjectDoc } from "@protolab/shared";
import { isAnode } from "../parts/lights";
import { BUCK_DROP_V, buckVolts } from "../parts/power";
import { sideOf } from "../parts/slideSwitch";
import { boardPart, boardSpec, defOf, findDef } from "../parts/registry";
import type { Netlist } from "./netlist";
import { pinsOf } from "./codePins";
import { checkScreens } from "./screenChecks";
import { feedOf, pinLabel, specOf } from "./board";
import { STEPPER_ON_PIN, type Finding } from "./rules";
import { solveDoc, type CircuitState } from "./solveDoc";

/** Whether anything besides breadboard holes shares this leg's row. */
export function isJoined(doc: ProjectDoc, net: Netlist, part: string, pin: string): boolean {
  const type = (id: string) => doc.parts.find((p) => p.id === id)?.type ?? "";
  return net.pinsOnNet(net.netOf(part, pin)).some((p) => p.ref.part !== part && !findDef(type(p.ref.part))?.isBreadboard);
}
/** Somewhere code can measure a voltage. `name` is what to call it, and `number` is what code calls it. */
export interface AnalogSpot { ref: PinRef; name: string; number: number }
/** The board's analog pins, or the channels of an analog chip for a board that has none. */
export function analogSpots(doc: ProjectDoc): AnalogSpot[] {
  const board = boardPart(doc), spec = specOf(doc);
  if (!board) return [];
  if (spec.analog.length) return spec.analog.map((pin) => ({ ref: { part: board.id, pin }, name: pin, number: spec.numberOf(pin) }));
  return doc.parts.filter((p) => p.type === "mcp3008").slice(0, 1).flatMap((p) => Array.from({ length: 8 }, (_, i) => ({ ref: { part: p.id, pin: `CH${i}` }, name: `CH${i}`, number: i })));
}
/** The analog pin or channel this leg is wired to, if any. */
export function analogOn(doc: ProjectDoc, net: Netlist, part: string, pin: string): AnalogSpot | undefined {
  const at = net.netOf(part, pin);
  return analogSpots(doc).find(({ ref }) => net.netOf(ref.part, ref.pin) === at);
}
/** How a sketch would read an analog pin with a part held in one state. */
export function readAt(doc: ProjectDoc, net: Netlist, { part, pin }: PinRef, act: CircuitState["act"]): number | null {
  const s = solveDoc(doc, { act }, net);
  return s.isFloating(part, pin) ? null : s.voltage(part, pin) / specOf(doc).vcc;
}

/** The board pin a sketch could use to reach this leg, if it is wired straight to one. */
export function pinOn(doc: ProjectDoc, net: Netlist, part: string, pin: string): string | undefined {
  const board = boardPart(doc);
  return board && net.pinsOnNet(net.netOf(part, pin)).find((p) => p.ref.part === board.id && boardSpec(board.type)!.io.includes(p.ref.pin))?.ref.pin;
}

/** The same for a signal that comes in through a resistor, as it does through a voltage divider. */
export function pinBehind(doc: ProjectDoc, net: Netlist, part: string, pin: string): string | undefined {
  const straight = pinOn(doc, net, part, pin), board = boardPart(doc);
  if (straight || !board) return straight;
  const start = net.netOf(part, pin), ground = net.netOf(board.id, "GND1");
  for (const r of net.pinsOnNet(start)) {
    if (doc.parts.find((p) => p.id === r.ref.part)?.type !== "resistor") continue;
    const far = r.ref.pin === "1" ? "2" : "1", at = net.netOf(r.ref.part, far);
    if (at !== start && at !== ground) { const found = pinOn(doc, net, r.ref.part, far); if (found) return found; }
  }
  return undefined;
}

/** Whether each powered part gets the voltage it needs, and measures from the same GND as the board. */
function checkPower(doc: ProjectDoc, net: Netlist, out: Finding[]) {
  const needy = doc.parts.filter((p) => defOf(p.type).power);
  if (!needy.length) return;
  const s = solveDoc(doc, {}, net), board = boardPart(doc), spec = specOf(doc);
  for (const p of needy) {
    const def = defOf(p.type), { plus, minus, min, max, signals } = def.power!, what = def.spoken!;
    const label = (pin: string) => (def.pins.find((x) => x.name === pin)!.label ?? pin).replace(/ \(.*/, "");
    const joined = (pin: string) => isJoined(doc, net, p.id, pin), used = signals.filter(joined);
    const add = (rule: Finding["rule"], severity: Finding["severity"], title: string, message: string, measured?: string) => out.push({ rule, severity, parts: [p.id], wires: [], title, message, measured });
    if (pinOn(doc, net, p.id, plus)) continue; // powered by a pin, which the current check judges
    const fed = joined(plus) && joined(minus), v = fed ? s.voltage(p.id, plus) - s.voltage(p.id, minus) : 0;
    const source = def.type === "l298n" ? "a battery's + terminal" : pinLabel(feedOf(spec, def));
    if (!fed || Math.abs(v) < 0.5) {
      if (!used.length) continue;
      const missing = !joined(plus) ? plus : !joined(minus) ? minus : null;
      add("part-unpowered", "warning", `The ${what} has no power yet`, missing
        ? `The signal wire only carries information. It also needs ${label(plus)} on ${source} and ${minus} on GND to run, and ${label(missing)} isn't connected.`
        : `${label(plus)} and ${minus} are wired, but no voltage reaches them. If they go to the breadboard's rails, check that the rails are wired to ${source} and GND.`);
    } else if (v < 0) add("part-backwards", "danger", `Stop! The ${what}'s power is backwards`, `${label(plus)} is on the negative side and ${minus} on the positive one. That can destroy it within seconds. Swap those two wires.`, `${v.toFixed(1)} V across it.`);
    else if (v > max) add("part-overvolt", "danger", `${v.toFixed(0)} V is too much for this ${what}`, `It is made for ${min < 4.5 ? "about " : ""}${def.type === "servo" ? "4.8 to 6 V" : "5 V"}, and more can burn it out. ${board ? `Use the board's ${pinLabel(spec.rails.five)}, or a supply set to 5 V.` : "Use a supply set to 5 V."}`, `${v.toFixed(1)} V across it.`);
    else if (v < min) add("part-undervolt", "warning", `The ${what} needs more voltage`, `It gets ${v.toFixed(1)} V and needs about ${def.type === "l298n" ? "5 V or more" : "5 V"}, so it won't work reliably. Move ${label(plus)} to ${source}.`);
    else if (board && signals.some((x) => pinOn(doc, net, p.id, x)) && !s.island(net.netOf(p.id, minus)).has(net.netOf(board.id, "GND1"))) add("ground-apart", "warning", `The ${what} and the board don't share a GND`, `The ${what} has its own supply, so a signal from the board has nothing to be measured against. Run a wire from its GND to any GND on the board. The + sides stay apart.`);
  }
}

/** The least an Uno or Nano needs on VIN. Its regulator uses up about 2 V. */
const VIN_LEAST = 7;
function checkVin(doc: ProjectDoc, net: Netlist, out: Finding[]) {
  const board = boardPart(doc);
  if (!board || specOf(doc).chip !== "avr") return;
  const s = solveDoc(doc, {}, net), vin = net.netOf(board.id, "VIN");
  for (const e of s.elements) if (e.el.kind === "V" && e.el.role === "supply" && e.part !== board.id && e.i === vin && e.el.volts > 0.5 && e.el.volts < VIN_LEAST) out.push({
    rule: "vin-low", severity: "warning", parts: [e.part], wires: [], volts: e.el.volts, title: `${e.el.volts} V is too little for VIN`,
    message: `VIN goes through a part that brings the voltage down to 5 V, and it uses up about 2 V on the way. It needs at least ${VIN_LEAST} V. With less, the board can restart at random once the USB cable is out. ${findDef(doc.parts.find((p) => p.id === e.part)!.type)?.type === "buck" ? "Set the converter to about 8 V, or keep it at 5 V and wire it to the 5V pin with the USB cable out." : "Six AA batteries give 9 V, which works well."}`,
  });
}

function checkBuck(doc: ProjectDoc, net: Netlist, out: Finding[]) {
  for (const p of doc.parts) {
    if (p.type !== "buck") continue;
    const s = solveDoc(doc, {}, net), v = s.voltage(p.id, "IN+") - s.voltage(p.id, "IN-"), want = buckVolts(p.props), has = (pin: string) => isJoined(doc, net, p.id, pin);
    const say = (rule: Finding["rule"], severity: Finding["severity"], title: string, message: string, measured?: string) => out.push({ rule, severity, parts: [p.id], wires: [], title, message, measured });
    const feeds = (pin: string) => s.elements.some((e) => e.part !== p.id && e.el.kind === "V" && e.el.role === "supply" && !boardSpec(doc.parts.find((x) => x.id === e.part)!.type) && e.i === net.netOf(p.id, pin));
    if (v < -0.5) say("part-backwards", "danger", "Stop! The voltage converter's input is backwards", "IN+ is on the negative side and IN- on the positive one. That destroys it within seconds. Swap those two wires.", `${v.toFixed(1)} V across its input.`);
    else if (feeds("OUT+") && !feeds("IN+")) say("buck-ends", "danger", "The voltage converter is wired back to front", "The battery is on the output side. It has to go to IN+ and IN-. The lower voltage then comes out at OUT+ and OUT-, for the parts you want to power.");
    else if (has("IN+") && has("IN-") && v > 0.5 && v < want + BUCK_DROP_V - 0.1) say("buck-low", "warning", `The voltage converter can't make ${want} V from this`, `A buck converter only steps down, and it uses up about ${BUCK_DROP_V} V on the way. For ${want} V out it needs at least ${+(want + BUCK_DROP_V).toFixed(1)} V in. Use a supply with more volts, or set a lower output.`, `${v.toFixed(1)} V goes in.`);
  }
}

/** Mistakes that are particular to one kind of part. None of these are dangerous. */
export function checkParts(doc: ProjectDoc, net: Netlist): Finding[] {
  const out: Finding[] = [];
  const joined = (p: Part, pin: string) => isJoined(doc, net, p.id, pin), spec = specOf(doc), high = pinLabel(spec.rails.signal), { numberOf } = spec;
  const say = (rule: Finding["rule"], p: Part, title: string, message: string) => out.push({ rule, severity: "warning", parts: [p.id], wires: [], title, message });
  checkPower(doc, net, out);
  checkVin(doc, net, out);
  checkBuck(doc, net, out);
  for (const p of doc.parts) switch (p.type) {
    case "hc-sr04": {
      const board = boardPart(doc), uses = pinsOf(doc);
      const trig = board && pinOn(doc, net, p.id, "TRIG"), echo = board && pinBehind(doc, net, p.id, "ECHO");
      if (!trig || !echo || !uses?.outputs.includes(numberOf(echo)) || !uses.inputs.includes(numberOf(trig))) break;
      say("echo-swapped", p, "Trig and Echo are swapped", `Your code sends the ping on ${pinLabel(echo)} and listens on ${pinLabel(trig)}, but the wires are the other way round. The sensor never hears the signal to start, so there is nothing to time. Swap the two wires, or swap the two numbers in the code.`);
      break;
    }
    case "l298n": {
      const uses = pinsOf(doc);
      for (const side of ["A", "B"] as const) {
        const pin = pinOn(doc, net, p.id, `EN${side}`);
        if (p.props[`en${side.toLowerCase()}`] === "off" || !pin || !uses?.outputs.includes(numberOf(pin))) continue;
        say("jumper-on", p, `The EN${side} jumper is still on`, `Your code sets motor ${side}'s speed on ${pinLabel(pin)}, but the jumper holds EN${side} at 5V, so the motor always gets full speed and the pin fights against 5V.${spec.vcc < 5 ? " That is also more than this board's pins can take." : ""} Pull that jumper off so the pin is in charge.`);
        break;
      }
      const board = boardPart(doc);
      if (board && net.netOf(p.id, "12V") === net.netOf(board.id, spec.rails.five)) say("motor-on-board", p, "The motors are running from the board's 5V", "The driver uses up about 2 V by itself, which leaves the motor only 3 V, and the motor shares the board's small supply. Wire the driver's 12V pin to a battery instead, and keep the battery's - terminal, the driver's GND and the board's GND together.");
      break;
    }
    case "stepper": {
      const wired = ["1", "2", "3", "4"].filter((pin) => joined(p, pin)), pin = wired.map((x) => pinOn(doc, net, p.id, x)).find(Boolean);
      // With the red wire on power too, the current itself gives this away.
      if (pin && !joined(p, "5")) out.push({ rule: "motor-on-pin", severity: "danger", parts: [p.id], wires: [], title: "Pins can't power a stepper motor", message: STEPPER_ON_PIN });
      else if (!pin && wired.length > 1 && !joined(p, "5")) say("stepper-red", p, "The stepper motor's red wire isn't connected yet", "All four coils get their power through the red wire. Without it no current can flow, whatever the other wires do. Wire it to COM on the driver.");
      break;
    }
    case "uln2003": {
      // The first two have to be opposite coils, and so do the last two. Which way round only sets the direction.
      const uses = pinsOf(doc), at = ["IN1", "IN3", "IN2", "IN4"].map((leg) => pinOn(doc, net, p.id, leg)).map((x) => (x === undefined ? undefined : numberOf(x)));
      for (const d of uses?.devices ?? []) if (d.type === "Stepper" && d.pins?.length === 4 && at.every((x) => x !== undefined && d.pins!.includes(x)) && at.indexOf(d.pins[0]) >> 1 !== at.indexOf(d.pins[1]) >> 1) out.push({
        rule: "stepper-order", severity: "warning", parts: [p.id], wires: [], title: "The Stepper line names the pins in the wrong order",
        message: `The library wants IN1, IN3, IN2, IN4, with the middle two swapped. For your wiring that is ${at.join(", ")}. In any other order the coils pull against each other, and the motor hums without turning.`,
      });
      break;
    }
    case "potentiometer": {
      const [l, w, r] = ["1", "W", "2"].map((pin) => joined(p, pin));
      if (l && r && !w) say("knob-middle", p, "The knob's middle leg isn't connected yet", `The two outer legs get power, but the voltage that follows the knob comes out of the middle leg. Run a wire from its row to ${spec.analog.length ? `an analog pin such as ${spec.analog[0]}` : "CH0 on an analog chip (MCP3008), because a Raspberry Pi can't measure voltage by itself"}.`);
      else if (w && l !== r && analogOn(doc, net, p.id, "W")) say("knob-end", p, "The knob needs both outer legs connected", `Turning it slides the middle leg between two voltages, and only one of them is there. Wire the ${l ? "right" : "left"} leg too, so one end is on ${high} and the other is on GND.`);
      break;
    }
    case "slide-switch":
      if (!joined(p, "C") && joined(p, "1") && joined(p, "2")) say("switch-middle", p, "The switch's middle leg isn't connected yet", "Sliding the switch joins the middle leg to one side or the other. The two outer legs never touch each other, so nothing can happen without the middle one.");
      break;
    case "ldr": {
      const pin = analogOn(doc, net, p.id, "1") ?? analogOn(doc, net, p.id, "2");
      if (!pin || !joined(p, "1") || !joined(p, "2")) break;
      const dark = readAt(doc, net, pin.ref, { [p.id]: { light: 0 } }), bright = readAt(doc, net, pin.ref, { [p.id]: { light: 1 } });
      if (dark !== null && bright !== null && Math.abs(dark - bright) < 0.05) say("light-stuck", p, "The light sensor needs a partner resistor", `By itself it can only pull ${pin.name} all the way to one end, so the reading stays at about ${bright > 0.5 ? spec.reading : 0} in any light. Add a 10 kΩ resistor from ${pin.name}'s row to ${bright > 0.5 ? "GND" : high}. The two share the voltage, and their balance shifts with the light.`);
      break;
    }
    case "soil": {
      const pin = pinOn(doc, net, p.id, "AOUT");
      // A Raspberry Pi has no pins that can, so it gets its own advice.
      if (pin && spec.analog.length && !spec.analog.includes(pin)) say("no-analog", p, `${pinLabel(pin)} can't measure the soil`, `This sensor answers with a voltage, and ${pinLabel(pin)} only tells HIGH from LOW. Move its Aout wire to an analog pin, such as ${spec.analog[0]}.`);
      break;
    }
    case "rgb-led": case "seven-segment": {
      const common = p.type === "rgb-led" ? "COM" : "COM1", what = defOf(p.type).spoken!;
      const legs = defOf(p.type).pins.filter((x) => !x.name.startsWith("COM"));
      if (!joined(p, common) && legs.some((x) => joined(p, x.name))) say("common-open", p, `The ${what}'s common leg isn't connected yet`, `Every ${p.type === "rgb-led" ? "colour" : "segment"} shares that leg, so none of them can light without it. On this ${isAnode(p) ? `common anode kind it goes to ${high}` : "common cathode kind it goes to GND"}.`);
      break;
    }
  }
  return [...out, ...checkScreens(doc, net)];
}

/** Knobs and switches that are fine where they are now, but would cause a short somewhere else in their travel. */
export function travel(doc: ProjectDoc): { part: Part; act: NonNullable<CircuitState["act"]> }[] {
  type Stop = { part: Part; act: NonNullable<CircuitState["act"]> };
  return doc.parts.flatMap((p): Stop[] => p.type === "potentiometer" ? [0, 1].map((turn) => ({ part: p, act: { [p.id]: { turn } } })) : p.type === "slide-switch" ? [{ part: p, act: { [p.id]: { side: 1 - sideOf(p) } } }] : []);
}
