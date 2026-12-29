import { analogPin, atmega328, atmegaElements, digitalPin } from "./atmega";
import type { PartDefinition, PinDef } from "./types";

const GND = "Ground: the return path every circuit needs to get back to.";
/** The two rows of pins are 0.6 inch apart, so the board straddles a breadboard's centre gap. */
const BOTTOM = 6;
const pins: PinDef[] = [
  digitalPin(13, 0, 0),
  { name: "3V3", x: 1, y: 0, rating: "3.3V, 50 mA max", about: "Regulated 3.3V supply for low-voltage sensors." },
  { name: "AREF", x: 2, y: 0, about: "Reference voltage for analog readings. Beginners can leave it empty." },
  ...Array.from({ length: 8 }, (_, i) => analogPin(i, 3 + i, 0)),
  { name: "5V", x: 11, y: 0, rating: "5V, about 500 mA from USB", about: "Regulated 5V supply from USB." },
  { name: "RESET", x: 12, y: 0, about: "Connect to GND to restart the sketch." },
  { name: "GND1", x: 13, y: 0, label: "GND", rating: "0V", about: GND },
  { name: "VIN", x: 14, y: 0, about: "Input for an external 7-12V supply. Not powered from USB." },
  ...Array.from({ length: 11 }, (_, i) => digitalPin(12 - i, i, BOTTOM)),
  { name: "GND2", x: 11, y: BOTTOM, label: "GND", rating: "0V", about: GND },
  { name: "RESET2", x: 12, y: BOTTOM, label: "RESET", about: "Connect to GND to restart the sketch." },
  digitalPin(0, 13, BOTTOM),
  digitalPin(1, 14, BOTTOM),
];

export const nano: PartDefinition = {
  type: "arduino-nano",
  name: "Arduino Nano",
  category: "Boards",
  summary: "The Uno's chip on a board small enough to push into a breadboard. Place it across the centre gap.",
  keywords: ["microcontroller", "atmega328p", "nano", "arduino", "small"],
  board: atmega328("Nano", 8),
  pins,
  box: { x: -1, y: -0.6, w: 16.6, h: 7.2 },
  joined: [["GND1", "GND2"], ["RESET", "RESET2"]],
  pluggable: true,
  defaults: {},
  fields: [],
  elements: (_part, states) => atmegaElements(8, states),
};
