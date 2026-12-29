import type { Code } from "./compile";

/** Every Python value. Whole numbers are plain numbers, or bigint once they are too large to be exact. `null` is None. */
export type V = null | boolean | number | bigint | string | Float | Obj;

/** A Pico's chip keeps about 7 digits of a decimal number. Tests against ordinary Python switch to 15. */
export const digits = { single: true };
export class Float { constructor(readonly v: number) {} }
export const flt = (v: number) => new Float(digits.single ? Math.fround(v) : v);

export abstract class Obj {}
export class List extends Obj { constructor(public items: V[]) { super(); } }
export class Tuple extends Obj { constructor(readonly items: V[]) { super(); } }
export class Bytes extends Obj { constructor(public data: number[], readonly fixed: boolean) { super(); } }
export class Range extends Obj {
  constructor(readonly from: number, readonly to: number, readonly step: number) { super(); }
  get length() { return Math.max(0, Math.ceil((this.to - this.from) / this.step)); }
}
export class Slice extends Obj { constructor(readonly from: V, readonly to: V, readonly step: V) { super(); } }
export class Dict extends Obj {
  readonly map = new Map<unknown, [V, V]>();
  static of(o: Record<string, V>) { const d = new Dict(); for (const k in o) d.set(k, o[k]); return d; }
  get(k: V): V | undefined { return this.map.get(keyOf(k))?.[1]; }
  set(k: V, v: V) { const key = keyOf(k), was = this.map.get(key); if (was) was[1] = v; else this.map.set(key, [k, v]); }
  has(k: V) { return this.map.has(keyOf(k)); }
  delete(k: V) { return this.map.delete(keyOf(k)); }
}
export class PySet extends Obj {
  readonly map = new Map<unknown, V>();
  constructor(items: Iterable<V> = []) { super(); for (const x of items) this.add(x); }
  add(v: V) { const k = keyOf(v); if (!this.map.has(k)) this.map.set(k, v); }
  has(v: V) { return this.map.has(keyOf(v)); }
  delete(v: V) { return this.map.delete(keyOf(v)); }
}
/** Anything a loop is part way through. */
export class Iter extends Obj { constructor(readonly next: () => V | undefined) { super(); } }

export interface Cell { v: V | undefined }
export class Func extends Obj {
  /** The class it was written in, for super(). */
  owner: Class | null = null;
  constructor(readonly name: string, readonly code: Code, readonly defaults: (V | undefined)[], readonly cells: Cell[]) { super(); }
}
/** What a built-in gets to work with. */
export interface Caller {
  /** Runs a Python function to its end, for built-ins such as sorted(key=...). */
  call(fn: V, args: V[], names?: Record<string, V>): V;
  /** The function that is running now. */
  readonly here: { fn: Func; self: V | undefined } | null;
  line: number;
}
export type Run = (args: V[], names: Record<string, V>, vm: Caller) => V;
export class Native extends Obj { constructor(readonly name: string, readonly run: Run, /** Extra microseconds. */ readonly us = 0) { super(); } }
export type Method = (self: never, args: V[], names: Record<string, V>, vm: Caller) => V;
export class Bound extends Obj { constructor(readonly self: V, readonly fn: Func | Native | Method, readonly name: string) { super(); } }
export class Module extends Obj { constructor(readonly name: string, readonly items: Record<string, V>, /** What to say about things the real library has and this one doesn't. */ readonly absent: Record<string, string> = {}) { super(); } }

/** A class, whether the student's own or a built-in one. */
export class Class extends Obj {
  readonly order: Class[];
  constructor(readonly name: string, readonly bases: Class[], readonly items: Map<string, V>, /** How a built-in type is made and recognised. */ readonly native?: { make?: Run; is?: (v: V) => boolean; methods?: Record<string, Method>; get?: (self: never, name: string) => V | undefined; set?: (self: never, name: string, v: V) => boolean; call?: Method }) {
    super();
    const seen: Class[] = [this];
    // A shared base comes after everything built on it.
    for (const b of bases) for (const c of b.order) { const i = seen.indexOf(c); if (i > 0) seen.splice(i, 1); seen.push(c); }
    this.order = seen;
  }
  find(name: string): V | undefined { for (const c of this.order) { const v = c.items.get(name); if (v !== undefined) return v; } return undefined; }
  extends(c: Class) { return this.order.includes(c); }
}
export class Instance extends Obj { readonly items = new Map<string, V>(); constructor(readonly cls: Class) { super(); } }
/** Something from a library, such as a Pin. */
export abstract class Thing extends Obj { abstract readonly cls: Class; repr(): string { return `<${this.cls.name}>`; } }
export class Super extends Obj { constructor(readonly self: V, readonly after: Class) { super(); } }

/** An error a program can catch. `hint` is for the student and isn't part of the error's own text. */
export class PyError extends Error { line = 0; constructor(readonly value: Instance, readonly hint?: string) { super("PyError"); } }

