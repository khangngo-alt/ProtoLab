import type { Part, ProjectDoc } from "@protolab/shared";
import { CONTRAST, I2C_PARTS } from "../parts/screens";
import { boardPart, boardSpec, defOf, findDef } from "../parts/registry";
import type { DeviceUse, PinUse } from "../runtime/vm";
import { pinsOf } from "./codePins";
import type { Netlist } from "./netlist";
import { isJoined, pinOn } from "./partChecks";
import { pinLabel, specOf } from "./board";
import type { Finding } from "./rules";
import { solveDoc } from "./solveDoc";

const LIBRARY_OF: Record<string, DeviceUse["type"]> = { "lcd-i2c": "LiquidCrystal_I2C", oled: "Adafruit_SSD1306", mpu6050: "Adafruit_MPU6050" };
const LCD_LEGS = ["RS", "E", "D4", "D5", "D6", "D7"], LCD_LEGS_RW = ["RS", "RW", "E", "D4", "D5", "D6", "D7"];
export const hex = (n: number) => `0x${n.toString(16).toUpperCase()}`;
/** The address a part answers to, as it is wired and set. */
export const i2cAddress = (net: Netlist, p: Part): number => (p.type === "mpu6050" ? (net.netOf(p.id, "AD0") === net.netOf(p.id, "VCC") ? 0x69 : 0x68) : Number(p.props.address));
const list = (x: string[]) => (x.length < 2 ? x.join("") : `${x.slice(0, -1).join(", ")} and ${x.at(-1)}`);

/** The SDA and SCL pins in use: the ones the code picks, where a board gives it a choice, or else the usual ones. */
export function busOf(doc: ProjectDoc, net: Netlist, uses: PinUse | null): [sda: string, scl: string] {
  const spec = specOf(doc), chosen = uses?.bus?.map(spec.nameOf);
  return chosen?.every((n) => spec.io.includes(n)) ? [chosen[0], chosen[1]] : wiredBus(doc, net);
}
/** The pair of pins the I2C parts are wired to, either way round. The usual pair when they aren't on one. */
export function wiredBus(doc: ProjectDoc, net: Netlist): [sda: string, scl: string] {
  const board = boardPart(doc), { i2c } = specOf(doc), mine = doc.parts.filter((p) => I2C_PARTS.includes(p.type));
  const fits = ([a, b]: [string, string]) => mine.some((p) => { const at = ["SDA", "SCL"].map((leg) => net.netOf(p.id, leg)).sort().join(), to = [a, b].map((n) => net.netOf(board!.id, n)).sort().join(); return at === to; });
  const pair = i2c.length > 1 && board && i2c.find(fits);
  if (pair) return pair;
  // An ESP32 can join any two of its output pins to its I2C block, not only neighbours.
  const { chip, io, inputOnly } = specOf(doc), on = (p: Part, leg: string) => io.find((n) => !inputOnly?.includes(n) && net.netOf(board!.id, n) === net.netOf(p.id, leg));
  if (chip === "esp32" && board) for (const p of mine) { const sda = on(p, "SDA"), scl = on(p, "SCL"); if (sda && scl && sda !== scl) return [sda, scl]; }
  return i2c[0];
}

