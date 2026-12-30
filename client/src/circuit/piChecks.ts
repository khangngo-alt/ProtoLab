import type { Part, ProjectDoc } from "@protolab/shared";
import { MCP_WIRES } from "../parts/mcp3008";
import { gpioAt, POSITION } from "../parts/pi4";
import { boardPart } from "../parts/registry";
import type { SpiPins } from "../runtime/python/pi";
import type { PinUse } from "../runtime/vm";
import { specOf } from "./board";
import { pinsOf } from "./codePins";
import type { Netlist } from "./netlist";
import { isJoined, pinOn } from "./partChecks";
import type { Finding } from "./rules";

type Leg = keyof typeof MCP_WIRES;
export const MCP_LEGS = Object.keys(MCP_WIRES) as Leg[];
const legsOf = (s: SpiPins): Record<Leg, number> => ({ CLK: s.clock, DOUT: s.miso, DIN: s.mosi, CS: s.select });
const and = (l: string[]) => (l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} and ${l.at(-1)}`);

/** The Pi pins an MCP3008's four data legs are wired to. Null unless each has its own. */
export function mcpPins(doc: ProjectDoc, net: Netlist, chip: string): SpiPins | null {
  const { numberOf } = specOf(doc), at = MCP_LEGS.map((l) => pinOn(doc, net, chip, l));
  if (at.some((p) => !p) || new Set(at).size < 4) return null;
  const [clock, miso, mosi, select] = at.map((p) => numberOf(p!));
  return { clock, miso, mosi, select };
}
/** Where the code expects an MCP3008's data legs. */
export const mcpWanted = (uses: PinUse | null): Record<Leg, number> => { const pins = uses?.adc?.find((a) => a.pins)?.pins; return pins ? legsOf(pins) : { ...MCP_WIRES }; };

/** Numbers in the code that count along the header where they should be GPIO numbers, or the other way round. */
export function mixedUp(doc: ProjectDoc, net: Netlist): { from: number; to: number }[] {
  const uses = pinsOf(doc), board = boardPart(doc);
  if (!uses || !board) return [];
  const { io, nameOf } = specOf(doc), used = new Set([...uses.outputs, ...uses.inputs]), wired = (n: number | undefined): n is number => n !== undefined && io.includes(nameOf(n)) && isJoined(doc, net, board.id, nameOf(n));
  if (uses.counting === "BOARD") return (uses.said ?? []).flatMap((n) => (!wired(gpioAt(n)) && wired(n) && !used.has(n) ? [{ from: n, to: n }] : []));
  return [...used].flatMap((n) => { const to = gpioAt(n); return !wired(n) && wired(to) && !used.has(to) ? [{ from: n, to }] : []; });
}

/** Python written for the other kind of board: MicroPython on a Raspberry Pi, or a Raspberry Pi's libraries on a Pico or ESP32. */
export function checkDialect(doc: ProjectDoc): Finding[] {
  const board = boardPart(doc), { chip, short, language } = specOf(doc), file = doc.files[0];
  if (!board || language !== "python" || file?.language !== "python") return [];
  const pi = chip === "bcm2711", found = (pi ? /^[ \t]*(?:from|import)[ \t]+(machine|micropython|utime)\b/m : /^[ \t]*(?:from|import)[ \t]+(gpiozero|RPi|signal|RPLCD|luma|adafruit_dht|smbus2?)\b/m).exec(file.content)?.[1];
  if (!found) return [];
  return [{ rule: "wrong-python", severity: "warning", parts: [board.id], wires: [], title: `This Python is for ${pi ? "a small board like the Pico" : "a Raspberry Pi"}`, message: `${pi ? `The ${found} library belongs to MicroPython, which runs on a Pico or an ESP32. A Raspberry Pi is a whole computer with ordinary Python, and its pins are controlled with gpiozero.` : `The ${found} library belongs to a Raspberry Pi, which is a whole computer. ${short === "ESP32" ? "An" : "A"} ${short} runs MicroPython, and its pins are controlled with the machine library.`} Swap to that board to keep this program, ask the terminal to write it again for this one, or start from this board's first program.` }];
}

