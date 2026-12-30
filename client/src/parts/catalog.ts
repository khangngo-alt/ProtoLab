import type { Part } from "@protolab/shared";
import { formatOhms } from "./resistor";
import { LED_VF } from "./led";
import { cellsOf } from "./power";
import { dhtKind } from "./sensors";

/** US dollars for one. */
export interface Price { low: number; high: number }
type Props = Part["props"];
interface Item extends Price {
  /** What to type into a shop's search box. */
  partNumber: string;
  /** Shops rarely sell just one. */
  packs?: boolean;
  /** No solid source was found for one or both ends of the range. */
  estimated?: boolean;
  /** What makes two of these different things to buy, such as a resistor's value. Knobs and switches a student turns don't count. */
  variant?(props: Props): string;
  /** When the settings change the price. */
  price?(props: Props): Price;
  /** Where to buy it. None have one yet. */
  purchaseUrl?: string;
}
/** When these prices were last looked up. */
export const CHECKED = "December 2026";
export const positive = (v: unknown, or: number) => { const n = Number(v); return n > 0 && Number.isFinite(n) ? n : or; };
const oneOf = (v: unknown, all: string[]) => (all.includes(String(v)) ? String(v) : all[0]);
const common = (p: Props) => `common ${oneOf(p.common, ["cathode", "anode"])}`;

/**
 * What each part costs. The low end is a generic one or a share of a multipack, and the high end is one from a well-known shop.
 * Before tax and shipping.
 */
export const CATALOG: Record<string, Item> = {
  "arduino-uno": { low: 10, high: 28, partNumber: "Arduino Uno R3 (A000066)" },
  "arduino-nano": { low: 4, high: 26, partNumber: "Arduino Nano (A000005)" },
  "raspberry-pi-pico": { low: 4, high: 7, partNumber: "Raspberry Pi Pico" },
  "esp32-devkit": { low: 5, high: 15, partNumber: "ESP32 DevKit V1, 30 pins" },
  // The 1 GB and 2 GB versions, which are plenty here. Memory shortages raised the others to $100 and more in 2026.
  "raspberry-pi-4": { low: 35, high: 68, partNumber: "Raspberry Pi 4 Model B, 1 or 2 GB" },
  "battery-9v": { low: 2, high: 4, partNumber: "9V alkaline battery (6LR61)" },
  // The holder with a share of a pack of batteries.
  "battery-aa": { low: 2.5, high: 5, partNumber: "AA battery holder with wires", estimated: true, variant: (p) => `${cellsOf(p)} batteries included`, price: (p) => ({ low: 1.5 + cellsOf(p) * 0.25, high: 3 + cellsOf(p) }) },
  "bench-supply": { low: 35, high: 150, partNumber: "30V 5A adjustable DC power supply" },
  "breadboard-half": { low: 2, high: 5, partNumber: "400-point breadboard" },
  "breadboard-full": { low: 3, high: 6, partNumber: "830-point breadboard" },
  resistor: { low: 0.04, high: 0.1, partNumber: "1/4 W resistor", packs: true, variant: (p) => formatOhms(positive(p.ohms, 220)) },
  capacitor: { low: 0.15, high: 0.5, partNumber: "Through-hole capacitor", packs: true, estimated: true, variant: (p) => `${positive(p.uf, 100)} µF ${positive(p.volts, 16)} V ${oneOf(p.kind, ["electrolytic", "ceramic"])}` },
  buck: { low: 2.5, high: 5, partNumber: "LM2596 adjustable module" },
  // The receiver is $1 to $2, and the remote a little more.
  "ir-receiver": { low: 2, high: 5, partNumber: "VS1838B with NEC remote", estimated: true },
  // Usually sold together for $3 to $5.
  stepper: { low: 2, high: 3, partNumber: "28BYJ-48 5V", estimated: true },
  uln2003: { low: 1, high: 2, partNumber: "ULN2003 driver board", estimated: true },
  npn: { low: 0.15, high: 0.25, partNumber: "PN2222A", packs: true },
  pushbutton: { low: 0.12, high: 0.25, partNumber: "6 mm tactile switch", packs: true },
  "touch-pad": { low: 0.1, high: 1, partNumber: "Copper foil tape", estimated: true },
  "slide-switch": { low: 0.25, high: 2, partNumber: "SPDT slide switch, breadboard pins", estimated: true },
  potentiometer: { low: 0.8, high: 2, partNumber: "Breadboard potentiometer", variant: (p) => formatOhms(positive(p.ohms, 10_000)) },
  ldr: { low: 0.75, high: 1, partNumber: "CdS photoresistor (GL5528)" },
  mcp3008: { low: 3.6, high: 4.5, partNumber: "MCP3008-I/P" },
  "hc-sr04": { low: 2, high: 4, partNumber: "HC-SR04" },
  dht: { low: 2, high: 5, partNumber: "DHT11 or DHT22", variant: dhtOf, price: (p) => (dhtOf(p) === "DHT22" ? { low: 5, high: 10 } : { low: 2, high: 5 }) },
  pir: { low: 2, high: 4, partNumber: "HC-SR501" },
  soil: { low: 1.3, high: 6.4, partNumber: "Capacitive soil moisture sensor v1.2" },
  mpu6050: { low: 2, high: 8, partNumber: "GY-521 (MPU6050)" },
  led: { low: 0.15, high: 0.5, partNumber: "5 mm LED", packs: true, variant: (p) => oneOf(p.color, Object.keys(LED_VF)) },
  "rgb-led": { low: 0.9, high: 2.3, partNumber: "5 mm RGB LED, 4 legs", packs: true, variant: common },
  "seven-segment": { low: 1.25, high: 3.5, partNumber: "0.56 inch 1-digit 7-segment display", variant: common },
  "buzzer-active": { low: 0.75, high: 1, partNumber: "5V active buzzer" },
  "buzzer-passive": { low: 1, high: 1.8, partNumber: "Passive piezo buzzer (PS1240)" },
  servo: { low: 1.7, high: 7, partNumber: "SG90" },
  "dc-motor": { low: 2, high: 3.5, partNumber: "130-size DC motor, 3-6V" },
  l298n: { low: 5, high: 7, partNumber: "L298N module" },
  "lcd-i2c": { low: 5, high: 8, partNumber: "1602 LCD with I2C (PCF8574)" },
  "lcd-1602": { low: 4, high: 10, partNumber: "1602 LCD (HD44780)", estimated: true },
  oled: { low: 3, high: 7, partNumber: "0.96 inch 128x64 OLED, I2C (SSD1306)" },
};
function dhtOf(props: Props) { return dhtKind({ props }); }
/** Not on the bench as parts, but every project needs some. */
export const JUMPERS: Price = { low: 2, high: 5 };

export const priceOf = (type: string, props: Props): Price => { const i = CATALOG[type]; return i.price?.(props) ?? { low: i.low, high: i.high }; };
/** "$10-28", or "$0.04-0.10" as soon as either end has cents. */
export function range({ low, high }: Price): string {
  const digits = [low, high].every((n) => Number.isInteger(Number(n.toFixed(2)))) ? 0 : 2, a = low.toFixed(digits), b = high.toFixed(digits);
  return a === b ? `$${a}` : `$${a}-${b}`;
}
