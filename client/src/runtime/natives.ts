import type { Scalar, Type } from "./cpp/parser";
import type { Devices } from "./devices";
import type { NecMessage } from "./nec";
import type { Value } from "./ops";

/** The board, as seen by running code. Times are in microseconds of virtual time. */
export interface Hardware {
  pinMode(pin: number, mode: number): void;
  digitalWrite(pin: number, v: number): void;
  digitalRead(pin: number): number;
  analogRead(pin: number): number;
  analogWrite(pin: number, v: number): void;
  /** `ms` of 0 plays until noTone(). */
  tone(pin: number, hz: number, ms: number): void;
  noTone(pin: number): void;
  serialBegin(baud: number): void;
  serialWrite(text: string): void;
  serialAvailable(): number;
  serialRead(): number;
  random(): number;
  seed(n: number): void;
  /** Waits for the pin to reach `level`, then times how long it stays there. 0 if `timeout` microseconds pass first. */
  pulseIn(pin: number, level: number, timeout: number): void;
  servoNew(): number;
  servoAttach(servo: number, pin: number, min: number, max: number): number;
  servoWrite(servo: number, value: number): void;
  servoPulse(servo: number, us: number): void;
  servoRead(servo: number): number;
  servoAttached(servo: number): number;
  servoDetach(servo: number): void;
  /** A stepper motor on two or four pins, `steps` to a turn. */
  stepperNew(steps: number, pins: number[]): number;
  stepperSpeed(stepper: number, rpm: number): void;
  /** Takes this many steps, and waits until they are done. */
  stepperStep(stepper: number, steps: number): void;
  /** Listens to a remote on this pin. Only one message is kept, until `irResume` makes room for the next. */
  irBegin(pin: number): void;
  irDecode(): boolean;
  irResume(): void;
  irData(): NecMessage | null;
  dhtNew(pin: number, type: number): number;
  dhtBegin(dht: number): void;
  dhtRead(dht: number, what: "temp" | "humid"): number;
  /** Things only an ESP32 can do. */
  esp32: Esp32;
  /** Screens and everything on the I2C wires. */
  devices: Devices;
  now(): number;
  sleep(us: number): void;
}
export interface Esp32 {
  /** Gives a pin its own PWM. False when it can't run that fast with that many steps. */
  ledcAttach(pin: number, hz: number, bits: number): boolean;
  /** Without a duty, says what the duty is. */
  ledc(pin: number, duty?: number): number;
  ledcTone(pin: number, hz: number): number;
  ledcDetach(pin: number): boolean;
  touch(pin: number): number;
  /** The voltage on a pin, in thousandths of a volt. */
  millivolts(pin: number): number;
  /** Bits in each analogRead(). */
  resolution(bits: number): void;
  /** How much of the voltage range one pin, or every pin, can measure. */
  attenuate(pin: number | null, step: number): void;
}
export interface Native {
  args: Type[];
  /** How many trailing args may be left out. */
  optional?: number;
  ret: Scalar;
  us?: number;
  run(hw: Hardware, a: Value[]): Value | void;
}

const n = (v: Value) => v as number;
const math = (f: (x: number) => number): Native => ({ args: ["float"], ret: "float", us: 20, run: (_h, [x]) => f(n(x)) });

