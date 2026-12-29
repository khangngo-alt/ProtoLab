import type { Scalar, Type } from "./cpp/parser";

export type Value = number | string | Value[];

/** Converts a number the way the 8-bit AVR compiler stores it. */
export function wrap(v: number, t: Scalar): number {
  switch (t) {
    case "bool": return v ? 1 : 0;
    case "char": case "i8": return (Math.trunc(v) << 24) >> 24;
    case "u8": return Math.trunc(v) & 255;
    case "i16": return (Math.trunc(v) << 16) >> 16;
    case "u16": return Math.trunc(v) & 65535;
    case "i32": return Math.trunc(v) | 0;
    case "u32": return Math.trunc(v) >>> 0;
    case "float": return Math.fround(v);
    default: return v;
  }
}

export function arith(op: string, a: number, b: number, t: Scalar): number {
  switch (op) {
    case "+": return wrap(a + b, t);
    case "-": return wrap(a - b, t);
    case "*": return t === "float" ? Math.fround(a * b) : wrap(Math.imul(a, b), t);
    case "/": return wrap(a / b, t);
    case "%": return wrap(a % b, t);
    case "&": return wrap(a & b, t);
    case "|": return wrap(a | b, t);
    case "^": return wrap(a ^ b, t);
    case "<<": return wrap(a << b, t);
    case ">>": return wrap(t === "u32" ? a >>> b : a >> b, t);
    case "==": return a === b ? 1 : 0;
    case "!=": return a !== b ? 1 : 0;
    case "<": return a < b ? 1 : 0;
    case ">": return a > b ? 1 : 0;
    case "<=": return a <= b ? 1 : 0;
    case ">=": return a >= b ? 1 : 0;
  }
  throw new Error(`bad operator ${op}`);
}

/** Text form used by Serial.print and String(). `format` is a base for whole numbers or a decimal count for floats. */
export function toText(v: Value, t: Scalar, format?: number): string {
  if (typeof v === "string") return v;
  const n = v as number;
  if (t === "char" && format === undefined) return String.fromCharCode(n & 255);
  if (t === "float") return Number.isFinite(n) ? n.toFixed(Math.min(20, Math.max(0, format ?? 2))) : Number.isNaN(n) ? "nan" : "inf";
  if (format === undefined || format === 10) return String(n);
  return (n >>> 0).toString(Math.min(36, Math.max(2, format))).toUpperCase();
}

export const zero = (t: Type): Value => (typeof t === "object" ? Array.from({ length: t.len ?? 0 }, () => zero(t.of)) : t === "sensors_event_t" ? [0, 0, 0] : t === "String" || t === "cstr" ? "" : 0);
export const sizeOf = (t: Type): number =>
  typeof t === "object" ? (t.len ?? 0) * sizeOf(t.of) : { void: 1, bool: 1, char: 1, i8: 1, u8: 1, i16: 2, u16: 2, i32: 4, u32: 4, float: 4, String: 6, cstr: 2, Servo: 3, DHT: 28, LiquidCrystal: 24, LiquidCrystal_I2C: 14, Adafruit_SSD1306: 70, Adafruit_MPU6050: 20, TwoWire: 12, sensors_event_t: 36 }[t];