const base = new Class("BaseException", [], new Map()), kinds: Record<string, Class> = { BaseException: base };
for (const [name, on] of Object.entries({
  Exception: "BaseException", KeyboardInterrupt: "BaseException", SystemExit: "BaseException", ArithmeticError: "Exception", ZeroDivisionError: "ArithmeticError", OverflowError: "ArithmeticError", AssertionError: "Exception", AttributeError: "Exception",
  EOFError: "Exception", ImportError: "Exception", LookupError: "Exception", IndexError: "LookupError", KeyError: "LookupError", MemoryError: "Exception", NameError: "Exception", OSError: "Exception", RuntimeError: "Exception", NotImplementedError: "RuntimeError",
  StopIteration: "Exception", SyntaxError: "Exception", TypeError: "Exception", ValueError: "Exception",
})) kinds[name] = new Class(name, [kinds[on]], new Map());
export const ERRORS = kinds;
export function makeError(cls: Class, args: V[]): Instance { const e = new Instance(cls); e.items.set("args", new Tuple(args)); return e; }
/** Stops with a Python error. */
export function raise(kind: string, text: V, hint?: string): never { throw new PyError(makeError(kinds[kind], text === "" ? [] : [text]), hint); }

// ---- types ----

export const isInt = (v: V): v is number | bigint => typeof v === "number" || typeof v === "bigint";
export const isNumber = (v: V) => isInt(v) || typeof v === "boolean" || v instanceof Float;
export function typeName(v: V): string {
  if (v === null) return "NoneType";
  switch (typeof v) { case "boolean": return "bool"; case "number": case "bigint": return "int"; case "string": return "str"; }
  if (v instanceof Float) return "float"; if (v instanceof List) return "list"; if (v instanceof Tuple) return "tuple"; if (v instanceof Dict) return "dict"; if (v instanceof PySet) return "set";
  if (v instanceof Bytes) return v.fixed ? "bytes" : "bytearray"; if (v instanceof Range) return "range"; if (v instanceof Slice) return "slice"; if (v instanceof Instance || v instanceof Thing) return v.cls.name;
  if (v instanceof Func || v instanceof Native) return "function"; if (v instanceof Bound) return "bound_method"; if (v instanceof Module) return "module"; if (v instanceof Class) return "type";
  return "iterator";
}
/** "a list", "an int" */
export const aType = (v: V) => { const n = typeName(v); return v === null ? "None" : `${/^[aeiou]/i.test(n) ? "an" : "a"} ${n}`; };

/** What a dictionary files a key under. Equal keys share one, whatever their type. */
function keyOf(v: V): unknown {
  if (typeof v === "string" || typeof v === "number") return v;
  if (typeof v === "boolean") return v ? 1 : 0;
  if (v instanceof Float) return Number.isInteger(v.v) ? v.v : `\0f${v.v}`;
  if (typeof v === "bigint") return `\0b${v}`;
  if (v instanceof Tuple) return `\0t${v.items.map((x) => { const k = keyOf(x); return typeof k === "object" && k !== null ? `#${identity(k)}` : `${typeof k}:${String(k).length}:${String(k)}`; }).join(",")}`;
  if (v instanceof Bytes && v.fixed) return `\0y${v.data.join()}`;
  if (v instanceof List || v instanceof Dict || v instanceof PySet || v instanceof Bytes) raise("TypeError", `unhashable type: '${typeName(v)}'`, `${v instanceof List ? "A list" : `A ${typeName(v)}`} can change, so it can't be a key. Use a tuple instead: (1, 2)`);
  return v;
}
const ids = new WeakMap<object, number>();
let count = 0x20000000;
export const identity = (o: object) => ids.get(o) ?? (ids.set(o, (count += 16)), count);

// ---- numbers ----

const small = (v: bigint): number | bigint => (v >= -9007199254740991n && v <= 9007199254740991n ? Number(v) : v);
export const num = (v: V): number => (v instanceof Float ? v.v : Number(v));
const whole = (v: V): number | bigint => (typeof v === "boolean" ? Number(v) : (v as number | bigint));
/** The whole number in `v`, for places that need one. */
export function int(v: V, what = "this"): number {
  if (typeof v === "number") return v;
  if (typeof v === "boolean" || typeof v === "bigint") return Number(v);
  if (v instanceof Float) raise("TypeError", "can't convert float to int", `${what[0].toUpperCase()}${what.slice(1)} has to be a whole number, and ${repr(v)} isn't one. int(...) makes it whole.`);
  return raise("TypeError", `can't convert ${typeName(v)} to int`, `${what[0].toUpperCase()}${what.slice(1)} has to be a whole number, not ${aType(v)}`);
}
/** Whole or decimal. */
export function real(v: V, what = "this"): number {
  if (isNumber(v)) return num(v);
  return raise("TypeError", `can't convert ${typeName(v)} to float`, `${what[0].toUpperCase()}${what.slice(1)} has to be a number, not ${aType(v)}`);
}
const SYMBOL_HINT: Record<string, string> = { "+": "add", "-": "subtract", "*": "multiply", "/": "divide", "//": "divide", "%": "divide", "**": "raise" };
const DIVIDE = () => raise("ZeroDivisionError", "divide by zero", "This divides by zero");

