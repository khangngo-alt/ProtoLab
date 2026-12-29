import type { Board } from "../parts/types";
import { compilePython } from "../runtime/python/compile";
import { exportsOf } from "../runtime/python/modules";
import type { Expr, Stmt } from "../runtime/python/parser";
import type { DeviceUse, PinUse } from "../runtime/vm";

/** What an expression could be. Null means it is only decided while running. */
type Val = number | string | { pin: number } | { bus: [sda: number, scl: number] } | { items: Many[] };
type Many = Val[] | null;
type Call = Extract<Expr, { k: "call" }>;
const MOST = 64;
const CONSTANTS: Record<string, number> = { "machine.Pin.IN": 0, "machine.Pin.OUT": 1, "machine.Pin.PULL_UP": 1, "machine.Pin.PULL_DOWN": 2 };

/** The pins a Python program names, worked out without running it. Throws when it doesn't compile. */
export function pythonPins(src: string, chip: Board["chip"] = "rp2040"): PinUse {
  const esp = chip === "esp32";
  const { tree } = compilePython(src, { exports: (m) => exportsOf(m, chip) });
  const modules = new Map<string, string>(), names = new Map<string, string>(), stars: string[] = [], bindings = new Map<string, (() => Many)[]>(), calls: Call[] = [], defs = new Map<string, Extract<Stmt, { k: "def" }>>();
  const bind = (id: string, get: () => Many) => { bindings.set(id, [...(bindings.get(id) ?? []), get]); };
  const spread = (from: () => Many, i?: number): Many => { const all = from(); if (!all) return null; const out: Val[] = []; for (const v of all) { if (typeof v !== "object" || !("items" in v)) return null; for (const m of i === undefined ? v.items : [v.items[i] ?? null]) { if (!m) return null; out.push(...m); } } return out; };
  const target = (t: Expr, get: () => Many) => { if (t.k === "name") bind(t.id, get); else if (t.k === "tuple" || t.k === "list") t.items.forEach((x, i) => target(x, () => spread(get, i))); };

  // ---- everything that gives a name a value ----
  const walk = (x: unknown): void => {
    if (!x || typeof x !== "object") return;
    if (Array.isArray(x)) { x.forEach(walk); return; }
    const n = x as Stmt | Expr | { loops?: unknown };
    if ("k" in n) switch (n.k) {
      case "import": for (const i of n.items) modules.set(i.as ?? i.module, i.module); break;
      case "from": for (const i of n.names) if (i.name === "*") stars.push(n.module); else names.set(i.as ?? i.name, `${n.module}.${i.name}`); break;
      case "assign": for (const t of n.targets) target(t, () => value(n.value)); break;
      case "aug": target(n.target, () => null); break;
      case "walrus": bind(n.id, () => value(n.value)); break;
      case "for": target(n.target, () => spread(() => value(n.iter))); break;
      case "comp": for (const l of n.loops) target(l.target, () => spread(() => value(l.iter))); break;
      case "def": defs.set(n.name, n); break;
      case "call": calls.push(n); break;
    }
    Object.values(n).forEach(walk);
  };
  walk(tree);
  // An input of a function is whatever its calls hand over.
  for (const [name, d] of defs) d.params.forEach((p, i) => {
    for (const c of calls) if (c.fn.k === "name" && c.fn.id === name) { const a = c.args.find((x) => x.name === p.name) ?? c.args[i]; const given = a && !a.star && (a.name === undefined || a.name === p.name) ? a.value : p.value; bind(p.name, given ? () => value(given) : () => null); }
  });

  /** "machine.Pin" for a name that came out of a library. */
  const called = (e: Expr): string | undefined => {
    if (e.k === "name") { if (bindings.has(e.id) || defs.has(e.id)) return undefined; return names.get(e.id) ?? stars.filter((m) => exportsOf(m, chip).includes(e.id)).map((m) => `${m}.${e.id}`)[0]; }
    if (e.k !== "attr") return undefined;
    if (e.of.k === "name" && modules.has(e.of.id)) return `${modules.get(e.of.id)}.${e.name}`;
    const of = called(e.of); return of && `${of}.${e.name}`;
  };
  const input = (c: Call, i: number, name: string): Expr | undefined => (c.args.some((a) => a.star) ? undefined : c.args.find((a) => a.name === name)?.value ?? (c.args[i]?.name === undefined ? c.args[i]?.value : undefined));
  const pinsIn = (v: Many): number[] | null => { if (!v) return null; const out = v.map((x) => (typeof x === "number" ? x : typeof x === "string" ? (x === "LED" ? 25 : Number(/^(?:GP|GPIO)(\d+)$/.exec(x)?.[1] ?? NaN)) : "pin" in x ? x.pin : NaN)); return out.every(Number.isFinite) ? out : null; };

  const busy = new Set<unknown>(), known = new Map<Expr, Many>();
  function value(e: Expr): Many {
    if (known.has(e)) return known.get(e)!;
    if (busy.has(e)) return null;
    busy.add(e); const v = work(e); busy.delete(e);
    const out = v && v.length <= MOST ? v : null;
    if (!busy.size) known.set(e, out);
    return out;
  }
  const pairs = (a: Many, b: Many, f: (x: Val, y: Val) => Val | null): Many => { if (!a || !b || a.length * b.length > MOST) return null; const out = a.flatMap((x) => b.map((y) => f(x, y))); return out.every((x) => x !== null) ? (out as Val[]) : null; };
  function work(e: Expr): Many {
    switch (e.k) {
      case "int": return typeof e.v === "number" ? [e.v] : null;
      case "str": return [e.v];
      case "name": { const all = bindings.get(e.id); if (!all) return null; const out: Val[] = []; for (const g of all) { const v = g(); if (!v) return null; out.push(...v); } return out; }
      case "attr": { const c = CONSTANTS[called(e) ?? ""]; return c === undefined ? null : [c]; }
      case "list": case "tuple": case "set": return e.items.length <= MOST ? [{ items: e.items.map(value) }] : null;
      case "dict": return [{ items: e.items.map((x) => value(x.value)) }];
      case "comp": { if (e.kind === "dict") return null; const v = value(e.item); return v && [{ items: v.map((x) => [x]) }]; }
      case "index": { const at = value(e.at); return at?.length === 1 && typeof at[0] === "number" && at[0] >= 0 && e.of.k !== "dict" ? spread(() => value(e.of), at[0]) ?? spread(() => value(e.of)) : spread(() => value(e.of)); }
      case "cond": { const a = value(e.yes), b = value(e.no); return a && b && [...a, ...b]; }
      case "unary": { const a = value(e.a); return e.op === "-" && a?.every((x) => typeof x === "number") ? (a as number[]).map((x) => -x) : null; }
      case "bin": return pairs(value(e.a), value(e.b), (x, y) => (typeof x !== "number" || typeof y !== "number" ? null : e.op === "+" ? x + y : e.op === "-" ? x - y : e.op === "*" ? x * y : e.op === "//" && y ? Math.floor(x / y) : null));
      case "call": {
        if (e.fn.k === "name" && !bindings.has(e.fn.id) && !defs.has(e.fn.id)) {
          const args = e.args.map((a) => value(a.value));
          if (e.fn.id === "range") {
            const n = args.map((a) => (a?.length === 1 && typeof a[0] === "number" ? a[0] : NaN)), [from, to, step] = n.length > 1 ? [n[0], n[1], n[2] ?? 1] : [0, n[0], 1], count = Math.ceil((to - from) / step);
            return count >= 0 && count <= MOST ? [{ items: Array.from({ length: count }, (_, i) => [from + i * step]) }] : null;
          }
          if (["list", "tuple", "reversed", "sorted", "set"].includes(e.fn.id)) return args[0] ?? null;
          if (e.fn.id === "enumerate") { const all = args[0]?.[0]; return all && typeof all === "object" && "items" in all ? [{ items: all.items.map((m, i) => [{ items: [[i], m] }]) }] : null; }
          if (e.fn.id === "zip") { const rows = args.map((a) => (a?.length === 1 && typeof a[0] === "object" && "items" in a[0] ? a[0].items : null)); return rows.every((r) => r) ? [{ items: Array.from({ length: Math.min(...rows.map((r) => r!.length)) }, (_, i) => [{ items: rows.map((r) => r![i]) }]) }] : null; }
        }
        const fn = called(e.fn);
        if (fn === "machine.Pin") { const id = input(e, 0, "id"), n = id ? pinsIn(value(id)) : null; return n && n.map((pin) => ({ pin })); }
        if (fn === "machine.I2C" || fn === "machine.SoftI2C") { const bus = busOf(e, fn === "machine.SoftI2C"); return bus && [{ bus }]; }
        return null;
      }
      default: return null;
    }
  }
  function busOf(c: Call, soft: boolean): [number, number] | null {
    const id = soft ? undefined : input(c, 0, "id"), n = id ? value(id)?.[0] : 0, at = soft ? 0 : 1, one = (e: Expr | undefined, or: number) => (e ? pinsIn(value(e))?.[0] : soft ? undefined : or);
    const scl = one(input(c, at, "scl"), esp ? (n === 1 ? 25 : 18) : n === 1 ? 7 : 5), sda = one(input(c, at + 1, "sda"), esp ? (n === 1 ? 26 : 19) : n === 1 ? 6 : 4);
    return sda === undefined || scl === undefined ? null : [sda, scl];
  }

  // ---- what the calls do with their pins ----
  const outputs = new Set<number>(), inputs = new Set<number>(), devices: DeviceUse[] = [];
  let all = true, bus: [number, number] | undefined, i2c = false;
  const add = (to: Set<number>, e: Expr | undefined, map = (n: number) => n) => { const n = e ? pinsIn(value(e)) : null; if (!n) { all = false; return; } for (const x of n) if (map(x) >= 0) to.add(map(x)); };
  const steady = (e: Expr | undefined, or?: number): number | undefined => { if (!e) return or; const v = value(e); return v?.length === 1 && typeof v[0] === "number" ? v[0] : undefined; };
  for (const c of calls) {
    const { line } = c, fn = called(c.fn);
    switch (fn) {
      case "machine.Pin": {
        const mode = input(c, 1, "mode");
        if (!mode) { if (c.args.some((a) => a.star)) all = false; break; }
        const m = value(mode);
        if (!m) all = false; else for (const x of new Set(m)) add(x === 1 ? outputs : inputs, input(c, 0, "id"));
        break;
      }
      case "machine.PWM": add(outputs, input(c, 0, "pin")); break;
      case "machine.ADC": add(inputs, input(c, 0, "pin"), (n) => (esp ? n : n < 4 ? n + 26 : n === 4 ? -1 : n)); break;
      case "machine.TouchPad": add(inputs, input(c, 0, "pin")); break;
      case "machine.I2C": case "machine.SoftI2C": i2c = true; bus = busOf(c, fn === "machine.SoftI2C") ?? bus; break;
      case "machine.time_pulse_us": add(inputs, input(c, 0, "pin")); break;
      case "dht.DHT11": case "dht.DHT22": add(inputs, input(c, 0, "pin")); break;
      case "ssd1306.SSD1306_I2C": devices.push({ type: "Adafruit_SSD1306", line, address: steady(input(c, 3, "addr"), 0x3c) }); break;
      case "pico_i2c_lcd.I2cLcd": devices.push({ type: "LiquidCrystal_I2C", line, address: steady(input(c, 1, "i2c_addr")) }); break;
      case "imu.MPU6050": { const a = steady(input(c, 1, "device_addr"), 0); devices.push({ type: "Adafruit_MPU6050", line, address: a === undefined ? undefined : 0x68 + (a ? 1 : 0) }); break; }
      case "gpio_lcd.GpioLcd": {
        const legs = ["rs_pin", "enable_pin", "d4_pin", "d5_pin", "d6_pin", "d7_pin"].map((n) => c.args.find((a) => a.name === n)?.value);
        for (const e of legs) add(outputs, e);
        devices.push({ type: "LiquidCrystal", line, pins: legs.map((e) => (e ? pinsIn(value(e))?.[0] : undefined)) });
      }
    }
  }
  return { outputs: [...outputs], inputs: [...inputs], known: all, ...(i2c && { i2c }), ...(bus && { bus }), ...(devices.length && { devices }) };
}
