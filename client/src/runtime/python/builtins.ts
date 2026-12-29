import {
  aType, binary, Bound, Bytes, bytesFrom, Class, compare, Dict, digits, equal, ERRORS, fixed, Float, flt, format, Func, getItem, identity, Instance, int, isInt, isNumber, iterate, Iter, letters, List, listOf, makeError, Module, Native, num, PyError, PySet, raise, Range, real, repr, size, Slice, str, Super, Thing, truth, Tuple, typeName,
  type Caller, type Method, type Run, type V,
} from "./objects";

/** Checks how many inputs a built-in was given. */
export function need(name: string, args: V[], least: number, most = least) {
  if (args.length >= least && args.length <= most) return;
  raise("TypeError", `function takes ${least} positional arguments but ${args.length} were given`, `${name}() takes ${least === most ? least || "no" : `${least} to ${most}`} input${least === 1 && most === 1 ? "" : "s"}, but this gives it ${args.length}`);
}
/** Reads inputs that can be given in order or by name. */
export function inputs(name: string, args: V[], names: Record<string, V>, wants: string[], least = 0): (V | undefined)[] {
  need(name, args, 0, wants.length);
  const out: (V | undefined)[] = wants.map((_, i) => args[i]);
  for (const n in names) {
    const i = wants.indexOf(n);
    if (i < 0) raise("TypeError", `extra keyword arguments given`, `${name}() has no input called "${n}"${wants.length ? `. It has: ${wants.join(", ")}` : ""}`);
    out[i] = names[n];
  }
  const missing = wants.findIndex((_, i) => i < least && out[i] === undefined);
  if (missing >= 0) raise("TypeError", `'${wants[missing]}' argument required`, `${name}() also needs ${wants[missing]}`);
  return out;
}
const type = (name: string, is: (v: V) => boolean, make?: Run) => new Class(name, [], new Map(), { is, ...(make && { make }) });

function parseWhole(text: string, base: number): V {
  const t = text.trim().replace(/_/g, "").toLowerCase(), m = /^([+-]?)(0x|0b|0o)?([0-9a-z]+)$/.exec(t), radix = m?.[2] && (base === 0 || base === { "0x": 16, "0b": 2, "0o": 8 }[m[2]]) ? { "0x": 16, "0b": 2, "0o": 8 }[m[2]]! : base || 10;
  const body = m && (radix === base && m[2] && !(base === 16 && m[2] === "0x") && !(base === 2 && m[2] === "0b") && !(base === 8 && m[2] === "0o") ? m[2] + m[3] : m[3]);
  if (!body || [...body].some((c) => !(parseInt(c, 36) < radix))) return raise("ValueError", `invalid syntax for integer with base ${base || 10}`, `int() can't read ${repr(text)} as a whole number${/^\s*-?\d*\.\d+\s*$/.test(text) ? ". It has a decimal point, so use float(...) first." : ""}`);
  let v = 0n;
  for (const c of body) v = v * BigInt(radix) + BigInt(parseInt(c, 36));
  if (m![1] === "-") v = -v;
  return Number.isSafeInteger(Number(v)) ? Number(v) : v;
}
const whole = (v: number): V => {
  if (!Number.isFinite(v)) return Number.isNaN(v) ? raise("ValueError", "can't convert NaN to int", "nan means \"not a number\", so it can't become a whole number") : raise("OverflowError", "can't convert inf to int", "Infinity can't become a whole number");
  const t = Math.trunc(v); return Number.isSafeInteger(t) ? (t === 0 ? 0 : t) : BigInt(t);
};
/** Rounds the way Python does, with exact halves going to the even side. */
const round = (v: number, places: number) => (places >= 0 ? Number(fixed(v, places)) : Number(fixed(v / 10 ** -places, 0)) * 10 ** -places);

function tens(v: bigint, unit: bigint): V {
  const down = ((v % unit) + unit) % unit, low = v - down, up = down * 2n > unit || (down * 2n === unit && (low / unit) % 2n !== 0n), r = up ? low + unit : low;
  return Number.isSafeInteger(Number(r)) ? Number(r) : r;
}