function ints(op: string, x: number | bigint, y: number | bigint): V | undefined {
  if (typeof x === "number" && typeof y === "number") {
    let r = NaN;
    switch (op) {
      case "+": r = x + y; break;
      case "-": r = x - y; break;
      case "*": r = x * y; break;
      case "//": if (!y) DIVIDE(); r = Math.floor(x / y); if (Math.abs(x) > 2 ** 50) r = NaN; break;
      case "%": if (!y) DIVIDE(); r = x % y; if (r && r < 0 !== y < 0) r += y; break;
      case "&": if ((x | 0) === x && (y | 0) === y) r = x & y; break;
      case "|": if ((x | 0) === x && (y | 0) === y) r = x | y; break;
      case "^": if ((x | 0) === x && (y | 0) === y) r = x ^ y; break;
      case "<<": if (y >= 0 && y < 53) r = x * 2 ** y; break;
      case ">>": if (y >= 0) r = Math.floor(x / 2 ** y); break;
    }
    if (Number.isSafeInteger(r)) return r === 0 ? 0 : r;
  }
  if (op === "/") { if (!Number(y)) DIVIDE(); return flt(Number(x) / Number(y)); }
  const a = BigInt(x), b = BigInt(y);
  switch (op) {
    case "+": return small(a + b);
    case "-": return small(a - b);
    case "*": return small(a * b);
    case "//": case "%": {
      if (!b) DIVIDE();
      let q = a / b, r = a % b;
      if (r && r < 0n !== b < 0n) { q -= 1n; r += b; }
      return small(op === "%" ? r : q);
    }
    case "**": {
      if (b < 0n) { if (!a) DIVIDE(); return flt(Number(a) ** Number(b)); }
      if (b * BigInt(a.toString(2).length) > 40_000n) raise("MemoryError", "", "That number is too large to fit in the board's memory");
      return small(a ** b);
    }
    case "&": return small(a & b);
    case "|": return small(a | b);
    case "^": return small(a ^ b);
    case "<<": case ">>":
      if (b < 0n) raise("ValueError", "negative shift count", "A shift can't be by a negative number");
      if (op === "<<" && b > 40_000n) raise("MemoryError", "", "That number is too large to fit in the board's memory");
      return small(op === "<<" ? a << b : a >> b);
  }
  return undefined;
}
function floats(op: string, x: number, y: number): V | undefined {
  switch (op) {
    case "+": return flt(x + y);
    case "-": return flt(x - y);
    case "*": return flt(x * y);
    case "/": if (!y) DIVIDE(); return flt(x / y);
    case "//": if (!y) DIVIDE(); return flt(Math.floor(x / y));
    case "%": { if (!y) DIVIDE(); let r = x % y; if (r && r < 0 !== y < 0) r += y; return flt(r); }
    case "**": if (!x && y < 0) DIVIDE(); if (x < 0 && !Number.isInteger(y)) raise("ValueError", "complex values not supported", "A negative number can't be raised to a fraction"); return flt(x ** y);
  }
  return undefined;
}
const times = (n: V, length: number) => { const k = Math.max(0, int(n)); if (k * length > 200_000) raise("MemoryError", "memory allocation failed", "That is more than the board's memory can hold"); return k; };

const DUNDER: Record<string, string> = { "+": "add", "-": "sub", "*": "mul", "/": "truediv", "//": "floordiv", "%": "mod", "**": "pow", "&": "and", "|": "or", "^": "xor", "<<": "lshift", ">>": "rshift" };
/** `a op b`. `into` is for += and its kin, which change a list instead of making a new one. */
export function binary(op: string, a: V, b: V, vm: Caller, into = false): V {
  if (typeof a === "number" && typeof b === "number") { const r = ints(op, a, b); if (r !== undefined) return r; }
  if (isNumber(a) && isNumber(b)) {
    const r = a instanceof Float || b instanceof Float ? floats(op, num(a), num(b)) : typeof a === "boolean" && typeof b === "boolean" && "&|^".includes(op) ? Boolean(ints(op, Number(a), Number(b))) : ints(op, whole(a), whole(b));
    if (r !== undefined) return r;
  }
  if (typeof a === "string") {
    if (op === "+" && typeof b === "string") return a + b;
    if (op === "*" && (isInt(b) || typeof b === "boolean")) return a.repeat(times(b, a.length));
    if (op === "%") return percent(a, b, vm);
  }
  if (typeof b === "string" && op === "*" && isInt(a)) return b.repeat(times(a, b.length));
  if (a instanceof List) {
    if (op === "+" && b instanceof List) { if (into) { a.items.push(...b.items); return a; } return new List([...a.items, ...b.items]); }
    if (op === "+" && into) { a.items.push(...listOf(b, vm)); return a; }
    if (op === "*" && isInt(b)) return new List(Array.from({ length: times(b, a.items.length) }, () => a.items).flat());
  }
  if (a instanceof Tuple) {
    if (op === "+" && b instanceof Tuple) return new Tuple([...a.items, ...b.items]);
    if (op === "*" && isInt(b)) return new Tuple(Array.from({ length: times(b, a.items.length) }, () => a.items).flat());
  }
  if (a instanceof Bytes) {
    if (op === "+" && b instanceof Bytes) return new Bytes([...a.data, ...b.data], a.fixed);
    if (op === "*" && isInt(b)) return new Bytes(Array.from({ length: times(b, a.data.length) }, () => a.data).flat(), a.fixed);
  }
  if (isInt(a) && op === "*" && (b instanceof List || b instanceof Tuple || b instanceof Bytes)) return binary("*", b, a, vm);
  if (a instanceof PySet && b instanceof PySet) switch (op) {
    case "|": return new PySet([...a.map.values(), ...b.map.values()]);
    case "&": return new PySet([...a.map.values()].filter((x) => b.has(x)));
    case "-": return new PySet([...a.map.values()].filter((x) => !b.has(x)));
    case "^": return new PySet([...[...a.map.values()].filter((x) => !b.has(x)), ...[...b.map.values()].filter((x) => !a.has(x))]);
  }
  const name = DUNDER[op];
  if (a instanceof Instance) { const f = (into && a.cls.find(`__i${name}__`)) || a.cls.find(`__${name}__`); if (f) return vm.call(f, [a, b]); }
  if (b instanceof Instance) { const f = b.cls.find(`__r${name}__`); if (f) return vm.call(f, [b, a]); }
  const text = typeof a === "string" ? b : a, mixed = op === "+" && (typeof a === "string") !== (typeof b === "string");
  return raise("TypeError", `unsupported types for __${name}__: '${typeName(a)}', '${typeName(b)}'`, mixed && isNumber(text) ? `Text and a number can't be joined with +. Turn the number into text first: str(...), or use print(a, b).`
    : a === null || b === null ? `One side of this ${op} is None, which means "nothing". A function without a return gives None.` : `Python can't ${SYMBOL_HINT[op] ?? "combine"} ${aType(a)} and ${aType(b)}`);
}
export function unary(op: string, a: V, vm: Caller): V {
  if (op === "not") return !truth(a, vm);
  if (a instanceof Float) { if (op === "-") return new Float(-a.v); if (op === "+") return a; }
  else if (isInt(a) || typeof a === "boolean") { const n = whole(a); return op === "-" ? (n === 0 ? 0 : -n) : op === "+" ? n : small(-BigInt(n) - 1n); }
  if (a instanceof Instance) { const f = a.cls.find(op === "-" ? "__neg__" : op === "+" ? "__pos__" : "__invert__"); if (f) return vm.call(f, [a]); }
  return raise("TypeError", `unsupported type for ${op === "-" ? "__neg__" : op === "+" ? "__pos__" : "__invert__"}: '${typeName(a)}'`, `Python can't put ${op} in front of ${aType(a)}`);
}

