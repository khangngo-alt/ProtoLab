import { flt, isNumber, Native, raise, real, aType, type V } from "./objects";
import { need } from "./builtins";

const domain = (): never => raise("ValueError", "math domain error", "There is no answer for this number, such as the square root of a negative one");
const one = (name: string, f: (x: number) => number): V => new Native(name, (args) => { need(name, args, 1); const v = f(real(args[0], `what math.${name}() is given`)); return Number.isNaN(v) && !Number.isNaN(real(args[0])) ? domain() : flt(v); }, 8);
const whole = (name: string, f: (x: number) => number): V => new Native(name, (args) => { need(name, args, 1); return f(real(args[0], `what math.${name}() is given`)) || 0; }, 4);
const two = (name: string, f: (a: number, b: number) => number): V => new Native(name, (args) => { need(name, args, 2); return flt(f(real(args[0]), real(args[1]))); }, 10);
const is = (name: string, f: (x: number) => boolean): V => new Native(name, ([v]) => (isNumber(v ?? null) ? f(real(v)) : raise("TypeError", "can't convert to float", `math.${name}() needs a number, not ${aType(v ?? null)}`)));

export const mathItems = (): Record<string, V> => ({
  pi: flt(Math.PI), e: flt(Math.E), inf: flt(Infinity), nan: flt(NaN),
  sqrt: one("sqrt", Math.sqrt), sin: one("sin", Math.sin), cos: one("cos", Math.cos), tan: one("tan", Math.tan), asin: one("asin", Math.asin), acos: one("acos", Math.acos), atan: one("atan", Math.atan), exp: one("exp", Math.exp),
  sinh: one("sinh", Math.sinh), cosh: one("cosh", Math.cosh), tanh: one("tanh", Math.tanh),
  fabs: one("fabs", Math.abs), degrees: one("degrees", (x) => (x * 180) / Math.PI), radians: one("radians", (x) => (x * Math.PI) / 180), log10: one("log10", (x) => (x > 0 ? Math.log10(x) : NaN)), log2: one("log2", (x) => (x > 0 ? Math.log2(x) : NaN)),
  log: new Native("log", (args) => { need("log", args, 1, 2); const x = real(args[0]), base = args.length > 1 ? real(args[1]) : Math.E; if (x <= 0 || base <= 0) domain(); return flt(args.length > 1 ? Math.log(x) / Math.log(base) : Math.log(x)); }, 8),
  floor: whole("floor", Math.floor), ceil: whole("ceil", Math.ceil), trunc: whole("trunc", Math.trunc),
  pow: two("pow", Math.pow), atan2: two("atan2", Math.atan2), fmod: two("fmod", (a, b) => a % b), copysign: two("copysign", (a, b) => Math.abs(a) * (b < 0 || Object.is(b, -0) ? -1 : 1)),
  isnan: is("isnan", Number.isNaN), isinf: is("isinf", (x) => Math.abs(x) === Infinity), isfinite: is("isfinite", Number.isFinite),
});
