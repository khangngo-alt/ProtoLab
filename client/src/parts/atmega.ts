import type { Board, Element, PinDef, PinStates } from "./types";

// The Uno and the Nano carry the same ATmega328P chip, so everything electrical is shared.
const PWM: Record<string, number> = { D3: 490, D5: 980, D6: 980, D9: 490, D10: 490, D11: 490 };
const PIN_OHMS = 25; // output driver, from the datasheet's V/I curves
const VCC = 5;
const EXTRA: Record<number, string> = {
  0: "Also Serial RX. Leave it free while using the Serial Monitor.",
  1: "Also Serial TX. Leave it free while using the Serial Monitor.",
  13: "Also drives the small LED marked L on the board.",
};

const names = (analog: number) => [...Array.from({ length: 14 }, (_, i) => `D${i}`), ...Array.from({ length: analog }, (_, i) => `A${i}`)];
export const atmega328 = (short: string, analog: number): Board =>
  ({
    short, chip: "avr", languages: ["cpp"], language: "cpp", io: names(analog), inner: [], analogOnly: names(analog).filter((n) => n === "A6" || n === "A7"), pwm: PWM, vcc: VCC,
    numberOf: (name) => (name[0] === "A" ? 14 : 0) + Number(name.slice(1)), nameOf: (n) => (n > 13 ? `A${n - 14}` : `D${n}`),
    analog: names(analog).filter((n) => n[0] === "A"), reading: 1023,
    rails: { signal: "5V", five: "5V", outside: "VIN" }, most: { VIN: 20, "3V3": 3.6, "5V": 5.5 }, amps: { good: 0.02, most: 0.04 },
    i2c: [["A4", "A5"]], led: "D13", serial: { rx: "D0", tx: "D1" },
  });

export function digitalPin(n: number, x: number, y: number): PinDef {
  const pwm = `D${n}` in PWM;
  return {
    name: `D${n}`, label: pwm ? `D${n} (PWM)` : `D${n}`, x, y, rating: "5V, 20 mA recommended",
    about: `${pwm ? "Digital input or output that can also fade with analogWrite()." : "Digital input or output."} ${EXTRA[n] ?? ""}`.trim(),
  };
}
export const analogPin = (n: number, x: number, y: number): PinDef => ({
  name: `A${n}`, x, y, rating: "0-5V",
  about: `Analog input: turns 0-5V into 0-1023.${n === 4 ? " Also I2C SDA." : n === 5 ? " Also I2C SCL." : n > 5 ? " It only works with analogRead()." : ""}`,
});

export function atmegaElements(analog: number, states: PinStates): Element[] {
  const out: Element[] = [
    { kind: "V", p: "5V", n: "GND1", volts: VCC, rs: 0.05, role: "supply", pin: "5V" },
    { kind: "V", p: "3V3", n: "GND1", volts: 3.3, rs: 0.1, role: "supply", pin: "3V3" },
  ];
  for (const pin of names(analog)) {
    const s = states[pin];
    if (s?.mode === "output") out.push({ kind: "V", p: pin, n: "GND1", volts: s.level * VCC, rs: PIN_OHMS, role: "io", pin });
    else {
      out.push({ kind: "R", a: pin, b: "GND1", ohms: 1e8, leak: true });
      if (s?.mode === "input_pullup") out.push({ kind: "R", a: "5V", b: pin, ohms: 35_000 });
    }
  }
  return out;
}
