import type { Element, PartDefinition, PinDef, PinStates } from "./types";

// Seen with the header along the top and the USB sockets on the right. Pin 1 is at the left of the inner row, and pin 2 sits above it on the edge.
const HEADER = [
  "3V3", "5V", 2, "5V_2", 3, "GND1", 4, 14, "GND2", 15, 17, 18, 27, "GND3", 22, 23, "3V3_2", 24, 10, "GND4",
  9, 25, 11, 8, "GND5", 7, "ID_SD", "ID_SC", 5, "GND6", 6, 12, 13, "GND7", 19, 16, 26, 20, "GND8", 21,
] as const;
export const PI_VCC = 3.3;
const g = (n: number) => `GPIO${n}`;
const PIN_OHMS = 30, PULL_OHMS = 50_000;
/** The I2C pins have resistors to 3.3V soldered onto the board, which no program can switch off. */
export const PI_PULLED = [2, 3], FIXED_PULL_OHMS = 1800;
const numbers = HEADER.filter((n): n is Exclude<typeof n, string> => typeof n === "number").sort((a, b) => a - b), io = numbers.map(g);
/** Where each GPIO is on the header, counting from 1. `GPIO.BOARD` uses these numbers. */
export const POSITION: Record<number, number> = Object.fromEntries(HEADER.flatMap((n, i) => (typeof n === "number" ? [[n, i + 1]] : [])));
/** The GPIO at a position on the header, if it is one. */
export const gpioAt = (position: number): number | undefined => { const n = HEADER[position - 1]; return typeof n === "number" ? n : undefined; };

const JOBS: Record<number, string> = {
  2: "The SDA pin for I2C. A resistor on the board holds it HIGH, so use another pin for a button to 3.3V or an LED.",
  3: "The SCL pin for I2C. A resistor on the board holds it HIGH, so use another pin for a button to 3.3V or an LED.",
  8: "Chooses the chip for SPI (CE0).", 9: "Brings SPI data in (MISO).", 10: "Sends SPI data out (MOSI).", 11: "The clock for SPI (SCLK).", 7: "A second chip select for SPI (CE1).",
  14: "Can also send serial data (TXD).", 15: "Can also receive serial data (RXD).",
};
function describe(name: string, i: number): PinDef {
  const spot = { name, x: i >> 1, y: i % 2 ? 0 : 1 }, pin = `pin ${i + 1}`;
  if (name.startsWith("GND")) return { ...spot, label: `GND (${pin})`, rating: "0V", about: "Ground: the return path every circuit needs to get back to." };
  if (name.startsWith("5V")) return { ...spot, label: `5V (${pin})`, rating: "5V, from the Pi's own power supply", about: "5V for parts that need it. Never let it reach a GPIO pin: those only take 3.3V, and the Pi has no protection." };
  if (name.startsWith("3V3")) return { ...spot, label: `3.3V (${pin})`, rating: "3.3V, 500 mA max", about: "The Pi's own 3.3V supply. Buttons and most sensors belong here." };
  if (name.startsWith("ID_")) return { ...spot, label: `${name} (${pin})`, about: "Kept for add-on boards, so a Pi can tell what is plugged in. Leave it empty." };
  const n = Number(name.slice(4));
  return { ...spot, label: `${name} (${pin})`, rating: "3.3V only, 16 mA", about: `Digital input or output that can also fade. It can't measure voltage. ${JOBS[n] ?? ""}`.trim() };
}

function elements(states: PinStates): Element[] {
  const out: Element[] = [
    { kind: "V", p: "5V", n: "GND1", volts: 5, rs: 0.05, role: "supply", pin: "5V" },
    { kind: "V", p: "3V3", n: "GND1", volts: PI_VCC, rs: 0.1, role: "supply", pin: "3V3" },
    ...PI_PULLED.map((n): Element => ({ kind: "R", a: "3V3", b: g(n), ohms: FIXED_PULL_OHMS })),
  ];
  for (const pin of io) {
    const s = states[pin];
    if (s?.mode === "output") { out.push({ kind: "V", p: pin, n: "GND1", volts: s.level * PI_VCC, rs: PIN_OHMS, role: "io", pin }); continue; }
    out.push({ kind: "R", a: pin, b: "GND1", ohms: 1e8, leak: true });
    if (s?.mode === "input_pullup") out.push({ kind: "R", a: "3V3", b: pin, ohms: PULL_OHMS });
    if (s?.mode === "input_pulldown") out.push({ kind: "R", a: pin, b: "GND1", ohms: PULL_OHMS });
  }
  return out;
}

export const pi4: PartDefinition = {
  type: "raspberry-pi-4",
  name: "Raspberry Pi 4",
  category: "Boards",
  summary: "A small Linux computer with 40 pins, programmed in Python. Its pins work at 3.3V, and 5V damages them. It has no analog pins. ProtoLab runs its pins and its Python, not Linux.",
  keywords: ["raspberry", "pi", "rpi", "computer", "linux", "python", "gpiozero", "bcm2711", "3.3v"],
  board: {
    short: "Raspberry Pi", chip: "bcm2711", languages: ["python"], language: "python", io, inner: [], analogOnly: [], pwm: Object.fromEntries(io.map((n) => [n, 100])), vcc: PI_VCC,
    numberOf: (name) => Number(name.slice(4)), nameOf: g,
    analog: [], reading: 1023,
    rails: { signal: "3V3", five: "5V", outside: "5V" }, most: { "5V": 5.5, "5V_2": 5.5, "3V3": 3.6, "3V3_2": 3.6 }, amps: { good: 0.016, most: 0.05 },
    i2c: [[g(2), g(3)]], led: "",
  },
  pins: HEADER.map((n, i) => describe(typeof n === "number" ? g(n) : n, i)),
  box: { x: -3.4, y: -1, w: 35, h: 22.2 },
  joined: [Array.from({ length: 8 }, (_, i) => `GND${i + 1}`), ["3V3", "3V3_2"], ["5V", "5V_2"]],
  pluggable: false,
  defaults: {},
  fields: [],
  elements: (_part, states) => elements(states),
};
