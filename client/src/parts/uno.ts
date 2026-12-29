import { analogPin, atmega328, atmegaElements, digitalPin } from "./atmega";
import type { PartDefinition, PinDef } from "./types";

// The real header has a wider gap between pins 7 and 8.
const digital = (n: number): PinDef => digitalPin(n, n >= 8 ? 11.4 + (13 - n) : 18 + (7 - n), 1);
const fixed = (name: string, x: number, y: number, about: string, rating?: string, label?: string): PinDef => ({ name, x, y, about, rating, label });
const GND = "Ground: the return path every circuit needs to get back to.";

const pins: PinDef[] = [
  fixed("AREF", 9.4, 1, "Reference voltage for analog readings. Beginners can leave it empty."),
  fixed("GND3", 10.4, 1, GND, "0V", "GND"),
  ...Array.from({ length: 14 }, (_, i) => digital(i)),
  fixed("IOREF", 12, 20, "Tells add-on shields which voltage this board uses.", "5V"),
  fixed("RESET", 13, 20, "Connect to GND to restart the sketch."),
  fixed("3V3", 14, 20, "Regulated 3.3V supply for low-voltage sensors.", "3.3V, 50 mA max"),
  fixed("5V", 15, 20, "Regulated 5V supply from USB.", "5V, about 500 mA from USB"),
  fixed("GND1", 16, 20, GND, "0V", "GND"),
  fixed("GND2", 17, 20, GND, "0V", "GND"),
  fixed("VIN", 18, 20, "Input for an external 7-12V supply. Not powered from USB."),
  ...Array.from({ length: 6 }, (_, i) => analogPin(i, 20 + i, 20)),
];

export const uno: PartDefinition = {
  type: "arduino-uno",
  name: "Arduino Uno R3",
  category: "Boards",
  summary: "The classic 5V beginner board. It runs your sketch and controls the pins.",
  keywords: ["microcontroller", "atmega328p", "uno", "arduino"],
  board: atmega328("Uno", 6),
  pins,
  box: { x: 0, y: 0, w: 27, h: 21 },
  joined: [["GND1", "GND2", "GND3"], ["5V", "IOREF"]],
  pluggable: false,
  defaults: {},
  fields: [],
  elements: (_part, states) => atmegaElements(6, states),
};
