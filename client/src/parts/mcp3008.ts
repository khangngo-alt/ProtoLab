import type { Element, PartDefinition, PinDef } from "./types";

// Seen with its notch on the left. Pins 1 to 8 run along the bottom from the left, and 9 to 16 along the top from the right.
const BOTTOM = 3, LOWER = Array.from({ length: 8 }, (_, i) => `CH${i}`), UPPER = ["VDD", "VREF", "AGND", "CLK", "DOUT", "DIN", "CS", "DGND"];
/** What each data leg is for, and the Raspberry Pi pin that does the job. */
export const MCP_WIRES = { CLK: 11, DOUT: 9, DIN: 10, CS: 8 } as const;
const ABOUT: Record<string, Omit<PinDef, "x" | "y" | "name">> = {
  VDD: { rating: "2.7-5.5V", about: "Power for the chip. Wire it to 3.3V on a Raspberry Pi. With 5V it would send 5V back to the Pi." },
  VREF: { rating: "Up to VDD", about: "The voltage that reads as the highest number. Wire it to 3.3V." },
  AGND: { rating: "0V", about: "Ground for the voltages it measures. Wire it to GND." }, DGND: { rating: "0V", about: "Ground for the chip. Wire it to GND." },
  CLK: { rating: "Input", about: "The beat of the conversation. Wire it to GPIO11 (SCLK)." }, DOUT: { label: "DOUT", rating: "Output", about: "Sends the answer. Wire it to GPIO9 (MISO)." },
  DIN: { rating: "Input", about: "Hears the question. Wire it to GPIO10 (MOSI)." }, CS: { label: "CS", rating: "Input", about: "Tells the chip it is being asked. Wire it to GPIO8 (CE0)." },
};
const describe = (name: string, x: number, y: number): PinDef => ({ name, x, y, ...(ABOUT[name] ?? { rating: "0V to VREF", about: `Analog input ${name.slice(2)}. Wire a knob's middle leg here and read it with MCP3008(${name.slice(2)}).` }) });

export const mcp3008: PartDefinition = {
  type: "mcp3008", name: "Analog chip (MCP3008)", category: "Inputs", spoken: "analog chip",
  summary: "Measures voltage for a board that can't, such as a Raspberry Pi. It has eight inputs and answers with 0 to 1023. Place it across the breadboard's centre gap.",
  keywords: ["mcp3008", "adc", "analog", "converter", "spi", "knob", "raspberry", "chip"],
  pins: [...UPPER.map((n, x) => describe(n, x, 0)), ...LOWER.map((n, x) => describe(n, x, BOTTOM))],
  box: { x: -0.9, y: -0.6, w: 8.8, h: 4.2 },
  joined: [], pluggable: true, defaults: {}, fields: [],
  power: { plus: "VDD", minus: "DGND", min: 2.7, max: 5.5, signals: ["CLK", "DOUT", "DIN", "CS"] },
  // On a 3.3V board it matters that the chip answers at its own supply's voltage. `high` turns that on.
  elements: (_p, _pins, act): Element[] => [
    { kind: "R", a: "VDD", b: "DGND", ohms: 10_000 }, { kind: "R", a: "VREF", b: "AGND", ohms: 25_000 },
    ...["CLK", "DIN", "CS", ...LOWER].map((a): Element => ({ kind: "R", a, b: "DGND", ohms: 1e8, leak: true })),
    act.high ? { kind: "R", a: "DOUT", b: "VDD", ohms: 1000 } : { kind: "R", a: "DOUT", b: "DGND", ohms: 1e8, leak: true },
  ],
};
