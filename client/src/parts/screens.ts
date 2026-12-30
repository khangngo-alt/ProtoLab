import type { Element, PartDefinition } from "./types";

const volts = (rating: string, about: string) => ({ rating, about });
const GND = volts("0V", "Wire it to GND.");
const SDA = volts("Same voltage as VCC", "The I2C data wire. On an Uno or Nano it goes to A4, on an ESP32 usually to GPIO21, on a Raspberry Pi to GPIO2, and on a Pico to the SDA pin your code names. Several parts can share it.");
const SCL = volts("Same voltage as VCC", "The I2C clock wire. On an Uno or Nano it goes to A5, on an ESP32 usually to GPIO22, on a Raspberry Pi to GPIO3, and on a Pico to the SCL pin your code names. Several parts can share it.");
const uses = (plus: string, minus: string, amps: number): Element => ({ kind: "R", a: plus, b: minus, ohms: 5 / amps });
/** I2C wires rest at the supply voltage. Boards like these carry the two resistors that hold them there. */
const pulled = (pin: string): Element => ({ kind: "R", a: pin, b: "VCC", ohms: 4700 });

/** Part types that talk over the two I2C wires. */
export const I2C_PARTS = ["lcd-i2c", "oled", "mpu6050"];
/** Contrast below `faint` can't be read, and above `strong` empty cells show as boxes. */
export const CONTRAST = { faint: 0.3, strong: 0.85, start: 0.6 };

export const lcdI2c: PartDefinition = {
  type: "lcd-i2c", name: "LCD screen (I2C)", category: "Outputs", spoken: "LCD screen",
  summary: "Two rows of 16 letters, with only four wires. Its address is 0x27 on most and 0x3F on some. The little screw on the back sets the contrast.",
  keywords: ["lcd", "screen", "display", "1602", "i2c", "text", "liquid crystal"],
  pins: [{ name: "GND", x: 0, y: 0, ...GND }, { name: "VCC", x: 0, y: 1, ...volts("5V, about 25 mA", "Power. Wire it to 5V.") }, { name: "SDA", x: 0, y: 2, ...SDA }, { name: "SCL", x: 0, y: 3, ...SCL }],
  box: { x: -0.6, y: -5, w: 33, h: 14 },
  joined: [], pluggable: false, defaults: { address: "0x27", contrast: CONTRAST.start },
  fields: [{ key: "address", label: "Address", kind: "choice", choices: ["0x27", "0x3F"] }, { key: "contrast", label: "Contrast", kind: "range", min: 0, max: 1, step: 0.01 }],
  power: { plus: "VCC", minus: "GND", min: 4.5, max: 5.5, signals: ["SDA", "SCL"] },
  elements: () => [uses("VCC", "GND", 0.025), pulled("SDA"), pulled("SCL")],
};

const LCD_PINS: [name: string, label: string, rating: string, about: string][] = [
  ["VSS", "VSS (GND)", "0V", "The screen's GND."], ["VDD", "VDD (5V)", "5V, about 2 mA", "Power for the screen's chip."],
  ["V0", "V0 (contrast)", "0-1V works best", "Sets how dark the letters are. Wire it to the middle leg of a 10 kΩ knob whose outer legs are on 5V and GND."],
  ["RS", "RS", "5V signal", "Tells the screen whether a letter or a command is coming. Any digital pin."], ["RW", "RW", "0V", "Read or write. Wire it to GND, because we only write."],
  ["E", "E (enable)", "5V signal", "A pulse here says \"read the data wires now\". Any digital pin."],
  ...[0, 1, 2, 3].map((n): [string, string, string, string] => [`D${n}`, `D${n}`, "", "Not needed. The usual wiring sends half a letter at a time over D4 to D7."]),
  ...[4, 5, 6, 7].map((n): [string, string, string, string] => [`D${n}`, `D${n}`, "5V signal", "One of the four data wires. Any digital pin."]),
  ["A", "A (light +)", "5V through 220 Ω", "The backlight's + side. It is an LED, so give it a 220 Ω resistor to 5V."], ["K", "K (light −)", "0V", "The backlight's − side. Wire it to GND."],
];
export const lcd1602: PartDefinition = {
  type: "lcd-1602", name: "LCD screen (16 pins)", category: "Outputs", spoken: "LCD screen",
  summary: "Two rows of 16 letters. The classic kind from starter kits, with six signal wires and a knob for the contrast.",
  keywords: ["lcd", "screen", "display", "1602", "hd44780", "text", "liquid crystal", "parallel"],
  pins: LCD_PINS.map(([name, label, rating, about], x) => ({ name, x, y: 0, label, ...(rating && { rating }), about })),
  box: { x: -1, y: -13, w: 32, h: 13.4 },
  joined: [], pluggable: true, defaults: {}, fields: [],
  power: { plus: "VDD", minus: "VSS", min: 4.5, max: 5.5, signals: ["RS", "E", "D4", "D5", "D6", "D7"] },
  elements: () => [
    uses("VDD", "VSS", 0.002),
    // Left alone, these two drift up to 5V: an empty contrast pin gives a blank screen, and an empty RW a deaf one.
    { kind: "R", a: "V0", b: "VDD", ohms: 11_000 }, { kind: "R", a: "RW", b: "VDD", ohms: 50_000 },
    ...["RS", "E", "D0", "D1", "D2", "D3", "D4", "D5", "D6", "D7"].map((a): Element => ({ kind: "R", a, b: "VSS", ohms: 1e8, leak: true })),
    { kind: "D", a: "A", k: "K", vf: 3, rs: 15, name: "backlight" },
  ],
};

