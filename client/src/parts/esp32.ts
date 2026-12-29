import type { Element, PartDefinition, PinDef, PinStates } from "./types";

// The DevKit V1 with 30 pins. Seen with its USB socket on the left. The rows are 0.9 inch apart, so a breadboard keeps one free hole beside each pin.
const BOTTOM = 9;
const g = (n: number) => `GPIO${n}`;
const UPPER = ["VIN", "GND1", g(13), g(12), g(14), g(27), g(26), g(25), g(33), g(32), g(35), g(34), g(39), g(36), "EN"];
const LOWER = ["3V3", "GND2", g(15), g(2), g(4), g(16), g(17), g(5), g(18), g(19), g(21), g(3), g(1), g(22), g(23)];
export const ESP32_VCC = 3.3;
const PIN_OHMS = 30, PULL_OHMS = 45_000;
const numbers = [1, 2, 3, 4, 5, 12, 13, 14, 15, 16, 17, 18, 19, 21, 22, 23, 25, 26, 27, 32, 33, 34, 35, 36, 39];
/** These have no output stage and no pull resistors. */
const READ_ONLY = [34, 35, 36, 39];
/** The first group keeps working whatever else the chip does. The second stops while Wi-Fi is on. */
const ADC1 = [32, 33, 34, 35, 36, 39], ADC2 = [4, 2, 15, 13, 12, 14, 27, 25, 26];
/** In the order of the names T0 to T9. T1 is GPIO0, which this board doesn't bring out. */
export const TOUCH = [4, 0, 2, 15, 13, 12, 14, 27, 33, 32];
const io = numbers.map(g), outputs = numbers.filter((n) => !READ_ONLY.includes(n));
/** Any output pin can be SDA or SCL. The usual ones come first. */
const i2c = (sda: number, scl: number): [string, string][] => [[g(sda), g(scl)], ...outputs.filter((n) => ![1, 3, sda, scl].includes(n)).flatMap((a, i, all): [string, string][] => (all[i + 1] ? [[g(a), g(all[i + 1])]] : []))];

const NOTES: Record<number, string> = {
  1: "Also sends what Serial prints, so leave it free.", 3: "Also receives what you type into Serial, so leave it free.",
  2: "Also lights the blue LED on the board.",
  5: "The chip looks at this pin as it starts.", 15: "The chip looks at this pin as it starts.",
  12: "The chip looks at this pin as it starts, and won't start if something holds it HIGH.",
  21: "The usual SDA pin for I2C in Arduino code.", 22: "The usual SCL pin for I2C in Arduino code.",
};
/** What is printed on the board, where that isn't the number. */
export const PRINTED: Record<string, string> = { GPIO36: "VP", GPIO39: "VN", GPIO1: "TX0", GPIO3: "RX0", GPIO16: "RX2", GPIO17: "TX2" };
function describe(name: string, x: number, y: number): PinDef {
  if (name.startsWith("GND")) return { name, x, y, label: "GND", rating: "0V", about: "Ground: the return path every circuit needs to get back to." };
  if (name === "VIN") return { name, x, y, label: "VIN (5V)", rating: "5V, about 500 mA from USB", about: "5V from the USB cable, for parts that need it. Without USB, a 5-12V supply goes in here. Never let it reach a GPIO pin: those only take 3.3V." };
  if (name === "3V3") return { name, x, y, rating: "3.3V, 500 mA max", about: "The board's own 3.3V supply. Knobs, buttons and most sensors belong here." };
  if (name === "EN") return { name, x, y, about: "Connect to GND to restart the board. Leave it empty." };
  const n = Number(name.slice(4)), extra = [
    ADC1.includes(n) || ADC2.includes(n) ? `Measures 0-3.3V with analogRead().${ADC2.includes(n) ? " That stops working once Wi-Fi is on." : ""}` : "",
    TOUCH.includes(n) ? `Can feel a touch (T${TOUCH.indexOf(n)}).` : "", NOTES[n] ?? "",
  ].filter(Boolean).join(" ");
  return {
    name, x, y, label: PRINTED[name] ? `${name} (${PRINTED[name]})` : name, rating: READ_ONLY.includes(n) ? "3.3V only, input only" : "3.3V only, 20 mA",
    about: `${READ_ONLY.includes(n) ? "Can only read. It can't switch anything, and it has no pull-up inside." : "Digital input or output that can also fade."} ${extra}`.trim(),
  };
}

function elements(states: PinStates): Element[] {
  const out: Element[] = [
    // USB feeds VIN through a diode, which keeps a little for itself.
    { kind: "V", p: "VIN", n: "GND1", volts: 4.7, rs: 0.2, role: "supply", pin: "VIN" },
    { kind: "V", p: "3V3", n: "GND1", volts: ESP32_VCC, rs: 0.1, role: "supply", pin: "3V3" },
  ];
  for (const n of numbers) {
    const pin = g(n), s = states[pin], fixed = READ_ONLY.includes(n);
    if (s?.mode === "output" && !fixed) { out.push({ kind: "V", p: pin, n: "GND1", volts: s.level * ESP32_VCC, rs: PIN_OHMS, role: "io", pin }); continue; }
    out.push({ kind: "R", a: pin, b: "GND1", ohms: 1e8, leak: true });
    if (fixed) continue;
    if (s?.mode === "input_pullup") out.push({ kind: "R", a: "3V3", b: pin, ohms: PULL_OHMS });
    if (s?.mode === "input_pulldown") out.push({ kind: "R", a: pin, b: "GND1", ohms: PULL_OHMS });
  }
  return out;
}

export const esp32: PartDefinition = {
  type: "esp32-devkit",
  name: "ESP32 DevKit",
  category: "Boards",
  summary: "A fast board that runs Arduino C++ or Python. Its pins work at 3.3V, and 5V damages them. This is the 30-pin DevKit V1. Others look alike but have their pins in another order, so check the labels on yours.",
  keywords: ["microcontroller", "esp32", "devkit", "doit", "wroom", "arduino", "python", "micropython", "3.3v", "wifi"],
  board: {
    short: "ESP32", chip: "esp32", languages: ["cpp", "python"], language: "cpp", io, inner: [], analogOnly: [], inputOnly: READ_ONLY.map(g), touch: TOUCH.filter((n) => numbers.includes(n)).map(g),
    pwm: Object.fromEntries(outputs.map((n) => [g(n), 1000])), vcc: ESP32_VCC, numberOf: (name) => Number(name.slice(4)), nameOf: g,
    analog: [34, 35, 32, 33, 36, 39, ...ADC2].map(g), reading: 4095,
    rails: { signal: "3V3", five: "VIN", outside: "VIN" }, most: { VIN: 12.5, "3V3": 3.6 }, amps: { good: 0.02, most: 0.04 },
    i2c: i2c(21, 22), led: g(2), serial: { rx: g(3), tx: g(1) },
    inPython: { reading: 65535, i2c: i2c(19, 18) },
  },
  pins: [...UPPER.map((n, x) => describe(n, x, 0)), ...LOWER.map((n, x) => describe(n, x, BOTTOM))],
  box: { x: -1.2, y: -0.9, w: 17.4, h: 10.8 },
  joined: [["GND1", "GND2"]],
  pluggable: true,
  defaults: {},
  fields: [],
  elements: (_part, states) => elements(states),
};