/** Parts whose voltage has to be measured, and what is lost on a pin that can't. */
const WHAT: Record<string, { legs: string[]; what: string; lost: string }> = {
  potentiometer: { legs: ["W"], what: "knob", lost: "all the positions in between are lost" }, ldr: { legs: ["1", "2"], what: "light sensor", lost: "every shade of light in between is lost" },
  soil: { legs: ["AOUT"], what: "soil sensor", lost: "it can't say how wet the soil is" },
};
/** Mistakes that belong to a Raspberry Pi: it can't measure voltage, and its pins can be counted in two ways. None of these are dangerous. */
export function checkPi(doc: ProjectDoc, net: Netlist): Finding[] {
  const board = boardPart(doc), spec = specOf(doc);
  if (!board || spec.chip !== "bcm2711") return [];
  const out: Finding[] = [], uses = pinsOf(doc), joined = (p: Part, leg: string) => isJoined(doc, net, p.id, leg), rail = (p: Part, leg: string, pin: string) => net.netOf(p.id, leg) === net.netOf(board.id, pin);
  const say = (rule: Finding["rule"], parts: Part[], title: string, message: string, pins?: string[]) => out.push({ rule, severity: "warning", parts: parts.map((p) => p.id), wires: pins ? doc.wires.filter((w) => [w.from, w.to].some((r) => pins.some((n) => net.touches(r, board.id, n)))).map((w) => w.id) : [], ...(pins && { pins }), title, message });

  // ---- voltage on a pin that only knows HIGH and LOW ----
  const chips = doc.parts.filter((p) => p.type === "mcp3008");
  for (const p of doc.parts.filter((x) => x.type in WHAT)) {
    const pin = WHAT[p.type].legs.map((leg) => pinOn(doc, net, p.id, leg)).find(Boolean), { what, lost } = WHAT[p.type];
    if (pin) say("no-analog", [p], `${pin} can't measure your ${what}`, `A Raspberry Pi's pins only tell HIGH from LOW, so ${lost}. ${chips.length ? `Move this wire to CH0 on the analog chip instead, and read it with MCP3008(0).` : `Add an Analog chip (MCP3008) and wire the ${what} to its CH0. The Pi knob dimmer template shows the whole circuit.`} A Pico or an ESP32 can measure it without a chip.`, [pin]);
  }

  // ---- the chip itself ----
  for (const p of chips) {
    const near = (leg: string) => joined(p, leg);
    if (rail(p, "CH7", "3V3") && rail(p, "CH0", "GND1") && !rail(p, "VDD", "3V3")) { say("mcp-power", [p], "The analog chip is in the wrong way round", "Its power is arriving at the corner where CH7 sits. The notch marks the end with pin 1, so turn the chip half a turn. On a real board, unplug the Pi before you do."); continue; }
    const data = MCP_LEGS.filter(near);
    if (near("VDD") && near("DGND")) {
      if (!near("VREF")) say("mcp-power", [p], "The analog chip needs a voltage on VREF", "VREF is what the chip compares with: a channel at the same voltage reads as the highest number. With nothing there, the readings mean nothing. Wire VREF to 3.3V.");
      else if (!near("AGND")) say("mcp-power", [p], "The analog chip's AGND isn't connected", "The chip has two ground legs. DGND is for its own power, and AGND is where it measures from. Wire both to GND.");
    }
    if (!data.length) continue;
    const want = mcpWanted(uses), off = data.flatMap((leg) => { const at = pinOn(doc, net, p.id, leg), right = spec.nameOf(want[leg]); return at !== right ? [{ leg, at, right }] : []; }), open = MCP_LEGS.filter((leg) => !near(leg));
    if (off.length) say("mcp-wires", [p], off.length > 1 ? "The analog chip's data wires are mixed up" : `The analog chip's ${off[0].leg} wire is on the wrong pin`, `${and(off.map((o) => `${o.leg} belongs on ${o.right}${o.at ? ` and is on ${o.at}` : ""}`))}. Until they match, every reading comes out as 0. Nothing is damaged.${off.some((o) => o.leg === "DOUT" || o.leg === "DIN") ? " The two data wires cross over: the chip's DOUT goes to the Pi's input." : ""}`);
    else if (open.length) say("i2c-open", [p], `The analog chip still needs ${open.length > 1 ? "some wires" : `its ${open[0]} wire`}`, `${and(open.map((leg) => `${leg} goes to ${spec.nameOf(want[leg])}`))}.`);
  }

  // ---- two ways to count pins ----
  if (uses?.counting === "none") say("pin-numbering", [board], "The code doesn't say how it counts the pins", "RPi.GPIO needs to know what your numbers mean before anything else, or it stops with an error. GPIO.setmode(GPIO.BCM) means the number after GPIO, and GPIO.setmode(GPIO.BOARD) means the position on the header.");
  const mixed = mixedUp(doc, net), [m] = mixed;
  if (m && uses?.counting === "BOARD") say("pin-numbering", [board], `Position ${m.from} isn't GPIO${m.from}`, `GPIO.BOARD counts along the header, so ${m.from} in your code means ${gpioAt(m.from) === undefined ? "a power pin" : `GPIO${gpioAt(m.from)}`}. Your wire is on GPIO${m.from}, which is position ${POSITION[m.from]}. With GPIO.BCM, the numbers in your code would match your wires.`, [spec.nameOf(m.from)]);
  else if (m) say("pin-numbering", [board], `Pin ${m.from} on the header is GPIO${m.to}`, `Your wire is on the ${m.from}th pin of the header, but the number in the code is the one after GPIO. In your code, ${m.from} means GPIO${m.from}, and nothing is wired there. ${mixed.length > 1 ? `Change ${and(mixed.map((x) => `${x.from} to ${x.to}`))}` : `Write ${m.to} instead`}, and hover a pin to see both numbers.`.replace(/\b(\d*)(1|2|3)th\b/, (all, ten: string, d: string) => (ten.endsWith("1") ? all : `${ten}${d}${["st", "nd", "rd"][Number(d) - 1]}`)), mixed.map((x) => spec.nameOf(x.to)));
  return out;
}