function best(name: string, pick: "<" | ">"): Run {
  return (args, names, vm) => {
    const list = args.length === 1 ? listOf(args[0], vm) : args, key = names.key ?? null;
    if (!list.length) { if (names.default !== undefined) return names.default; raise("ValueError", `${name}() arg is an empty sequence`, `${name}() was given nothing to choose from`); }
    let top = list[0], mark = key === null ? top : vm.call(key, [top]);
    for (const x of list.slice(1)) { const m = key === null ? x : vm.call(key, [x]); if (compare(pick, m, mark, vm)) { top = x; mark = m; } }
    return top;
  };
}
function sorted(items: V[], names: Record<string, V>, vm: Caller): V[] {
  const key = names.key ?? null, back = names.reverse !== undefined && truth(names.reverse, vm), all = items.map((v) => ({ v, k: key === null ? v : vm.call(key, [v]) }));
  all.sort((a, b) => (compare("<", a.k, b.k, vm) ? -1 : compare("<", b.k, a.k, vm) ? 1 : 0) * (back ? -1 : 1));
  return all.map((x) => x.v);
}
const fn = (name: string, run: Run) => new Native(name, run);
const lazy = (next: () => V | undefined) => new Iter(next);

export const TYPES = {
  int: type("int", (v) => isInt(v) || typeof v === "boolean", (args, names) => {
    const [v = 0, base] = inputs("int", args, names, ["x", "base"]);
    if (typeof v === "string") return parseWhole(v, base === undefined ? 10 : int(base));
    if (v instanceof Bytes) return parseWhole(String.fromCharCode(...v.data), 10);
    if (v instanceof Float) return whole(v.v);
    if (isInt(v)) return v;
    if (typeof v === "boolean") return Number(v);
    return raise("TypeError", `can't convert ${typeName(v)} to int`, `int() can't turn ${aType(v)} into a whole number`);
  }),
  float: type("float", (v) => v instanceof Float, (args) => {
    need("float", args, 0, 1);
    const [v = 0] = args;
    if (typeof v === "string") {
      const t = v.trim().toLowerCase().replace(/_/g, ""), known = { inf: Infinity, "+inf": Infinity, "-inf": -Infinity, nan: NaN, infinity: Infinity }[t];
      if (known !== undefined) return flt(known);
      if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/.test(t)) raise("ValueError", "invalid syntax for number", `float() can't read ${repr(v)} as a number`);
      return flt(Number(t));
    }
    return flt(isNumber(v) ? num(v) : raise("TypeError", `can't convert ${typeName(v)} to float`, `float() can't turn ${aType(v)} into a number`));
  }),
  str: type("str", (v) => typeof v === "string", (args, _n, vm) => { need("str", args, 0, 2); if (args.length === 2 && args[0] instanceof Bytes) return new TextDecoder().decode(new Uint8Array(args[0].data)); return args.length ? str(args[0], vm) : ""; }),
  bool: type("bool", (v) => typeof v === "boolean", (args, _n, vm) => { need("bool", args, 0, 1); return args.length ? truth(args[0], vm) : false; }),
  list: type("list", (v) => v instanceof List, (args, _n, vm) => { need("list", args, 0, 1); return new List(args.length ? listOf(args[0], vm) : []); }),
  tuple: type("tuple", (v) => v instanceof Tuple, (args, _n, vm) => { need("tuple", args, 0, 1); return new Tuple(args.length ? listOf(args[0], vm) : []); }),
  set: type("set", (v) => v instanceof PySet, (args, _n, vm) => { need("set", args, 0, 1); return new PySet(args.length ? listOf(args[0], vm) : []); }),
  dict: type("dict", (v) => v instanceof Dict, (args, names, vm) => { need("dict", args, 0, 1); const d = new Dict(); if (args.length) merge(d, args[0], vm); for (const k in names) d.set(k, names[k]); return d; }),
  bytes: type("bytes", (v) => v instanceof Bytes && v.fixed, (args, _n, vm) => { need("bytes", args, 0, 2); return new Bytes(isInt(args[0] ?? null) ? new Array(int(args[0])).fill(0) : args.length ? [...bytesFrom(args[0], vm)] : [], true); }),
  bytearray: type("bytearray", (v) => v instanceof Bytes && !v.fixed, (args, _n, vm) => {
    need("bytearray", args, 0, 2);
    if (isInt(args[0] ?? null)) { if (int(args[0]) > 200_000) raise("MemoryError", "memory allocation failed", "That is more than the board's memory can hold"); return new Bytes(new Array(Math.max(0, int(args[0]))).fill(0), false); }
    return new Bytes(args.length ? [...bytesFrom(args[0], vm)] : [], false);
  }),
  range: type("range", (v) => v instanceof Range, (args) => {
    need("range", args, 1, 3);
    const [a, b, c] = args.map((x) => (x instanceof Float ? raise("TypeError", "can't convert float to int", `range() only takes whole numbers, and ${repr(x)} isn't one`) : int(x, "a range's end")));
    if (c === 0) raise("ValueError", "zero step", "range() can't count in steps of 0");
    return args.length === 1 ? new Range(0, a, 1) : new Range(a, b, c ?? 1);
  }),
  slice: type("slice", (v) => v instanceof Slice, (args) => { need("slice", args, 1, 3); return args.length === 1 ? new Slice(null, args[0], null) : new Slice(args[0], args[1], args[2] ?? null); }),
  object: type("object", () => true, () => new Instance(OBJECT)),
};
const OBJECT = new Class("object", [], new Map());
const FUNCTION = type("function", (v) => v instanceof Func || v instanceof Native), MODULE = type("module", (v) => v instanceof Module), NONE = type("NoneType", (v) => v === null), OTHER = type("iterator", (v) => v instanceof Iter), BOUND = type("bound_method", (v) => v instanceof Bound);
const TYPE = type("type", (v) => v instanceof Class);
export const classOf = (v: V): Class => (v instanceof Instance || v instanceof Thing ? v.cls : v instanceof Class ? TYPE : typeof v === "boolean" ? TYPES.bool : [...Object.values(TYPES).filter((t) => t !== TYPES.object && t !== TYPES.bool), FUNCTION, MODULE, NONE, BOUND, OTHER].find((t) => t.native!.is!(v))!);
function isA(v: V, want: V): boolean {
  if (want instanceof Tuple) return want.items.some((c) => isA(v, c));
  if (!(want instanceof Class)) raise("TypeError", "isinstance() arg 2 must be a type", `isinstance() needs a type such as int or str, not ${aType(want)}`);
  const c = want as Class;
  return c.native?.is ? c.native.is(v) : classOf(v).extends(c);
}
function merge(d: Dict, from: V, vm: Caller) {
  if (from instanceof Dict) { for (const [k, v] of from.map.values()) d.set(k, v); return; }
  for (const p of listOf(from, vm)) { const kv = listOf(p, vm); if (kv.length !== 2) raise("ValueError", "dict update sequence has wrong length", "Each item has to be a key and a value"); d.set(kv[0], kv[1]); }
}