export const NATIVES: Record<string, Native> = {
  pinMode: { args: ["u8", "u8"], ret: "void", us: 3, run: (h, [p, m]) => h.pinMode(n(p), n(m)) },
  digitalWrite: { args: ["u8", "u8"], ret: "void", us: 3, run: (h, [p, v]) => h.digitalWrite(n(p), n(v)) },
  digitalRead: { args: ["u8"], ret: "i16", us: 3, run: (h, [p]) => h.digitalRead(n(p)) },
  analogRead: { args: ["u8"], ret: "i16", us: 112, run: (h, [p]) => h.analogRead(n(p)) },
  analogWrite: { args: ["u8", "i16"], ret: "void", us: 6, run: (h, [p, v]) => h.analogWrite(n(p), n(v)) },
  tone: { args: ["u8", "u16", "u32"], optional: 1, ret: "void", us: 10, run: (h, [p, f, ms]) => h.tone(n(p), n(f), ms === undefined ? 0 : n(ms)) },
  noTone: { args: ["u8"], ret: "void", us: 5, run: (h, [p]) => h.noTone(n(p)) },
  pulseIn: { args: ["u8", "u8", "u32"], optional: 1, ret: "u32", us: 5, run: (h, [p, v, t]) => h.pulseIn(n(p), n(v), t === undefined ? 1_000_000 : n(t)) },
  isnan: { args: ["float"], ret: "bool", us: 2, run: (_h, [x]) => (Number.isNaN(n(x)) ? 1 : 0) },
  delay: { args: ["u32"], ret: "void", run: (h, [ms]) => h.sleep(n(ms) * 1000) },
  delayMicroseconds: { args: ["u16"], ret: "void", run: (h, [us]) => h.sleep(n(us)) },
  millis: { args: [], ret: "u32", run: (h) => Math.floor(h.now() / 1000) >>> 0 },
  micros: { args: [], ret: "u32", run: (h) => Math.floor(h.now() / 4) * 4 >>> 0 },
  map: {
    args: ["i32", "i32", "i32", "i32", "i32"], ret: "i32", us: 40,
    run: (_h, a) => { const [x, a0, a1, b0, b1] = a.map(n); return a1 === a0 ? -1 : Math.trunc(Math.imul(x - a0, b1 - b0) / (a1 - a0)) + b0; },
  },
  random: {
    args: ["i32", "i32"], optional: 1, ret: "i32", us: 50,
    run: (h, [a, b]) => { const [lo, hi] = b === undefined ? [0, n(a)] : [n(a), n(b)]; return hi <= lo ? lo : lo + Math.floor(h.random() * (hi - lo)); },
  },
  randomSeed: { args: ["u32"], ret: "void", run: (h, [s]) => h.seed(n(s)) },
  atan2: { args: ["float", "float"], ret: "float", us: 40, run: (_h, [a, b]) => Math.atan2(n(a), n(b)) }, atan: math(Math.atan), asin: math(Math.asin), acos: math(Math.acos),
  sqrt: math(Math.sqrt), sin: math(Math.sin), cos: math(Math.cos), tan: math(Math.tan), log: math(Math.log), exp: math(Math.exp),
  floor: math(Math.floor), ceil: math(Math.ceil), fabs: math(Math.abs),
  round: { args: ["float"], ret: "i32", us: 10, run: (_h, [x]) => Math.sign(n(x)) * Math.floor(Math.abs(n(x)) + 0.5) },
  pow: { args: ["float", "float"], ret: "float", us: 40, run: (_h, [a, b]) => Math.pow(n(a), n(b)) },
  F: { args: ["cstr"], ret: "cstr", run: (_h, [s]) => s },
};

/** What the ESP32's own software adds. */
export const ESP32_NATIVES: Record<string, Native> = {
  ledcAttach: { args: ["u8", "u32", "u8"], ret: "bool", us: 20, run: (h, [p, hz, bits]) => (h.esp32.ledcAttach(n(p), n(hz), n(bits)) ? 1 : 0) },
  ledcWrite: { args: ["u8", "u32"], ret: "bool", us: 5, run: (h, [p, d]) => (h.esp32.ledc(n(p), n(d)) < 0 ? 0 : 1) },
  ledcRead: { args: ["u8"], ret: "u32", us: 3, run: (h, [p]) => Math.max(0, h.esp32.ledc(n(p))) },
  ledcWriteTone: { args: ["u8", "u32"], ret: "u32", us: 10, run: (h, [p, hz]) => h.esp32.ledcTone(n(p), n(hz)) },
  ledcDetach: { args: ["u8"], ret: "bool", us: 5, run: (h, [p]) => (h.esp32.ledcDetach(n(p)) ? 1 : 0) },
  touchRead: { args: ["u8"], ret: "i32", us: 500, run: (h, [p]) => h.esp32.touch(n(p)) },
  analogReadMilliVolts: { args: ["u8"], ret: "u32", us: 60, run: (h, [p]) => h.esp32.millivolts(n(p)) },
  analogReadResolution: { args: ["u8"], ret: "void", run: (h, [b]) => h.esp32.resolution(n(b)) },
  analogSetAttenuation: { args: ["u8"], ret: "void", run: (h, [a]) => h.esp32.attenuate(null, n(a)) },
  analogSetPinAttenuation: { args: ["u8", "u8"], ret: "void", run: (h, [p, a]) => h.esp32.attenuate(n(p), n(a)) },
};

