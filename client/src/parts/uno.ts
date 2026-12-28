import type { Element, PartDefinition, PinDef } from "./types";

const PWM = new Set([3, 5, 6, 9, 10, 11]);
const EXTRA: Record<number, string> = {
  0: "Also Serial RX. Leave it free while using the Serial Monitor.",
  1: "Also Serial TX. Leave it free while using the Serial Monitor.",
  13: "Also drives the small LED marked L on the board.",
};

const digital = (n: number): PinDef => ({
  name: `D${n}`,
  label: PWM.has(n) ? `D${n} (PWM)` : `D${n}`,
  // The real header has a wider gap between pins 7 and 8.
  x: n >= 8 ? 11.4 + (13 - n) : 18 + (7 - n),
  y: 1,
  rating: "5V, 20 mA recommended",
  about: `${PWM.has(n) ? "Digital input or output that can also fade with analogWrite()." : "Digital input or output."} ${EXTRA[n] ?? ""}`.trim(),
});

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
  ...Array.from({ length: 6 }, (_, i): PinDef => ({
    name: `A${i}`, x: 20 + i, y: 20, rating: "0-5V",
    about: `Analog input: turns 0-5V into 0-1023.${i === 4 ? " Also I2C SDA." : i === 5 ? " Also I2C SCL." : ""}`,
  })),
];

export const IO_PINS = pins.filter((p) => /^[DA]\d+$/.test(p.name)).map((p) => p.name);
export const VCC = 5;
const PIN_OHMS = 25; // ATmega328P output driver, from the datasheet's V/I curves

export const uno: PartDefinition = {
  type: "arduino-uno",
  name: "Arduino Uno R3",
  category: "Boards",
  summary: "The classic 5V beginner board. It runs your sketch and controls the pins.",
  keywords: ["microcontroller", "atmega328p", "uno", "arduino"],
  pins,
  box: { x: 0, y: 0, w: 27, h: 21 },
  joined: [["GND1", "GND2", "GND3"], ["5V", "IOREF"]],
  pluggable: false,
  defaults: {},
  fields: [],
  elements(_part, states) {
    const out: Element[] = [
      { kind: "V", p: "5V", n: "GND1", volts: VCC, rs: 0.05, role: "supply", pin: "5V" },
      { kind: "V", p: "3V3", n: "GND1", volts: 3.3, rs: 0.1, role: "supply", pin: "3V3" },
    ];
    for (const pin of IO_PINS) {
      const s = states[pin];
      if (s?.mode === "output") out.push({ kind: "V", p: pin, n: "GND1", volts: s.level * VCC, rs: PIN_OHMS, role: "io", pin });
      else {
        out.push({ kind: "R", a: pin, b: "GND1", ohms: 1e8, leak: true });
        if (s?.mode === "input_pullup") out.push({ kind: "R", a: "5V", b: pin, ohms: 35_000 });
      }
    }
    return out;
  },
};