export function truth(v: V, vm: Caller): boolean {
  if (typeof v === "boolean") return v;
  if (v === null) return false;
  if (typeof v === "number" || typeof v === "bigint" || typeof v === "string") return !!v;
  if (v instanceof Float) return v.v !== 0;
  if (v instanceof List || v instanceof Tuple) return v.items.length > 0;
  if (v instanceof Dict || v instanceof PySet) return v.map.size > 0;
  if (v instanceof Bytes) return v.data.length > 0;
  if (v instanceof Range) return v.length > 0;
  if (v instanceof Instance) { const f = v.cls.find("__bool__") ?? v.cls.find("__len__"); if (f) return truth(vm.call(f, [v]), vm); }
  return true;
}

export function equal(a: V, b: V, vm: Caller): boolean {
  if (a === b) return true;
  if (isNumber(a) && isNumber(b)) return a instanceof Float || b instanceof Float ? num(a) === num(b) : BigInt(whole(a)) === BigInt(whole(b));
  if ((a instanceof List && b instanceof List) || (a instanceof Tuple && b instanceof Tuple)) return a.items.length === b.items.length && a.items.every((x, i) => equal(x, b.items[i], vm));
  if (a instanceof Bytes && b instanceof Bytes) return a.data.length === b.data.length && a.data.every((x, i) => x === b.data[i]);
  if (a instanceof Dict && b instanceof Dict) return a.map.size === b.map.size && [...a.map].every(([k, [, v]]) => { const o = b.map.get(k); return !!o && equal(v, o[1], vm); });
  if (a instanceof PySet && b instanceof PySet) return a.map.size === b.map.size && [...a.map.keys()].every((k) => b.map.has(k));
  if (a instanceof Range && b instanceof Range) return a.length === b.length && (!a.length || (a.from === b.from && (a.length === 1 || a.step === b.step)));
  for (const [x, y] of [[a, b], [b, a]]) if (x instanceof Instance) { const f = x.cls.find("__eq__"); if (f) return truth(vm.call(f, [x, y]), vm); }
  return false;
}
const FLIP: Record<string, string> = { "<": ">", ">": "<", "<=": ">=", ">=": "<=" }, ORDER: Record<string, string> = { "<": "__lt__", ">": "__gt__", "<=": "__le__", ">=": "__ge__" };
function less(op: string, c: number) { return op === "<" ? c < 0 : op === ">" ? c > 0 : op === "<=" ? c <= 0 : c >= 0; }
export function compare(op: string, a: V, b: V, vm: Caller): boolean {
  switch (op) {
    case "==": return equal(a, b, vm);
    case "!=": return !equal(a, b, vm);
    case "is": return a === b || (a instanceof Float && b instanceof Float && a.v === b.v);
    case "is not": return !compare("is", a, b, vm);
    case "in": return within(a, b, vm);
    case "not in": return !within(a, b, vm);
  }
  if (typeof a === "number" && typeof b === "number") return less(op, a - b);
  if (isNumber(a) && isNumber(b)) { const x = a instanceof Float ? a.v : whole(a), y = b instanceof Float ? b.v : whole(b); return op === "<" ? x < y : op === ">" ? x > y : op === "<=" ? x <= y : x >= y; }
  if (typeof a === "string" && typeof b === "string") return less(op, a < b ? -1 : a > b ? 1 : 0);
  if (a instanceof Bytes && b instanceof Bytes) a = new List(a.data), b = new List(b.data);
  if ((a instanceof List && b instanceof List) || (a instanceof Tuple && b instanceof Tuple)) {
    const i = a.items.findIndex((x, k) => k >= b.items.length || !equal(x, b.items[k], vm));
    return i < 0 || i >= b.items.length ? less(op, a.items.length - b.items.length) : compare(op, a.items[i], b.items[i], vm);
  }
  if (a instanceof PySet && b instanceof PySet) { const [x, y] = op[0] === "<" ? [a, b] : [b, a]; return [...x.map.keys()].every((k) => y.map.has(k)) && (op.length > 1 || x.map.size < y.map.size); }
  if (a instanceof Instance) { const f = a.cls.find(ORDER[op]); if (f) return truth(vm.call(f, [a, b]), vm); }
  if (b instanceof Instance) { const f = b.cls.find(ORDER[FLIP[op]]); if (f) return truth(vm.call(f, [b, a]), vm); }
  return raise("TypeError", `unsupported types for ${ORDER[op]}: '${typeName(a)}', '${typeName(b)}'`, `Python can't tell whether ${aType(a)} is larger or smaller than ${aType(b)}${(typeof a === "string" && isNumber(b)) || (typeof b === "string" && isNumber(a)) ? ". int(...) turns text into a number." : ""}`);
}
function within(x: V, box: V, vm: Caller): boolean {
  if (typeof box === "string") { if (typeof x !== "string") raise("TypeError", `can't convert '${typeName(x)}' object to str implicitly`, `Only text can be found inside text, not ${aType(x)}`); return box.includes(x as string); }
  if (box instanceof Dict || box instanceof PySet) return box.has(x);
  if (box instanceof Range && isInt(x)) { const n = Number(x); return box.step > 0 ? n >= box.from && n < box.to && (n - box.from) % box.step === 0 : n <= box.from && n > box.to && (box.from - n) % -box.step === 0; }
  if (box instanceof Instance) { const f = box.cls.find("__contains__"); if (f) return truth(vm.call(f, [box, x]), vm); }
  const it = iterate(box, vm);
  for (let v = it.next(); v !== undefined; v = it.next()) if (equal(v, x, vm)) return true;
  return false;
}