export const oled: PartDefinition = {
  type: "oled", name: "OLED screen", category: "Outputs", spoken: "OLED screen",
  summary: "128 by 64 glowing dots for letters, shapes and small pictures. Its address is 0x3C on most and 0x3D on some.",
  keywords: ["oled", "screen", "display", "ssd1306", "i2c", "graphics", "pixels", "128x64"],
  pins: [{ name: "GND", x: 0, y: 0, ...GND }, { name: "VCC", x: 1, y: 0, ...volts("3.3-5V, about 20 mA", "Power. Wire it to 5V, or to 3.3V on a Pico, ESP32 or Raspberry Pi.") }, { name: "SCL", x: 2, y: 0, ...SCL }, { name: "SDA", x: 3, y: 0, ...SDA }],
  box: { x: -4.2, y: -11.4, w: 11.4, h: 11.8 },
  joined: [], pluggable: true, defaults: { address: "0x3C" }, fields: [{ key: "address", label: "Address", kind: "choice", choices: ["0x3C", "0x3D"] }],
  power: { plus: "VCC", minus: "GND", min: 3, max: 5.5, signals: ["SDA", "SCL"] },
  elements: () => [uses("VCC", "GND", 0.02), pulled("SDA"), pulled("SCL")],
};

export const mpu6050: PartDefinition = {
  type: "mpu6050", name: "Tilt sensor (MPU6050)", category: "Inputs", spoken: "tilt sensor",
  summary: "Feels which way is down, and how fast it is being turned. Its address is 0x68, or 0x69 with AD0 wired to its power. While it runs, drag the pad above it.",
  keywords: ["mpu6050", "accelerometer", "gyroscope", "tilt", "motion", "imu", "gy-521", "i2c", "sensor"],
  pins: [
    { name: "VCC", x: 0, y: 0, ...volts("3.3-5V, about 4 mA", "Power. Wire it to 5V, or to 3.3V on a Pico, ESP32 or Raspberry Pi.") }, { name: "GND", x: 1, y: 0, ...GND }, { name: "SCL", x: 2, y: 0, ...SCL }, { name: "SDA", x: 3, y: 0, ...SDA },
    { name: "XDA", x: 4, y: 0, about: "For chaining another sensor. Leave it empty." }, { name: "XCL", x: 5, y: 0, about: "For chaining another sensor. Leave it empty." },
    { name: "AD0", x: 6, y: 0, about: "Changes the address. Empty is 0x68, and joining it to VCC makes it 0x69, so two can share the wires." }, { name: "INT", x: 7, y: 0, about: "Signals the board when a new reading is ready. ProtoLab doesn't use it, so leave it empty." },
  ],
  box: { x: -0.8, y: -6.6, w: 8.6, h: 7 },
  joined: [], pluggable: true, defaults: {},
  fields: [{ key: "tiltX", label: "Tilt right", kind: "range", live: true, min: -90, max: 90, step: 1, start: 0, unit: "°" }, { key: "tiltY", label: "Tilt back", kind: "range", live: true, min: -90, max: 90, step: 1, start: 0, unit: "°" }],
  power: { plus: "VCC", minus: "GND", min: 3, max: 5.5, signals: ["SDA", "SCL"] },
  elements: () => [uses("VCC", "GND", 0.004), pulled("SDA"), pulled("SCL"), { kind: "R", a: "AD0", b: "GND", ohms: 4700 }],
};
