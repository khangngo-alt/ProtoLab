import type { Part } from "@protolab/shared";
import type { Element, Interaction, PartDefinition, PinDef } from "./types";

const COMMON = { key: "common", label: "Common leg", kind: "choice" as const, choices: ["cathode", "anode"] };
export const isAnode = (part: Part) => part.props.common === "anode";
/** Lights that share a leg: `legs` maps each light's name to its own pin and forward voltage. */
const shared = (part: Part, act: Interaction, common: string, legs: [name: string, pin: string, vf: number][]): Element[] =>
  legs.filter(([name]) => !act[`burned:${name}`]).map(([name, pin, vf]) => ({ kind: "D", name, vf, rs: 10, ...(isAnode(part) ? { a: common, k: pin } : { a: pin, k: common }) }));

export const RGB = { red: { pin: "R", vf: 1.8 }, green: { pin: "G", vf: 3.0 }, blue: { pin: "B", vf: 3.0 } } as const;
const colorLeg = (name: string, x: number, color: string): PinDef => ({ name, x, y: 0, label: `${color} leg`, about: `Lights the ${color.toLowerCase()} part. It needs its own 220 Ω resistor.` });

export const rgbLed: PartDefinition = {
  type: "rgb-led", name: "RGB LED", spoken: "RGB LED", category: "Outputs",
  summary: "Red, green and blue LEDs in one case. Mix their brightness to make any colour. Each colour needs its own resistor.",
  keywords: ["light", "colour", "color", "multicolor", "led", "rgb"],
  pins: [
    colorLeg("R", 0, "Red"),
    { name: "COM", x: 1, y: 0, label: "Common leg (longest)", about: "Shared by all three colours. It goes to GND on a common cathode LED, or to 5V on a common anode one." },
    colorLeg("G", 2, "Green"),
    colorLeg("B", 3, "Blue"),
  ],
  box: { x: -0.4, y: -3.4, w: 3.8, h: 3.8 },
  joined: [], pluggable: true, defaults: { common: "cathode" }, fields: [COMMON],
  elements: (part, _s, act) => shared(part, act, "COM", Object.entries(RGB).map(([name, l]) => [name, l.pin, l.vf])),
};

export const SEGMENTS = ["a", "b", "c", "d", "e", "f", "g", "dp"] as const;
/** Which segments make each digit. */
export const DIGITS = ["abcdef", "bc", "abdeg", "abcdg", "bcfg", "acdfg", "acdefg", "abc", "abcdefg", "abcdfg"];
const WHERE: Record<string, string> = { a: "top bar", b: "upper right bar", c: "lower right bar", d: "bottom bar", e: "lower left bar", f: "upper left bar", g: "middle bar", dp: "dot" };
const seg = (name: string, x: number, y: number): PinDef => ({ name, x, y, label: `Segment ${name}`, about: `Lights the ${WHERE[name]}. It needs its own 220 Ω resistor.` });
const com = (name: string, y: number): PinDef => ({ name, x: 2, y, label: "Common", about: "Shared by every segment, and joined to the other middle leg. It goes to GND on a common cathode display, or to 5V on a common anode one." });

export const sevenSegment: PartDefinition = {
  type: "seven-segment", name: "7-segment display", spoken: "display", category: "Outputs",
  summary: "Eight small LEDs that draw one digit and a dot. Place it across the centre gap, with a resistor for each segment.",
  keywords: ["digit", "number", "display", "segment", "led", "counter"],
  pins: [seg("g", 0, 0), seg("f", 1, 0), com("COM1", 0), seg("a", 3, 0), seg("b", 4, 0), seg("e", 0, 6), seg("d", 1, 6), com("COM2", 6), seg("c", 3, 6), seg("dp", 4, 6)],
  box: { x: -0.6, y: -0.6, w: 5.2, h: 7.2 },
  joined: [["COM1", "COM2"]], pluggable: true, defaults: { common: "cathode" }, fields: [COMMON],
  elements: (part, _s, act) => shared(part, act, "COM1", SEGMENTS.map((s) => [s, s, 1.8])),
};