// ---- collections ----

/** Text as Python counts it, so an emoji is one letter. */
export const letters = (s: string): string | string[] => (/[\ud800-\udfff]/.test(s) ? [...s] : s);
export function iterate(v: V, vm: Caller): Iter {
  let i = 0;
  if (v instanceof Iter) return v;
  if (v instanceof List || v instanceof Tuple) return new Iter(() => (i < v.items.length ? v.items[i++] : undefined));
  if (v instanceof Range) { const n = v.length; return new Iter(() => (i < n ? v.from + v.step * i++ : undefined)); }
  if (typeof v === "string") { const s = letters(v); return new Iter(() => s[i++]); }
  if (v instanceof Bytes) return new Iter(() => (i < v.data.length ? v.data[i++] : undefined));
  if (v instanceof Dict) { const it = v.map.values(); return new Iter(() => { const x = it.next(); return x.done ? undefined : x.value[0]; }); }
  if (v instanceof PySet) { const it = v.map.values(); return new Iter(() => { const x = it.next(); return x.done ? undefined : x.value; }); }
  if (v instanceof Instance) {
    const f = v.cls.find("__iter__");
    if (f) {
      const it = vm.call(f, [v]);
      if (!(it instanceof Instance)) return iterate(it, vm);
      const next = it.cls.find("__next__");
      if (next) return new Iter(() => { try { return vm.call(next, [it]); } catch (e) { if (e instanceof PyError && e.value.cls.extends(ERRORS.StopIteration)) return undefined; throw e; } });
    }
    const get = v.cls.find("__getitem__");
    if (get) return new Iter(() => { try { return vm.call(get, [v, i++]); } catch (e) { if (e instanceof PyError && e.value.cls.extends(ERRORS.IndexError)) return undefined; throw e; } });
  }
  return raise("TypeError", `'${typeName(v)}' object isn't iterable`, `A loop needs several things to go through, and this is ${aType(v)}${isInt(v) ? `. To count, use range(${v}).` : ""}`);
}
export function listOf(v: V, vm: Caller): V[] {
  if (v instanceof List || v instanceof Tuple) return [...v.items];
  const it = iterate(v, vm), out: V[] = [];
  for (let x = it.next(); x !== undefined; x = it.next()) { out.push(x); if (out.length > 200_000) raise("MemoryError", "memory allocation failed", "That is more than the board's memory can hold"); }
  return out;
}
export function size(v: V, vm: Caller): number {
  if (typeof v === "string") return letters(v).length;
  if (v instanceof List || v instanceof Tuple) return v.items.length;
  if (v instanceof Dict || v instanceof PySet) return v.map.size;
  if (v instanceof Bytes) return v.data.length;
  if (v instanceof Range) return v.length;
  if (v instanceof Instance) { const f = v.cls.find("__len__"); if (f) return int(vm.call(f, [v])); }
  return raise("TypeError", `object of type '${typeName(v)}' has no len()`, `len() counts what is inside something, and ${aType(v)} has nothing inside it to count`);
}
/** The places a slice picks out of `length` items. */
function places(s: Slice, length: number): number[] {
  const step = s.step === null ? 1 : int(s.step, "the step"), clip = (v: V, or: number) => { if (v === null) return or; let n = int(v, "a slice's end"); if (n < 0) n += length; return step > 0 ? Math.min(length, Math.max(0, n)) : Math.min(length - 1, Math.max(-1, n)); };
  if (!step) raise("ValueError", "slice step can't be zero", "The step of a slice can't be 0");
  const from = clip(s.from, step > 0 ? 0 : length - 1), to = clip(s.to, step > 0 ? length : -1), out: number[] = [];
  for (let i = from; step > 0 ? i < to : i > to; i += step) out.push(i);
  return out;
}
function spot(at: V, length: number, what: string): number {
  const n = int(at, "a position"), i = n < 0 ? n + length : n;
  if (i < 0 || i >= length) raise("IndexError", `${what} index out of range`, `Position ${n} is outside this ${what === "str" ? "text" : what}. It has ${length} item${length === 1 ? "" : "s"}${length ? `, numbered 0 to ${length - 1}` : ""}.`);
  return i;
}
export function getItem(of: V, at: V, vm: Caller): V {
  if (of instanceof List || of instanceof Tuple) {
    if (at instanceof Slice) { const got = places(at, of.items.length).map((i) => of.items[i]); return of instanceof List ? new List(got) : new Tuple(got); }
    return of.items[spot(at, of.items.length, of instanceof List ? "list" : "tuple")];
  }
  if (of instanceof Dict) { const v = of.get(at); if (v === undefined) raise("KeyError", at, `There is no ${repr(at, vm)} in this dictionary${of.map.size && of.map.size < 9 ? `. It has ${[...of.map.values()].map(([k]) => repr(k, vm)).join(", ")}.` : ""}`); return v!; }
  if (typeof of === "string") { const s = letters(of); return at instanceof Slice ? places(at, s.length).map((i) => s[i]).join("") : s[spot(at, s.length, "str")]; }
  if (of instanceof Bytes) return at instanceof Slice ? new Bytes(places(at, of.data.length).map((i) => of.data[i]), of.fixed) : of.data[spot(at, of.data.length, "bytes")];
  if (of instanceof Range) { if (at instanceof Slice) return new List(places(at, of.length).map((i) => of.from + of.step * i)); return of.from + of.step * spot(at, of.length, "range"); }
  if (of instanceof Instance) { const f = of.cls.find("__getitem__"); if (f) return vm.call(f, [of, at]); }
  return raise("TypeError", `'${typeName(of)}' object isn't subscriptable`, `[ ] picks one thing out of several, and ${aType(of)} isn't several things${of instanceof Func || of instanceof Native || of instanceof Bound ? ". To run a function, use ( )." : ""}`);
}
export function setItem(of: V, at: V, v: V, vm: Caller): void {
  if (of instanceof List) {
    if (!(at instanceof Slice)) { of.items[spot(at, of.items.length, "list")] = v; return; }
    const where = places(at, of.items.length), fresh = listOf(v, vm);
    if (at.step === null || at.step === 1) of.items.splice(where[0] ?? Math.min(of.items.length, Math.max(0, at.from === null ? 0 : int(at.from) + (int(at.from) < 0 ? of.items.length : 0))), where.length, ...fresh);
    else { if (where.length !== fresh.length) raise("ValueError", "slice assignment needs the same length", "This slice and what goes into it have different lengths"); where.forEach((i, k) => { of.items[i] = fresh[k]; }); }
    return;
  }
  if (of instanceof Dict) { of.set(at, v); return; }
  if (of instanceof Bytes && !of.fixed) { if (at instanceof Slice) { const w = places(at, of.data.length); of.data.splice(w[0] ?? 0, w.length, ...bytesFrom(v, vm)); } else of.data[spot(at, of.data.length, "bytearray")] = int(v) & 255; return; }
  if (of instanceof Instance) { const f = of.cls.find("__setitem__"); if (f) { vm.call(f, [of, at, v]); return; } }
  raise("TypeError", `'${typeName(of)}' object doesn't support item assignment`, of instanceof Tuple ? "A tuple can't be changed after it's made. Use a list, with [ ], when you need to change it." : typeof of === "string" ? "Text can't be changed one letter at a time. Make a new text instead." : `[ ] = only works on lists and dictionaries, not on ${aType(of)}`);
}
export function delItem(of: V, at: V, vm: Caller): void {
  if (of instanceof List) { if (at instanceof Slice) { const gone = new Set(places(at, of.items.length)); of.items = of.items.filter((_, i) => !gone.has(i)); } else of.items.splice(spot(at, of.items.length, "list"), 1); return; }
  if (of instanceof Dict) { if (!of.delete(at)) raise("KeyError", at, `There is no ${repr(at, vm)} in this dictionary`); return; }
  if (of instanceof Instance) { const f = of.cls.find("__delitem__"); if (f) { vm.call(f, [of, at]); return; } }
  raise("TypeError", `'${typeName(of)}' object doesn't support item deletion`, `Nothing can be deleted out of ${aType(of)}`);
}
export function bytesFrom(v: V, vm: Caller): number[] {
  if (v instanceof Bytes) return v.data;
  if (typeof v === "string") return [...new TextEncoder().encode(v)];
  return listOf(v, vm).map((x) => { const n = int(x, "a byte"); if (n < 0 || n > 255) raise("ValueError", "bytes value out of range", `A byte holds 0 to 255, and ${n} doesn't fit`); return n; });
}

