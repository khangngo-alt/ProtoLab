import type { Part, ProjectDoc } from "@protolab/shared";
import { boardPart, defOf } from "../parts/registry";
import { I2C_PARTS } from "../parts/screens";
import type { Interaction } from "../parts/types";
import { pinLabel, specOf } from "./board";
import type { Netlist } from "./netlist";
import type { Finding } from "./rules";
import { solveDoc, type Solution } from "./solveDoc";

/** A pin survives this much more than the voltage it works at. */
export const SPARE_V = 0.5;
/** The board's pins that get more than they can take, and how much. */
export function tooHigh(doc: ProjectDoc, s: Solution): { pin: string; volts: number }[] {
  const board = boardPart(doc), spec = specOf(doc);
  if (!board || spec.vcc >= 5) return [];
  const ground = s.island(s.net.netOf(board.id, "GND1"));
  return spec.io.flatMap((pin) => {
    const volts = s.voltage(board.id, pin);
    return volts > spec.vcc + SPARE_V && ground.has(s.net.netOf(board.id, pin)) && !s.isFloating(board.id, pin) ? [{ pin, volts }] : [];
  });
}

/** Everything the parts could do by themselves: sensors answering, buttons held, knobs and switches at either end. */
function* worst(doc: ProjectDoc, net: Netlist): Generator<Record<string, Interaction>> {
  const idle = solveDoc(doc, {}, net), on = (p: Part) => { const { plus, minus, min } = defOf(p.type).power!; return idle.voltage(p.id, plus) - idle.voltage(p.id, minus) >= min - 0.3; };
  const act: Record<string, Interaction> = {};
  for (const p of doc.parts) {
    if (p.type === "hc-sr04") act[p.id] = on(p) ? { echo: true, off: false } : { off: true };
    if (p.type === "pir") act[p.id] = on(p) ? { out: true, off: false } : { off: true };
    if (p.type === "ir-receiver") act[p.id] = { off: !on(p) };
    if (p.type === "soil") act[p.id] = { wet: 0 };
    if (p.type === "dht" || p.type === "mcp3008") act[p.id] = { high: true };
  }
  const has = (t: string) => doc.parts.some((p) => p.type === t), ends = (yes: boolean) => (yes ? [0, 1] : [0]);
  for (const pressed of ends(has("pushbutton"))) for (const turn of ends(has("potentiometer"))) for (const side of ends(has("slide-switch"))) for (const light of ends(has("ldr"))) {
    const now = { ...act };
    for (const p of doc.parts) {
      if (p.type === "pushbutton") now[p.id] = { pressed: !!pressed };
      if (p.type === "potentiometer") now[p.id] = { turn };
      if (p.type === "slide-switch") now[p.id] = { side };
      if (p.type === "ldr") now[p.id] = { light };
    }
    yield now;
  }
}

/** Parts that meet a pin directly or through a resistor. */
function neighbours(doc: ProjectDoc, net: Netlist, board: string, pin: string): { part: Part; leg: string; straight: boolean }[] {
  const type = (id: string) => doc.parts.find((p) => p.id === id)!, start = net.netOf(board, pin), nets = [start], out: { part: Part; leg: string; straight: boolean }[] = [];
  for (const p of net.pinsOnNet(start)) if (type(p.ref.part).type === "resistor") nets.push(net.netOf(p.ref.part, p.ref.pin === "1" ? "2" : "1"));
  const gnd = net.netOf(board, "GND1");
  for (const n of new Set(nets)) if (n !== gnd) for (const p of net.pinsOnNet(n)) { const part = type(p.ref.part), def = defOf(part.type); if (!def.board && !def.isBreadboard && part.type !== "resistor") out.push({ part, leg: p.ref.pin, straight: n === start }); }
  return out;
}