export const SERIAL: Record<string, Native> = {
  begin: { args: ["u32"], ret: "void", run: (h, [b]) => h.serialBegin(n(b)) },
  available: { args: [], ret: "i16", us: 2, run: (h) => h.serialAvailable() },
  read: { args: [], ret: "i16", us: 2, run: (h) => h.serialRead() },
  flush: { args: [], ret: "void", run: () => {} },
};

const s = (v: Value) => v as string;
/** String methods. The text is always the first argument. `mutates` stores the result back into the variable. */
export const STRING_METHODS: Record<string, Native & { mutates?: boolean }> = {
  length: { args: [], ret: "u16", run: (_h, [t]) => s(t).length },
  toInt: { args: [], ret: "i32", run: (_h, [t]) => parseInt(s(t), 10) || 0 },
  toFloat: { args: [], ret: "float", run: (_h, [t]) => parseFloat(s(t)) || 0 },
  charAt: { args: ["u16"], ret: "char", run: (_h, [t, i]) => s(t).charCodeAt(n(i)) || 0 },
  indexOf: { args: ["String"], ret: "i16", run: (_h, [t, x]) => s(t).indexOf(s(x)) },
  substring: { args: ["u16", "u16"], optional: 1, ret: "String", run: (_h, [t, a, b]) => s(t).substring(n(a), b === undefined ? undefined : n(b)) },
  equals: { args: ["String"], ret: "bool", run: (_h, [t, x]) => (t === x ? 1 : 0) },
  startsWith: { args: ["String"], ret: "bool", run: (_h, [t, x]) => (s(t).startsWith(s(x)) ? 1 : 0) },
  endsWith: { args: ["String"], ret: "bool", run: (_h, [t, x]) => (s(t).endsWith(s(x)) ? 1 : 0) },
  trim: { args: [], ret: "String", mutates: true, run: (_h, [t]) => s(t).trim() },
  toUpperCase: { args: [], ret: "String", mutates: true, run: (_h, [t]) => s(t).toUpperCase() },
  toLowerCase: { args: [], ret: "String", mutates: true, run: (_h, [t]) => s(t).toLowerCase() },
};

export const CONSTANTS: Record<string, { t: Scalar; v: number }> = {
  HIGH: { t: "i16", v: 1 }, LOW: { t: "i16", v: 0 }, true: { t: "bool", v: 1 }, false: { t: "bool", v: 0 },
  INPUT: { t: "i16", v: 0 }, OUTPUT: { t: "i16", v: 1 }, INPUT_PULLUP: { t: "i16", v: 2 }, LED_BUILTIN: { t: "i16", v: 13 },
  ...Object.fromEntries([0, 1, 2, 3, 4, 5, 6, 7].map((i) => [`A${i}`, { t: "i16" as const, v: 14 + i }])),
  HEX: { t: "i16", v: 16 }, DEC: { t: "i16", v: 10 }, OCT: { t: "i16", v: 8 }, BIN: { t: "i16", v: 2 }, PI: { t: "float", v: Math.fround(Math.PI) },
};
const numbered = (prefix: string, pins: number[]) => Object.fromEntries(pins.flatMap((v, i) => (v < 0 ? [] : [[`${prefix}${i}`, { t: "i16" as const, v }]])));
/** The names the DevKit V1 gives its pins, and a few of its own. */
export const ESP32_CONSTANTS: typeof CONSTANTS = {
  LED_BUILTIN: { t: "i16", v: 2 }, INPUT_PULLDOWN: { t: "i16", v: 3 },
  ...numbered("A", [36, -1, -1, 39, 32, 33, 34, 35, -1, -1, 4, 0, 2, 15, 13, 12, 14, 27, 25, 26]), ...numbered("T", [4, 0, 2, 15, 13, 12, 14, 27, 33, 32]),
  ...Object.fromEntries(Object.entries({ SDA: 21, SCL: 22, TX: 1, RX: 3, MOSI: 23, MISO: 19, SCK: 18, SS: 5, ADC_0db: 0, ADC_2_5db: 1, ADC_6db: 2, ADC_11db: 3 }).map(([k, v]) => [k, { t: "i16" as const, v }])),
};