export const BUILTINS: Record<string, V> = {
  ...TYPES, ...ERRORS, Ellipsis: null,
  len: fn("len", (args, _n, vm) => { need("len", args, 1); return size(args[0], vm); }),
  abs: fn("abs", ([v], _n, vm) => { if (v instanceof Float) return new Float(Math.abs(v.v)); if (isInt(v) || typeof v === "boolean") { const n = typeof v === "boolean" ? Number(v) : v as number | bigint; return n < 0 ? -n : n; } if (v instanceof Instance && v.cls.find("__abs__")) return vm.call(v.cls.find("__abs__")!, [v]); return raise("TypeError", `unsupported type for __abs__: '${typeName(v ?? null)}'`, `abs() needs a number, not ${aType(v ?? null)}`); }),
  min: fn("min", best("min", "<")), max: fn("max", best("max", ">")),
  sum: fn("sum", (args, _n, vm) => { need("sum", args, 1, 2); return listOf(args[0], vm).reduce((a, b) => binary("+", a, b, vm), args[1] ?? 0); }),
  round: fn("round", (args, _n) => {
    need("round", args, 1, 2);
    const [v, places] = args, n = real(v, "what round() is given");
    if (places === undefined || places === null) return v instanceof Float ? (Number.isFinite(n) && Math.abs(n) < 1e15 ? (Number(fixed(n, 0)) || 0) : whole(n)) : (v as V);
    return v instanceof Float ? (Number.isFinite(n) ? flt(round(n, int(places))) : v) : int(places) >= 0 ? v : tens(BigInt(v as number), 10n ** BigInt(-int(places)));
  }),
  sorted: fn("sorted", (args, names, vm) => { need("sorted", args, 1); return new List(sorted(listOf(args[0], vm), names, vm)); }),
  reversed: fn("reversed", (args, _n, vm) => { need("reversed", args, 1); const all = listOf(args[0], vm); return lazy(() => all.pop()); }),
  enumerate: fn("enumerate", (args, names, vm) => { const [of, start] = inputs("enumerate", args, names, ["iterable", "start"], 1), it = iterate(of!, vm); let i = start === undefined ? 0 : int(start); return lazy(() => { const v = it.next(); return v === undefined ? undefined : new Tuple([i++, v]); }); }),
  zip: fn("zip", (args, _n, vm) => { const all = args.map((a) => iterate(a, vm)); return lazy(() => { if (!all.length) return undefined; const row: V[] = []; for (const it of all) { const v = it.next(); if (v === undefined) return undefined; row.push(v); } return new Tuple(row); }); }),
  map: fn("map", (args, _n, vm) => { need("map", args, 2, 9); const all = args.slice(1).map((a) => iterate(a, vm)); return lazy(() => { const row: V[] = []; for (const it of all) { const v = it.next(); if (v === undefined) return undefined; row.push(v); } return vm.call(args[0], row); }); }),
  filter: fn("filter", (args, _n, vm) => { need("filter", args, 2); const it = iterate(args[1], vm); return lazy(() => { for (;;) { const v = it.next(); if (v === undefined || truth(args[0] === null ? v : vm.call(args[0], [v]), vm)) return v; } }); }),
  any: fn("any", (args, _n, vm) => { need("any", args, 1); return listOf(args[0], vm).some((v) => truth(v, vm)); }),
  all: fn("all", (args, _n, vm) => { need("all", args, 1); return listOf(args[0], vm).every((v) => truth(v, vm)); }),
  iter: fn("iter", (args, _n, vm) => { need("iter", args, 1); return iterate(args[0], vm); }),
  next: fn("next", (args, _n, vm) => {
    need("next", args, 1, 2);
    const [it] = args;
    if (it instanceof Instance && it.cls.find("__next__")) return vm.call(it.cls.find("__next__")!, [it]);
    if (!(it instanceof Iter)) raise("TypeError", `'${typeName(it)}' object isn't an iterator`, `next() needs something from iter(), not ${aType(it)}`);
    const v = (it as Iter).next();
    return v !== undefined ? v : args[1] !== undefined ? args[1] : raise("StopIteration", "", "There is nothing left to take");
  }),
  isinstance: fn("isinstance", (args) => { need("isinstance", args, 2); return isA(args[0], args[1]); }),
  issubclass: fn("issubclass", (args) => { need("issubclass", args, 2); const [a, b] = args; return a instanceof Class && (b instanceof Tuple ? b.items : [b]).some((c) => c === TYPES.object || (c instanceof Class && a.extends(c))); }),
  type: fn("type", (args) => { need("type", args, 1); return classOf(args[0]); }),
  callable: fn("callable", ([v]) => v instanceof Func || v instanceof Native || v instanceof Bound || v instanceof Class || (v instanceof Instance && !!v.cls.find("__call__"))),
  id: fn("id", ([v]) => (typeof v === "object" && v ? identity(v) : isInt(v) ? Number(v) * 2 + 1 : 16)),
  hash: fn("hash", ([v]) => (isInt(v) ? v : [...repr(v)].reduce((h, c) => (h * 33 + c.charCodeAt(0)) % 1073741789, 5381))),
  repr: fn("repr", (args, _n, vm) => { need("repr", args, 1); return repr(args[0], vm); }),
  format: fn("format", (args, _n, vm) => { need("format", args, 1, 2); return format(args[0], String(args[1] ?? ""), vm); }),
  ord: fn("ord", ([v]) => { const c = v instanceof Bytes ? v.data : typeof v === "string" ? [...v].map((x) => x.codePointAt(0)!) : []; return c.length === 1 ? c[0] : raise("TypeError", "ord() expected a character", `ord() takes one letter, not ${typeof v === "string" ? `${size(v, NOBODY)}` : aType(v ?? null)}`); }),
  chr: fn("chr", ([v]) => { const n = int(v ?? null, "chr()'s input"); return n >= 0 && n < 0x110000 ? String.fromCodePoint(n) : raise("ValueError", "chr() arg not in range(0x110000)", `There is no letter number ${n}`); }),
  hex: fn("hex", ([v]) => radix(v, 16, "0x")), bin: fn("bin", ([v]) => radix(v, 2, "0b")), oct: fn("oct", ([v]) => radix(v, 8, "0o")),
  divmod: fn("divmod", (args, _n, vm) => { need("divmod", args, 2); return new Tuple([binary("//", args[0], args[1], vm), binary("%", args[0], args[1], vm)]); }),
  pow: fn("pow", (args, _n, vm) => { need("pow", args, 2, 3); if (args.length < 3) return binary("**", args[0], args[1], vm); let r = 1n, b = BigInt(int(args[0])), e = BigInt(int(args[1])); const m = BigInt(int(args[2])); for (b %= m; e > 0n; e >>= 1n) { if (e & 1n) r = (r * b) % m; b = (b * b) % m; } return Number(r % m); }),
  hasattr: fn("hasattr", (args, _n, vm) => { need("hasattr", args, 2); return (vm as Reach).lookup(args[0], String(args[1])) !== undefined; }),
  getattr: fn("getattr", (args, _n, vm) => { need("getattr", args, 2, 3); const v = (vm as Reach).lookup(args[0], String(args[1])); return v !== undefined ? v : args[2] !== undefined ? args[2] : (vm as Reach).attribute(args[0], String(args[1])); }),
  setattr: fn("setattr", (args, _n, vm) => { need("setattr", args, 3); (vm as Reach).setAttribute(args[0], String(args[1]), args[2]); return null; }),
  super: fn("super", (args, _n, vm) => {
    if (args.length === 2) return new Super(args[1], args[0] as Class);
    const { here } = vm;
    if (!here?.fn.owner || here.self === undefined) return raise("RuntimeError", "super() call can't find self", "super() only works inside a method of a class");
    return new Super(here.self, here.fn.owner);
  }),
  property: fn("property", ([get]) => Object.assign(new Native("property", (args, _n, vm) => vm.call(get, args)), { inner: get })),
  staticmethod: fn("staticmethod", ([f]) => Object.assign(new Native("staticmethod", () => f), { inner: f })),
  open: fn("open", () => raise("OSError", 2, "ProtoLab's board has no files on it, so there is nothing to open")),
  exec: fn("exec", () => raise("RuntimeError", "not available", "ProtoLab doesn't have exec()")), eval: fn("eval", () => raise("RuntimeError", "not available", "ProtoLab doesn't have eval(). To turn text into a number, use int(...) or float(...).")),
};
export interface Reach extends Caller { lookup(of: V, name: string): V | undefined; attribute(of: V, name: string): V; setAttribute(of: V, name: string, v: V): void }
const NOBODY: Caller = { call: () => null, here: null, line: 0 };
function radix(v: V | undefined, base: number, mark: string): V { if (!isInt(v ?? null) && typeof v !== "boolean") return raise("TypeError", `can't convert ${typeName(v ?? null)} to int`, `This needs a whole number, not ${aType(v ?? null)}`); const n = typeof v === "boolean" ? Number(v) : (v as number | bigint); return `${n < 0 ? "-" : ""}${mark}${(n < 0 ? -n : n).toString(base)}`; }