/** Mistakes with screens and with the two wires that I2C parts share. None of these are dangerous. */
export function checkScreens(doc: ProjectDoc, net: Netlist): Finding[] {
  const board = boardPart(doc), mine = doc.parts.filter((p) => I2C_PARTS.includes(p.type)), classic = doc.parts.filter((p) => p.type === "lcd-1602");
  if (!board || !(mine.length || classic.length)) return [];
  const out: Finding[] = [], uses = pinsOf(doc), devices = uses?.devices ?? [], spec = specOf(doc), { nameOf } = spec, five = pinLabel(spec.rails.five);
  const joined = (p: Part, pin: string) => isJoined(doc, net, p.id, pin), name = (p: Part) => defOf(p.type).spoken!;
  const say = (rule: Finding["rule"], parts: Part[], title: string, message: string) => out.push({ rule, severity: "warning", parts: parts.map((p) => p.id), wires: [], title, message });
  const [SDA, SCL] = busOf(doc, net, uses), [sda, scl] = [SDA, SCL].map((n) => net.netOf(board.id, n));
  const onBus: Part[] = [];
  for (const p of mine) {
    const at = (leg: string) => net.netOf(p.id, leg), a = joined(p, "SDA"), b = joined(p, "SCL");
    if (at("SDA") === sda && at("SCL") === scl) onBus.push(p);
    else if (at("SDA") === scl && at("SCL") === sda) say("i2c-swapped", [p], "SDA and SCL are swapped", `SDA carries the data and SCL the clock. On this board SDA is ${SDA} and SCL is ${SCL}, but the ${name(p)}'s two wires are the other way round, so it never hears its address. Nothing is damaged.`);
    else if (a && b) {
      const wrong = ([["SDA", SDA, sda], ["SCL", SCL, scl]] as const).filter(([leg, , want]) => at(leg) !== want);
      say("i2c-pins", [p], `${list(wrong.map((w) => w[0]))} ${wrong.length > 1 ? "need" : "needs"} a particular pin`, `${spec.i2c.length > 1 ? `Your code uses ${SDA} for SDA and ${SCL} for SCL, so the wires have to match.` : `The I2C library always uses ${SDA} for SDA and ${SCL} for SCL. Those pins have the I2C hardware behind them, so others won't do.`} Move ${list(wrong.map(([leg, pin]) => `${leg} to ${pin}`))}.`);
    } else if (a || b) say("i2c-open", [p], `The ${name(p)} still needs its ${a ? "SCL" : "SDA"} wire`, `I2C takes two wires: SDA to ${SDA} for the data and SCL to ${SCL} for the clock. ${a ? `SCL to ${SCL}` : `SDA to ${SDA}`} is the one that's missing.`);
  }
  const answering = new Map<number, Part[]>();
  for (const p of onBus) answering.set(i2cAddress(net, p), [...(answering.get(i2cAddress(net, p)) ?? []), p]);
  for (const [address, parts] of answering) if (parts.length > 1) say("i2c-shared", parts, `Two parts share the address ${hex(address)}`, `Both hear every message meant for that address and answer at the same time. ${parts.every((p) => p.type === "mpu6050") ? `Wire AD0 to ${pinLabel(spec.rails.signal)} on one of them, which changes it to 0x69, and use that address ${spec.language === "python" ? "in the code" : "in its begin()"}.` : `Click one of them and choose its other address, then use that address in the code. On a real board you do it ${parts.some((p) => p.type === "oled") ? "by moving a tiny resistor" : "by joining small pads"} on the back.`}`);
  for (const p of onBus) {
    const code = devices.filter((d) => d.type === LIBRARY_OF[p.type]).map((d) => d.address), own = i2cAddress(net, p);
    const free = code.filter((a): a is number => a !== undefined && !(answering.get(a) ?? []).some((x) => x.type === p.type));
    if (!code.length || code.includes(own) || code.includes(undefined) || !free.length) continue;
    say("i2c-address", [p], "The address in the code doesn't match", `Your code calls ${hex(free[0])}, but this ${name(p)} answers to ${hex(own)}, so nobody replies. Change ${hex(free[0])} to ${hex(own)} in the code.`);
  }
  if (onBus.length) {
    for (const [pin, n] of [[SDA, sda], [SCL, scl]] as const) {
      const type = (id: string) => doc.parts.find((x) => x.id === id)!, guests = new Set(net.pinsOnNet(n).map((x) => x.ref.part).filter((id) => { const t = type(id).type; return !I2C_PARTS.includes(t) && !boardSpec(t) && !findDef(t)?.isBreadboard && t !== "resistor"; }));
      const number = spec.numberOf(pin);
      if (guests.size) { const g = type([...guests][0]); say("i2c-busy", [g], `${pin} is already taken by I2C`, `The ${name(onBus[0])} uses ${pin} to talk to the board, so the ${defOf(g.type).spoken ?? defOf(g.type).name.toLowerCase()} can't use it too. ${spec.short === "Pico" ? "The other GP pins are free." : "A0 to A3 are free for reading things."} Move that wire and change the pin in the code.`); }
      else if (uses && [...uses.outputs, ...uses.inputs].includes(number)) say("i2c-busy", [onBus[0]], `Your code uses ${pin} twice`, `${pin} carries messages to the ${name(onBus[0])}, and the code also uses it as an ordinary pin. That breaks the messages. Pick another pin for the other job.`);
    }
  }
  const ends = devices.find((d) => d.type.startsWith("LiquidCrystal") && !d.pins && d.address === undefined && !("address" in d));
  const first = [...mine.filter((p) => p.type === "lcd-i2c"), ...classic][0];
  if (ends && first) say("lcd-println", [first], "println() leaves odd marks on this screen", `Line ${ends.line} uses println(). An LCD has no idea what a new line is, so it prints the two hidden end-of-line characters as marks. Use print(), and lcd.setCursor(0, 1) to go to the second row.`);

  const still = classic.length ? solveDoc(doc, {}, net) : null;
  for (const p of [...mine.filter((x) => x.type === "lcd-i2c" && onBus.includes(x)), ...classic]) {
    const wired = p.type === "lcd-i2c" || (joined(p, "VSS") && joined(p, "VDD"));
    if (!wired) continue;
    if (p.type === "lcd-i2c") { if (Number(p.props.contrast ?? 1) < CONTRAST.faint) say("lcd-contrast", [p], "The contrast is too low to read", "The letters are there, but too faint to see. Turn the contrast up. On a real one it is the small blue screw on the back, and it needs a small screwdriver."); continue; }
    const volts = (leg: string) => still!.voltage(p.id, leg) - still!.voltage(p.id, "VSS");
    const code = devices.find((d) => d.type === "LiquidCrystal" && d.pins)?.pins, legs = code?.length === 7 ? LCD_LEGS_RW : LCD_LEGS;
    if (!LCD_LEGS.some((leg) => joined(p, leg))) continue; // still being wired
    if (code?.length !== 7 && (!joined(p, "RW") || volts("RW") > 1.5)) say("lcd-rw", [p], "RW needs to go to GND", `RW chooses between reading and writing. ${joined(p, "RW") ? "Yours isn't on GND" : "Left empty, it drifts to \"read\""}, so the screen ignores everything the board sends. Wire RW to GND.`);
    if (!joined(p, "V0")) say("lcd-contrast", [p], "The contrast pin is empty", `V0 sets how dark the letters are. Without a voltage there the screen looks blank even when everything else is right. Use a 10 kΩ knob: outer legs to ${five} and GND, middle leg to V0.`);
    else if (volts("V0") > 1.6) say("lcd-contrast", [p], "The contrast is too low to read", `V0 is at ${volts("V0").toFixed(1)} V, and the letters only show below about 1.5 V. Turn the knob towards its GND side until they appear.`);
    if (!code || code.includes(undefined) || code.length !== legs.length) continue;
    const off = legs.flatMap((leg, i) => { const at = pinOn(doc, net, p.id, leg); return at && at !== nameOf(code[i]!) ? [{ leg, at, want: nameOf(code[i]!) }] : []; }), open = legs.filter((leg) => !joined(p, leg));
    if (off.length) say("lcd-pins", [p], "The code and the screen's wires don't match", `${list(off.map((o) => `${o.leg} is wired to ${pinLabel(o.at)} but the code says ${pinLabel(o.want)}`))}. The order in the brackets is ${legs.join(", ")}. Move the ${off.length > 1 ? "wires" : "wire"} or change the numbers.`);
    else if (open.length) say("i2c-open", [p], `The screen still needs ${open.length > 1 ? "some wires" : `its ${open[0]} wire`}`, `${list(open.map((leg) => `${leg} goes to ${pinLabel(nameOf(code[legs.indexOf(leg)]!))}`))}, to match the code.`);
  }
  return out;
}