// ---- text ----

/** Digits after the point, rounded the way Python does it: exact halves go to the even side. */
export function fixed(v: number, places: number): string {
  if (Math.abs(v) >= 1e21) return BigInt(v).toString() + (places ? `.${"0".repeat(places)}` : "");
  const long = Math.abs(v).toFixed(Math.min(100, places + 30)), cut = long.length - Math.min(100, places + 30) + places, kept = places ? long.slice(0, cut) : long.slice(0, cut - 1), rest = long.slice(cut);
  const half = /^50*$/.test(rest), up = half ? Number(kept.at(-1)) % 2 === 1 : rest[0] >= "5";
  let out = kept;
  if (up) { const n = (BigInt(kept.replace(".", "")) + 1n).toString().padStart(places + 1, "0"); out = places ? `${n.slice(0, -places)}.${n.slice(-places)}` : n; }
  return (v < 0 || Object.is(v, -0) ? "-" : "") + out;
}
const special = (v: number) => (Number.isNaN(v) ? "nan" : v === Infinity ? "inf" : v === -Infinity ? "-inf" : null);
const power = (e: string) => e.replace(/e([+-])(\d)$/, "e$10$2");
function general(v: number, precision: number, keep = false): string {
  if (!v) return Object.is(v, -0) ? "-0" : "0";
  const p = Math.max(1, precision), e = Number(v.toExponential(p - 1).split("e")[1]);
  const s = e < -4 || e >= p ? v.toExponential(p - 1) : fixed(v, p - 1 - e);
  const [m, x] = s.split("e"), trimmed = !keep && m.includes(".") ? m.replace(/\.?0+$/, "") : m;
  return x === undefined ? trimmed : power(`${trimmed}e${x}`);
}
export function floatText(v: number): string {
  const s = special(v);
  if (s) return s;
  let t: string;
  if (digits.single) t = general(v, 7);
  else { const e = v ? Math.floor(Math.log10(Math.abs(v))) : 0; t = v && (e < -4 || e >= 16) ? power(v.toExponential()) : Object.is(v, -0) ? "-0" : Math.abs(v) >= 1e21 ? BigInt(v).toString() : String(v); if (/e/.test(t) && !(e < -4 || e >= 16)) t = v.toFixed(20).replace(/0+$/, ""); }
  return /[.en]/.test(t) ? t : `${t}.0`;
}
function quote(s: string): string {
  const q = s.includes("'") && !s.includes('"') ? '"' : "'";
  let out = "";
  for (const c of s) out += c === q || c === "\\" ? `\\${c}` : c === "\n" ? "\\n" : c === "\t" ? "\\t" : c === "\r" ? "\\r" : c < " " || c === "\x7f" ? `\\x${c.charCodeAt(0).toString(16).padStart(2, "0")}` : c;
  return q + out + q;
}
const NOBODY: Caller = { call: () => null, here: null, line: 0 };
export function repr(v: V, vm: Caller = NOBODY, depth = 0): string {
  if (v === null) return "None";
  if (typeof v === "boolean") return v ? "True" : "False";
  if (typeof v === "number" || typeof v === "bigint") return String(v);
  if (typeof v === "string") return quote(v);
  if (v instanceof Float) return floatText(v.v);
  if (depth > 20) return "...";
  const all = (items: V[]) => items.map((x) => repr(x, vm, depth + 1)).join(", ");
  if (v instanceof List) return `[${all(v.items)}]`;
  if (v instanceof Tuple) return `(${all(v.items)}${v.items.length === 1 ? "," : ""})`;
  if (v instanceof Dict) return `{${[...v.map.values()].map(([k, x]) => `${repr(k, vm, depth + 1)}: ${repr(x, vm, depth + 1)}`).join(", ")}}`;
  if (v instanceof PySet) return v.map.size ? `{${all([...v.map.values()])}}` : "set()";
  if (v instanceof Bytes) { const t = `b'${v.data.map((b) => (b === 39 || b === 92 ? `\\${String.fromCharCode(b)}` : b === 10 ? "\\n" : b === 13 ? "\\r" : b === 9 ? "\\t" : b < 32 || b > 126 ? `\\x${b.toString(16).padStart(2, "0")}` : String.fromCharCode(b))).join("")}'`; return v.fixed ? t : `bytearray(${t})`; }
  if (v instanceof Range) return `range(${v.from}, ${v.to}${v.step === 1 ? "" : `, ${v.step}`})`;
  if (v instanceof Instance) {
    const f = v.cls.find("__repr__") ?? v.cls.find("__str__");
    if (f) return String(vm.call(f, [v]));
    if (v.cls.extends(ERRORS.BaseException)) return `${v.cls.name}(${all((v.items.get("args") as Tuple).items)}${(v.items.get("args") as Tuple).items.length === 1 && digits.single ? "," : ""})`;
    return `<${v.cls.name} object at ${identity(v).toString(16)}>`;
  }
  if (v instanceof Thing) return v.repr();
  if (v instanceof Class) return `<class '${v.name}'>`;
  if (v instanceof Func) return `<function ${v.name} at 0x${identity(v).toString(16)}>`;
  if (v instanceof Module) return `<module '${v.name}'>`;
  if (v instanceof Native || v instanceof Bound) return `<function ${v.name}>`;
  return `<${typeName(v)}>`;
}
export function str(v: V, vm: Caller): string {
  if (typeof v === "string") return v;
  if (v instanceof Instance) {
    const f = v.cls.find("__str__");
    if (f) return String(vm.call(f, [v]));
    if (v.cls.extends(ERRORS.BaseException) && !v.cls.find("__repr__")) { const a = (v.items.get("args") as Tuple).items; return !a.length ? "" : a.length === 1 ? (v.cls.extends(ERRORS.KeyError) ? repr(a[0], vm) : str(a[0], vm)) : repr(new Tuple(a), vm); }
  }
  return repr(v, vm);
}