// ---- methods ----

const word = (v: V, what: string): string => (typeof v === "string" ? v : raise("TypeError", `can't convert '${typeName(v)}' object to str implicitly`, `${what} needs text, not ${aType(v)}`));
type Table = Record<string, Method>;
/** Where a search in text or a list begins and ends. */
const window = (args: V[], length: number) => { const at = (v: V | undefined, or: number) => { if (v === undefined || v === null) return or; const n = int(v); return Math.max(0, Math.min(length, n < 0 ? n + length : n)); }; return [at(args[1], 0), at(args[2], length)]; };
const strip = (s: string, chars: V | undefined, left: boolean, right: boolean) => { const set = chars === undefined || chars === null ? " \t\n\r\v\f" : word(chars, "strip()"); let a = 0, b = s.length; if (left) while (a < b && set.includes(s[a])) a++; if (right) while (b > a && set.includes(s[b - 1])) b--; return s.slice(a, b); };
const pad = (s: string, args: V[], side: string) => format(s, `${args[1] === undefined ? "" : word(args[1], "This")}${side}${int(args[0] ?? null, "the width")}`, NOBODY);
const starts = (s: string, v: V, end: boolean) => (v instanceof Tuple ? v.items : [v]).some((x) => (end ? s.endsWith(word(x, "endswith()")) : s.startsWith(word(x, "startswith()"))));
const STR: Table = {
  upper: (s: string) => s.toUpperCase(), lower: (s: string) => s.toLowerCase(),
  capitalize: (s: string) => s.slice(0, 1).toUpperCase() + s.slice(1).toLowerCase(), title: (s: string) => s.toLowerCase().replace(/\p{L}+/gu, (w) => w[0].toUpperCase() + w.slice(1)), swapcase: (s: string) => [...s].map((c) => (c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase())).join(""),
  strip: (s: string, [c]) => strip(s, c, true, true), lstrip: (s: string, [c]) => strip(s, c, true, false), rstrip: (s: string, [c]) => strip(s, c, false, true),
  split: (s: string, args, names) => {
    const [by, most] = inputs("split", args, names, ["sep", "maxsplit"]), limit = most === undefined ? -1 : int(most);
    if (by === undefined || by === null) { const out: string[] = []; let rest = s.replace(/^\s+/, ""); while (rest) { const m = limit >= 0 && out.length >= limit ? null : /\s+/.exec(rest); if (!m) { out.push(limit >= 0 ? rest : rest); break; } out.push(rest.slice(0, m.index)); rest = rest.slice(m.index + m[0].length); } return new List(out); }
    const sep = word(by, "split()"); if (!sep) raise("ValueError", "empty separator", "split() can't split on nothing. list(text) gives every letter.");
    const all = s.split(sep); return new List(limit >= 0 && all.length > limit + 1 ? [...all.slice(0, limit), all.slice(limit).join(sep)] : all);
  },
  rsplit: (s: string, [by, most]) => { const sep = by === undefined || by === null ? " " : word(by, "rsplit()"), all = s.split(sep), n = most === undefined ? all.length : int(most); return new List(all.length > n + 1 ? [all.slice(0, all.length - n).join(sep), ...all.slice(all.length - n)] : all); },
  splitlines: (s: string) => new List(s.replace(/\r?\n$/, "").split(/\r?\n/).filter((_, i, a) => a.length > 1 || s.length > 0 || i > 0)),
  join: (s: string, [list], _n, vm) => listOf(list ?? null, vm).map((x) => (typeof x === "string" ? x : raise("TypeError", "join expects a list of str objects consistent with self object", `join() only joins text, and one of these is ${aType(x)}. Turn it into text with str(...) first.`))).join(s),
  replace: (s: string, args) => { need("replace", args, 2, 3); const [a, b] = [word(args[0], "replace()"), word(args[1], "replace()")]; let n = args[2] === undefined ? -1 : int(args[2]); return n < 0 ? s.split(a).join(b) : s.replace(new RegExp(a.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g"), (m) => (n-- > 0 ? b : m)); },
  find: (s: string, args) => { const [a, b] = window(args, s.length), i = s.slice(a, b).indexOf(word(args[0] ?? null, "find()")); return i < 0 ? -1 : i + a; },
  rfind: (s: string, args) => { const [a, b] = window(args, s.length), i = s.slice(a, b).lastIndexOf(word(args[0] ?? null, "rfind()")); return i < 0 ? -1 : i + a; },
  index: (s: string, args) => { const [a, b] = window(args, s.length), i = s.slice(a, b).indexOf(word(args[0] ?? null, "index()")); return i < 0 ? raise("ValueError", "substring not found", `${repr(args[0])} isn't in this text`) : i + a; },
  count: (s: string, args) => { const x = word(args[0] ?? null, "count()"); return x ? s.split(x).length - 1 : s.length + 1; },
  startswith: (s: string, [x]) => starts(s, x ?? null, false), endswith: (s: string, [x]) => starts(s, x ?? null, true),
  isdigit: (s: string) => /^[0-9]+$/.test(s), isalpha: (s: string) => /^\p{L}+$/u.test(s), isalnum: (s: string) => /^[\p{L}0-9]+$/u.test(s), isspace: (s: string) => /^\s+$/.test(s), isupper: (s: string) => /\p{L}/u.test(s) && s === s.toUpperCase(), islower: (s: string) => /\p{L}/u.test(s) && s === s.toLowerCase(),
  center: (s: string, args) => { const w = int(args[0] ?? null, "the width"), left = w - s.length > 0 ? digits.single ? (w - s.length) >> 1 : ((w - s.length) >> 1) + ((w - s.length) & w & 1) : 0; const f = args[1] === undefined ? " " : word(args[1], "center()"); return f.repeat(left) + s + f.repeat(Math.max(0, w - s.length - left)); },
  ljust: (s: string, args) => pad(s, args, "<"), rjust: (s: string, args) => pad(s, args, ">"), zfill: (s: string, [w]) => { const n = int(w ?? null, "the width"), m = /^[+-]/.exec(s)?.[0] ?? ""; return m + s.slice(m.length).padStart(n - m.length, "0"); },
  partition: (s: string, [x]) => { const t = word(x ?? null, "partition()"), i = s.indexOf(t); return new Tuple(i < 0 ? [s, "", ""] : [s.slice(0, i), t, s.slice(i + t.length)]); },
  encode: (s: string) => new Bytes([...new TextEncoder().encode(s)], true),
  format: (s: string, args, names, vm) => {
    let n = 0;
    return s.replace(/\{\{|\}\}|\{([^{}!:]*)(?:!([rs]))?(?::((?:[^{}]|\{[^{}]*\})*))?\}/g, (all, field: string | undefined, conv: string | undefined, spec: string | undefined) => {
      if (all === "{{") return "{"; if (all === "}}") return "}";
      const value = (path: string): V => {
        const m = /^([^.[]*)(.*)$/.exec(path)!, at = m[1] === "" ? n++ : /^\d+$/.test(m[1]) ? Number(m[1]) : null;
        let v = at === null ? names[m[1]] : args[at];
        if (v === undefined) return at === null ? raise("KeyError", m[1], `format() was given no value called "${m[1]}"`) : raise("IndexError", "tuple index out of range", "There are more { } in this text than values given to format()");
        for (const p of m[2].matchAll(/\.(\w+)|\[([^\]]+)\]/g)) v = p[1] ? (vm as Reach).attribute(v, p[1]) : getItem(v, /^\d+$/.test(p[2]) ? Number(p[2]) : p[2], vm);
        return v;
      };
      const v = value(field ?? ""), how = (spec ?? "").replace(/\{([^{}]*)\}/g, (_a, inner: string) => str(value(inner), vm));
      return format(conv === "r" ? repr(v, vm) : v, how, vm);
    });
  },
};
const place = (l: V[], v: V, vm: Caller, args: V[] = []) => { const [a, b] = window(args, l.length); for (let i = a; i < b; i++) if (equal(l[i], v, vm)) return i; return raise("ValueError", "object not in sequence", `${repr(v, vm)} isn't in this list`); };
const LIST: Table = {
  append: (l: List, args) => { need("append", args, 1); if (l.items.length > 100_000) raise("MemoryError", "memory allocation failed", "This list has grown larger than the board's memory"); l.items.push(args[0]); return null; },
  extend: (l: List, args, _n, vm) => { need("extend", args, 1); l.items.push(...listOf(args[0], vm)); return null; },
  insert: (l: List, args) => { need("insert", args, 2); l.items.splice(int(args[0]), 0, args[1]); return null; },
  pop: (l: List, args) => {
    need("pop", args, 0, 1);
    if (!l.items.length) raise("IndexError", "pop from empty list", "This list is empty, so there is nothing to take out of it");
    const n = args.length ? int(args[0]) : -1, i = n < 0 ? n + l.items.length : n;
    return i < 0 || i >= l.items.length ? raise("IndexError", "pop index out of range", `There is no position ${n} in this list. It has ${l.items.length} items.`) : l.items.splice(i, 1)[0];
  },
  remove: (l: List, args, _n, vm) => { need("remove", args, 1); l.items.splice(place(l.items, args[0], vm), 1); return null; },
  clear: (l: List) => { l.items = []; return null; }, copy: (l: List) => new List([...l.items]), reverse: (l: List) => { l.items.reverse(); return null; },
  index: (l: List, args, _n, vm) => place(l.items, args[0] ?? null, vm, args), count: (l: List, [v], _n, vm) => l.items.filter((x) => equal(x, v, vm)).length,
  sort: (l: List, _a, names, vm) => { l.items = sorted(l.items, names, vm); return null; },
};
const TUPLE: Table = { index: (t: Tuple, args, _n, vm) => place(t.items, args[0] ?? null, vm, args), count: (t: Tuple, [v], _n, vm) => t.items.filter((x) => equal(x, v, vm)).length };
const DICT: Table = {
  get: (d: Dict, args) => { need("get", args, 1, 2); const v = d.get(args[0]); return v === undefined ? args[1] ?? null : v; },
  keys: (d: Dict) => new List([...d.map.values()].map(([k]) => k)), values: (d: Dict) => new List([...d.map.values()].map(([, v]) => v)), items: (d: Dict) => new List([...d.map.values()].map(([k, v]) => new Tuple([k, v]))),
  pop: (d: Dict, args, _n, vm) => { need("pop", args, 1, 2); const v = d.get(args[0]); if (v === undefined) return args[1] !== undefined ? args[1] : raise("KeyError", args[0], `There is no ${repr(args[0], vm)} in this dictionary`); d.delete(args[0]); return v; },
  popitem: (d: Dict) => { const last = [...d.map.values()].at(-1); if (!last) return raise("KeyError", "popitem(): dictionary is empty", "This dictionary is empty"); d.delete(last[0]); return new Tuple(last); },
  setdefault: (d: Dict, args) => { need("setdefault", args, 1, 2); const v = d.get(args[0]); if (v !== undefined) return v; d.set(args[0], args[1] ?? null); return args[1] ?? null; },
  update: (d: Dict, args, names, vm) => { if (args.length) merge(d, args[0], vm); for (const k in names) d.set(k, names[k]); return null; },
  clear: (d: Dict) => { d.map.clear(); return null; }, copy: (d: Dict) => { const c = new Dict(); merge(c, d, NOBODY); return c; },
};
const SET: Table = {
  add: (s: PySet, [v]) => { s.add(v); return null; }, discard: (s: PySet, [v]) => { s.delete(v); return null; }, remove: (s: PySet, [v], _n, vm) => { if (!s.delete(v)) raise("KeyError", v, `${repr(v, vm)} isn't in this set`); return null; },
  clear: (s: PySet) => { s.map.clear(); return null; }, copy: (s: PySet) => new PySet(s.map.values()), pop: (s: PySet) => { const v = [...s.map.values()][0]; if (v === undefined) return raise("KeyError", "pop from an empty set", "This set is empty"); s.delete(v); return v; },
  update: (s: PySet, [v], _n, vm) => { for (const x of listOf(v, vm)) s.add(x); return null; },
  union: (s: PySet, [v], _n, vm) => new PySet([...s.map.values(), ...listOf(v, vm)]), intersection: (s: PySet, [v], _n, vm) => { const o = new PySet(listOf(v, vm)); return new PySet([...s.map.values()].filter((x) => o.has(x))); },
  difference: (s: PySet, [v], _n, vm) => { const o = new PySet(listOf(v, vm)); return new PySet([...s.map.values()].filter((x) => !o.has(x))); },
  issubset: (s: PySet, [v], _n, vm) => { const o = new PySet(listOf(v, vm)); return [...s.map.values()].every((x) => o.has(x)); }, issuperset: (s: PySet, [v], _n, vm) => listOf(v, vm).every((x) => s.has(x)),
};
const BYTES: Table = {
  decode: (b: Bytes) => new TextDecoder().decode(new Uint8Array(b.data)), hex: (b: Bytes, [sep]) => b.data.map((x) => x.toString(16).padStart(2, "0")).join(sep === undefined ? "" : String(sep)),
  append: (b: Bytes, [v]) => { b.data.push(int(v) & 255); return null; }, extend: (b: Bytes, [v], _n, vm) => { b.data.push(...bytesFrom(v, vm)); return null; },
};
const INT: Table = {
  to_bytes: (n: number | bigint, args, names) => { const [len, order] = inputs("to_bytes", args, names, ["length", "byteorder", "signed"]), out: number[] = []; let v = BigInt(n); for (let i = 0; i < int(len ?? 1); i++) { out.push(Number(v & 255n)); v >>= 8n; } return new Bytes(order === "little" ? out : out.reverse(), true); },
  bit_length: (n: number | bigint) => (n ? (n < 0 ? -n : n).toString(2).length : 0),
};
export function METHODS_OF(v: V): Table | undefined {
  if (typeof v === "string") return STR; if (v instanceof List) return LIST; if (v instanceof Dict) return DICT; if (v instanceof Tuple) return TUPLE; if (v instanceof PySet) return SET; if (v instanceof Bytes) return BYTES; if (isInt(v)) return INT;
  return undefined;
}
TYPES.int.items.set("from_bytes", fn("from_bytes", ([b, order], names, vm) => { const d = [...bytesFrom(b, vm)]; if ((order ?? names.byteorder) === "little") d.reverse(); const v = d.reduce((n, x) => n * 256n + BigInt(x), 0n); return Number.isSafeInteger(Number(v)) ? Number(v) : v; }));
TYPES.dict.items.set("fromkeys", fn("fromkeys", ([keys, v], _n, vm) => { const d = new Dict(); for (const k of listOf(keys, vm)) d.set(k, v ?? null); return d; }));
export { makeError, PyError, letters };
