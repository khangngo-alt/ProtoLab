import type { Element, PartDefinition, PinDef, PinStates } from "./types";

// The rows are 0.7 inch apart. Seen with its USB socket on the left, pins 1 to 20 run along the bottom and 40 to 21 along the top.
const BOTTOM = 7;
const LOWER = ["GP0", "GP1", "GND1", "GP2", "GP3", "GP4", "GP5", "GND2", "GP6", "GP7", "GP8", "GP9", "GND3", "GP10", "GP11", "GP12", "GP13", "GND4", "GP14", "GP15"];
const UPPER = ["VBUS", "VSYS", "GND5", "3V3_EN", "3V3", "ADC_VREF", "GP28", "GND6", "GP27", "GP26", "RUN", "GP22", "GND7", "GP21", "GP20", "GP19", "GP18", "GND8", "GP17", "GP16"];
export const PICO_VCC = 3.3;
/** Output driver at its usual strength. */
const PIN_OHMS = 30, PULL_OHMS = 50_000;
const ANALOG = ["GP26", "GP27", "GP28"];
const io = [...Array.from({ length: 23 }, (_, i) => `GP${i}`), ...ANALOG];
/** Every even pin can be SDA, with the next one as its SCL. */
const I2C = [4, 0, 2, 6, 8, 10, 12, 14, 16, 18, 20, 26].map((n): [string, string] => [`GP${n}`, `GP${n + 1}`]);

const POWER: Record<string, Omit<PinDef, "x" | "y" | "name">> = {
  VBUS: { label: "VBUS (5V)", rating: "5V, about 500 mA from USB", about: "5V straight from the USB cable, for parts that need it. Never let it reach a GP pin: those only take 3.3V." },
  VSYS: { rating: "1.8-5.5V", about: "Where a battery goes in when there is no USB cable." },
  "3V3_EN": { about: "Connecting this to GND switches the 3.3V supply off. Leave it empty." },
  "3V3": { label: "3V3 (out)", rating: "3.3V, 300 mA max", about: "The Pico's own 3.3V supply. Knobs, buttons and most sensors belong here." },
  ADC_VREF: { about: "Reference voltage for analog readings. Beginners can leave it empty." },
  RUN: { about: "Connect to GND to restart the board." },
};
function describe(name: string, x: number, y: number): PinDef {
  if (name.startsWith("GND")) return { name, x, y, label: "GND", rating: "0V", about: "Ground: the return path every circuit needs to get back to." };
  if (POWER[name]) return { name, x, y, ...POWER[name] };
  const adc = ANALOG.indexOf(name), pair = I2C.find((p) => p.includes(name));
  return {
    name, x, y, label: adc >= 0 ? `${name} (ADC${adc})` : name, rating: "3.3V only, 12 mA",
    about: `${adc >= 0 ? "Measures 0-3.3V with ADC(), and also works as a digital pin." : "Digital input or output that can also fade with PWM()."}${pair ? ` Can be I2C ${pair[0] === name ? "SDA" : "SCL"}.` : ""}`,
  };
}

function elements(states: PinStates): Element[] {
  const out: Element[] = [
    { kind: "V", p: "VBUS", n: "GND1", volts: 5, rs: 0.05, role: "supply", pin: "VBUS" },
    // USB feeds VSYS through a diode, which keeps a little for itself.
    { kind: "V", p: "VSYS", n: "GND1", volts: 4.7, rs: 0.2, role: "supply", pin: "VSYS" },
    { kind: "V", p: "3V3", n: "GND1", volts: PICO_VCC, rs: 0.1, role: "supply", pin: "3V3" },
  ];
  for (const pin of io) {
    const s = states[pin];
    if (s?.mode === "output") { out.push({ kind: "V", p: pin, n: "GND1", volts: s.level * PICO_VCC, rs: PIN_OHMS, role: "io", pin }); continue; }
    out.push({ kind: "R", a: pin, b: "GND1", ohms: 1e8, leak: true });
    if (s?.mode === "input_pullup") out.push({ kind: "R", a: "3V3", b: pin, ohms: PULL_OHMS });
    if (s?.mode === "input_pulldown") out.push({ kind: "R", a: pin, b: "GND1", ohms: PULL_OHMS });
  }
  return out;
}

export const pico: PartDefinition = {
  type: "raspberry-pi-pico",
  name: "Raspberry Pi Pico",
  category: "Boards",
  summary: "A small board that runs Python. Its pins work at 3.3V, and 5V damages them. Place it across a breadboard's centre gap.",
  keywords: ["microcontroller", "rp2040", "pico", "raspberry", "python", "micropython", "3.3v"],
  board: {
    short: "Pico", chip: "rp2040", languages: ["python"], language: "python", io, inner: ["GP25"], analogOnly: [], pwm: Object.fromEntries([...io, "GP25"].map((n) => [n, 1000])), vcc: PICO_VCC,
    numberOf: (name) => Number(name.slice(2)), nameOf: (n) => `GP${n}`,
    analog: ANALOG, reading: 65535,
    rails: { signal: "3V3", five: "VBUS", outside: "VSYS" }, most: { VSYS: 5.5, VBUS: 5.5, "3V3": 3.6 }, amps: { good: 0.012, most: 0.05 },
    i2c: I2C, led: "GP25",
  },
  pins: [...UPPER.map((n, x) => describe(n, x, 0)), ...LOWER.map((n, x) => describe(n, x, BOTTOM))],
  box: { x: -1.2, y: -0.7, w: 20.9, h: 8.4 },
  joined: [["GND1", "GND2", "GND3", "GND4", "GND5", "GND6", "GND7", "GND8"]],
  pluggable: true,
  defaults: {},
  fields: [],
  elements: (_part, states) => elements(states),
};