const list = (x: string[]) => (x.length < 2 ? x.join("") : `${x.slice(0, -1).join(", ")} and ${x.at(-1)}`);
/** What puts too much voltage on a board whose pins take 3.3V, or lets too little through. Both are worked out before anything runs. */
export function checkVolts(doc: ProjectDoc, net: Netlist): Finding[] {
  const board = boardPart(doc), spec = specOf(doc);
  if (!board || spec.vcc >= 5) return [];
  const high = new Map<string, number>(), most = new Map<string, number>(), sensors = doc.parts.filter((p) => ["hc-sr04", "pir"].includes(p.type));
  for (const act of worst(doc, net)) {
    const s = solveDoc(doc, { act }, net);
    for (const { pin, volts } of tooHigh(doc, s)) high.set(pin, Math.max(high.get(pin) ?? 0, volts));
    if (sensors.length) for (const pin of spec.io) if (!s.isFloating(board.id, pin)) most.set(pin, Math.max(most.get(pin) ?? 0, s.voltage(board.id, pin)));
  }
  const wiresAt = (pins: string[]) => doc.wires.filter((w) => [w.from, w.to].some((r) => pins.some((pin) => net.touches(r, board.id, pin)))).map((w) => w.id);
  const out: Finding[] = [], groups = new Map<string, { part?: Part; leg?: string; pins: string[]; volts: number }>();
  for (const [pin, volts] of high) {
    const near = neighbours(doc, net, board.id, pin), by = near.find((n) => defOf(n.part.type).power?.signals.includes(n.leg)) ?? near[0], key = by?.part.id ?? "", g = groups.get(key);
    if (g) { g.pins.push(pin); g.volts = Math.max(g.volts, volts); } else groups.set(key, { part: by?.part, leg: by?.leg, pins: [pin], volts });
  }
  const five = pinLabel(spec.rails.five), signal = pinLabel(spec.rails.signal), harm = `A ${spec.short}'s pins only take ${spec.vcc} V. Anything more can ruin the pin, or the whole board.`;
  for (const { part, leg, pins, volts } of groups.values()) {
    const what = part && (defOf(part.type).spoken ?? defOf(part.type).name.toLowerCase()), label = part && (defOf(part.type).pins.find((p) => p.name === leg)?.label ?? leg)!.replace(/ \(.*/, ""), where = list(pins);
    const say = (message: string) => out.push({ rule: "pin-overvolt", severity: "danger", parts: part ? [part.id] : [], wires: wiresAt(pins), pins, title: `Stop! ${where} would get ${volts.toFixed(1).replace(".0", "")} V`, message, measured: `${volts.toFixed(1)} V on ${where}; ${(spec.vcc + SPARE_V).toFixed(1)} V is the most ${pins.length > 1 ? "they" : "it"} can take.` });
    if (!part) say(`This wire brings ${five} straight to a pin. ${harm} Use ${signal} instead.`);
    else if (part.type === "lcd-i2c") say(`The LCD screen runs on 5 V and pulls both of its data wires up to 5 V as well. ${harm} The proper part for this is a level shifter. Two 10 kΩ resistors also do it: one from ${pins[0]} to GND${pins[1] ? ` and one from ${pins[1]} to GND` : ""}. An OLED screen on ${signal} needs neither.`);
    else if (I2C_PARTS.includes(part.type) || ["dht", "ir-receiver"].includes(part.type)) say(`The ${what} holds its data wire${I2C_PARTS.includes(part.type) ? "s" : ""} at whatever voltage it is powered with, and that is 5 V here. ${harm} It runs just as well on ${signal}, so move its power wire from ${five} to ${signal}.`);
    else if (defOf(part.type).power) say(`The ${what}'s ${label} pin puts out ${defOf(part.type).type === "pir" ? "more than that" : "5 V"}. ${harm} Put two resistors in between, which is called a voltage divider: 1 kΩ from ${label} to ${where}, and 2 kΩ from ${where} to GND. That leaves about 3 V.`);
    else say(`The ${what} is fed from ${five}, so it passes 5 V on to ${where}. ${harm} Feed it from ${signal} instead.`);
  }
  for (const p of sensors) {
    const leg = p.type === "pir" ? "OUT" : "ECHO", { io, vcc } = spec;
    const pin = io.find((n) => !high.has(n) && neighbours(doc, net, board.id, n).some((x) => x.part.id === p.id && x.leg === leg)), v = pin ? most.get(pin) ?? 0 : 0;
    if (pin && v > 0.3 && v < 0.6 * vcc) out.push({
      rule: "signal-weak", severity: "warning", parts: [p.id], wires: wiresAt([pin]), title: `Too little of the signal reaches ${pin}`,
      message: `The two resistors share the voltage, and these leave only ${v.toFixed(1)} V. The ${spec.short} needs about ${(0.6 * vcc).toFixed(0)} V to call it HIGH. The smaller resistor, 1 kΩ, goes on the sensor's side, and the larger, 2 kΩ, goes to GND.`, measured: `${v.toFixed(1)} V on ${pin} while the sensor answers.`,
    });
  }
  return out;
}