/** The part after the colon in an f-string, such as `>8.2f`. */
export function format(v: V, spec: string, vm: Caller): string {
  if (!spec) return str(v, vm);
  const m = /^(?:(.)?([<>=^]))?([+\- ])?(#)?(0)?(\d+)?([,_])?(?:\.(\d+))?([a-zA-Z%])?$/su.exec(spec);
  const bad = (): never => raise("ValueError", "invalid format specifier", `"${spec}" isn't a way to format ${aType(v)}`);
  if (!m) return bad();
  const [, fillWith, sideWanted, sign, alt, zero, wide, comma, prec, type] = m;
  let body: string, side = sideWanted ?? "", fill = fillWith ?? " ", lead = "";
  if (zero && !side) { side = "="; fill = fillWith ?? "0"; }
  if (v instanceof Float || (isNumber(v) && type && "eEfFgG%".includes(type))) {
    const n = num(v), p = prec === undefined ? 6 : Number(prec), t = type ?? "", s = special(Math.abs(n));
    if (t && !"eEfFgG%n".includes(t)) return raise("ValueError", `unknown format code '${t}' for object of type 'float'`, t === "d" ? "d is for whole numbers. Use f for a decimal number, or int(...) first." : `${t} isn't a way to format a decimal number`);
    const a = Math.abs(n);
    body = s ?? (t === "f" || t === "F" ? fixed(a, p) : t === "%" ? `${fixed(digits.single ? Math.fround(a * 100) : a * 100, p)}%` : t === "e" || t === "E" ? power(a.toExponential(p)) : t || prec !== undefined ? general(a, p || 1, false) : floatText(a));
    if (!t && prec !== undefined && !/[.en]/.test(body)) body += ".0";
    if (t === "E" || t === "G") body = body.toUpperCase();
    if (comma) body = body.replace(/^\d+/, (d) => d.replace(/\B(?=(\d{3})+$)/g, comma));
    lead = n < 0 || Object.is(n, -0) ? "-" : sign === "+" || sign === " " ? sign : "";
    side ||= ">";
  } else if (isInt(v) || (typeof v === "boolean" && type)) {
    const n = whole(v), a = n < 0 ? -n : n, t = type ?? "d", radix = { d: 10, x: 16, X: 16, b: 2, o: 8, n: 10 }[t];
    if (t === "c") return String.fromCharCode(Number(n)).padEnd(Number(wide ?? 0));
    if (!radix) return raise("ValueError", `unknown format code '${t}' for object of type 'int'`, `${t} isn't a way to format a whole number`);
    if (prec !== undefined) return bad();
    body = a.toString(radix);
    if (t === "X") body = body.toUpperCase();
    if (comma) body = body.replace(/\B(?=(\d{3})+$)/g, comma);
    lead = (n < 0 ? "-" : sign === "+" || sign === " " ? sign : "") + (alt && radix !== 10 ? `0${t}` : "");
    side ||= ">";
  } else {
    if ((type && type !== "s") || (typeof v !== "string" && v !== null && typeof v !== "boolean")) return typeof v === "string" ? raise("ValueError", `unknown format code '${type}' for object of type 'str'`, `${type} formats numbers, but this is text. int(...) or float(...) turns text into a number.`) : raise("ValueError", "unsupported format string", `${aType(v)[0].toUpperCase()}${aType(v).slice(1)} can't be formatted this way`);
    body = str(v, vm);
    if (prec !== undefined) body = [...body].slice(0, Number(prec)).join("");
    side ||= "<"; if (side === "=") side = "<";
  }
  const pad = Math.max(0, Number(wide ?? 0) - letters(lead + body).length);
  if (side === "=") return lead + fill.repeat(pad) + body;
  const left = side === ">" ? pad : side === "^" ? pad >> 1 : 0;
  return fill.repeat(left) + lead + body + fill.repeat(pad - left);
}
/** The older style: "%d cm" % distance. */
function percent(text: string, v: V, vm: Caller): string {
  const items = v instanceof Tuple ? v.items : [v];
  let i = 0;
  const out = text.replace(/%(?:\((\w+)\))?([-+ 0#]*)(\*|\d+)?(?:\.(\d+))?([a-zA-Z%])/g, (_all, key: string | undefined, flags: string, wide: string | undefined, prec: string | undefined, type: string) => {
    if (type === "%") return "%";
    if (wide === "*") wide = String(int(items[i++]));
    if (key === undefined && i >= items.length) raise("TypeError", "format string needs more arguments", "There are more % places in this text than values after it");
    const x = key === undefined ? items[i++] : getItem(v, key, vm), left = flags.includes("-") ? "<" : "", w = wide ?? "";
    if (type === "s" || type === "r") return format(type === "r" ? repr(x, vm) : str(x, vm), `${left || ">"}${w}${prec === undefined ? "" : `.${prec}`}`, vm);
    if (type === "c") return typeof x === "string" ? x : String.fromCharCode(int(x));
    if (!isNumber(x)) raise("TypeError", "can't convert to number", `%${type} needs a number, not ${aType(x)}`);
    const mark = `${left}${flags.includes("+") ? "+" : flags.includes(" ") ? " " : ""}${flags.includes("#") ? "#" : ""}${flags.includes("0") && !left ? "0" : ""}${w}`;
    return "diu".includes(type) ? format(x instanceof Float ? small(BigInt(Math.trunc(x.v))) : x, `${mark}d`, vm) : "xXob".includes(type) ? format(int(x), mark + type, vm) : format(flt(num(x)), `${mark}.${prec ?? 6}${type}`, vm);
  });
  if (!(v instanceof Dict) && i < items.length) raise("TypeError", "format string didn't convert all arguments", "There are more values after the % than places for them in the text");
  return out;
}
