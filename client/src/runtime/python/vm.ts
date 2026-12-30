import { CodeError } from "../errors";
import type { Runner } from "../vm";
import { BUILTINS, METHODS_OF } from "./builtins";
import type { Code, Program, Step } from "./compile";
import { plain } from "./compile";
import {
  binary, Bound, Class, compare, delItem, Dict, digits, ERRORS, format, Func, getItem, Instance, iterate, Iter, List, listOf, makeError, Module, Native, PyError, PySet, raise, repr, setItem, Slice, str, Super, Thing, truth, Tuple, typeName, aType, unary,
  type Caller, type Cell, type Method, type V,
} from "./objects";

/** MicroPython on a Pico gets through about two and a half million steps a second, and a call to a library takes a few microseconds. */
const US_PER_STEP = 0.4, US_PER_CALL = 1.6;
/** About where a Pico's memory for nested calls runs out. */
const MAX_DEPTH = 90;
/** The most a function may do when a built-in such as sorted() is waiting for it. */
const MAX_INNER = 5_000_000;

interface Handler { to: number; depth: number; held: number }
interface Frame {
  fn: Func; code: Code; pc: number; slots: unknown[]; /** Where this frame's part of the stack begins. */ base: number;
  tries: Handler[]; /** Errors being dealt with right now, for a bare raise. */ held: PyError[];
  /** A class body's names. */
  own?: Map<string, V>;
  /** What to do with the result, when it isn't simply handed back. */
  after?: (v: V) => V | undefined;
  /** Started by an interrupt or a timer, so its errors aren't the main program's to catch. */
  irq?: boolean;
}
/** What makes one board's Python different from another's. */
export interface Flavour { /** Keeps about 7 digits of a decimal number, as small chips do. */ single: boolean; /** What to import for a name that isn't there, such as LED. */ find?(name: string): string | undefined; /** Runs once, when the program reaches its end. */ ended?(): void }
/** How the machine reaches libraries. Null when there is none by that name. */
export type Libraries = (name: string, vm: Machine) => Module | null;

/** Runs compiled Python a slice of time at a time, like the machine for Arduino code. */
export class Machine implements Caller, Runner {
  time: number; wakeAt: number; stop = 0;
  /** Set by a call that has to wait. Moves time on, at most to `until`, and returns the call's result once there is one. */
  waiting: ((until: number) => number | undefined) | null = null;
  line = 1;
  /** Turns what `waiting` found into a Python value. */
  answer: (v: number) => V = (v) => v;
  private readonly builtins: Record<string, V>;
  private readonly globals: (V | undefined)[];
  private readonly stack: unknown[] = [];
  private readonly frames: Frame[] = [];
  private readonly modules = new Map<string, Module>();
  /** Functions an interrupt or a timer wants run, and whether one is running. */
  private readonly calls: { fn: V; args: V[] }[] = [];
  private busy = false;
  private inner = 0;
  private over = false;
  /** Timers, each with when it goes off next. */
  readonly alarms = new Set<{ at: number; ring(): void }>();
  private nextAlarm = Infinity;

  constructor(private readonly prog: Program, private readonly libraries: Libraries, start = 0, /** Functions tied to this board, such as print. */ own: Record<string, V> = {}, private readonly flavour: Flavour = { single: digits.single }) {
    this.builtins = { ...BUILTINS, ...own };
    this.time = this.wakeAt = start;
    this.globals = new Array(prog.globals.length).fill(undefined);
    const i = prog.globals.indexOf("__name__");
    if (i >= 0) this.globals[i] = "__main__";
    this.enter(new Func("<module>", prog.main, [], []), [], {});
  }
  get here() {
    for (let i = this.frames.length - 1; i >= 0; i--) { const f = this.frames[i]; if (f.code.kind === "def") { const s = f.slots[0]; return { fn: f.fn, self: (f.code.shared.includes(0) ? (s as Cell).v : s) as V | undefined }; } }
    return null;
  }
  /** Asks for a function to run as soon as the program is between two steps. */
  interrupt(fn: V, args: V[]) { if (this.calls.length < 20) this.calls.push({ fn, args }); }
  /** Call after changing `alarms`. */
  schedule() { this.nextAlarm = Math.min(Infinity, ...[...this.alarms].map((a) => a.at)); }
  callable(v: V) { return v instanceof Func || v instanceof Native || v instanceof Bound || v instanceof Class || (v instanceof Instance && !!v.cls.find("__call__")) || (v instanceof Thing && !!v.cls.native!.call); }

  run(until: number) {
    this.stop = until;
    digits.single = this.flavour.single;
    while (this.time < this.stop) {
      if (this.time >= this.nextAlarm) { for (const a of [...this.alarms]) if (a.at <= this.time) a.ring(); this.schedule(); }
      if (this.calls.length && !this.busy) this.serve();
      if (this.wakeAt > this.time) { this.time = Math.min(this.wakeAt, this.stop, Math.max(this.time, this.nextAlarm)); continue; }
      if (this.waiting) {
        const v = this.waiting(Math.min(this.stop, Math.max(this.time + 0.01, this.nextAlarm)));
        if (v !== undefined) { this.waiting = null; this.guard(() => { this.stack[this.stack.length - 1] = this.answer(v); }); this.answer = (x) => x; }
        continue;
      }
      if (!this.frames.length && !this.over) { this.over = true; if (this.flavour.ended) { this.alarms.clear(); this.calls.length = 0; this.flavour.ended(); this.schedule(); } }
      if (!this.frames.length) { this.time = Math.min(this.stop, Math.max(this.time, this.nextAlarm)); continue; }
      this.step();
    }
  }
  /** Starts a waiting interrupt's function on top of whatever is running, and picks up where it left off afterwards. */
  private serve() {
    const { fn, args } = this.calls.shift()!, resume = this.wakeAt, { waiting, answer } = this;
    this.busy = true; this.wakeAt = this.time; this.waiting = null;
    this.guard(() => {
      this.stack.push(null);
      const spot = this.stack.length - 1, done = () => { this.busy = false; this.stack.length = spot; this.wakeAt = Math.max(resume, this.time); this.waiting = waiting; this.answer = answer; };
      if (fn instanceof Func || (fn instanceof Bound && fn.fn instanceof Func)) {
        const f = fn instanceof Func ? fn : (fn as Bound).fn as Func;
        Object.assign(this.enter(f, fn instanceof Func ? args : [(fn as Bound).self, ...args], {}), { irq: true, after: () => { done(); return undefined; } });
      } else { this.call(fn, args); done(); }
    });
  }

  /** Runs `job`, and hands any Python error to the program. */
  private guard(job: () => void) {
    try { job(); } catch (e) {
      if (e instanceof RangeError) { this.throw(new PyError(makeError(ERRORS.RuntimeError, ["maximum recursion depth exceeded"]), "Something here contains itself, or functions call each other without end")); return; }
      if (e instanceof PyError) this.throw(e); else throw e instanceof CodeError && !e.line ? new CodeError(e.message, this.line) : e;
    }
  }
  private throw(e: PyError) {
    e.line ||= this.line;
    while (this.frames.length > this.inner) {
      const f = this.frames.at(-1)!, h = f.tries.pop();
      if (h) { f.held.length = h.held; this.stack.length = h.depth; this.stack.push(e); f.pc = h.to; return; }
      this.frames.pop(); this.stack.length = f.base;
      if (f.irq) break;
    }
    if (this.inner) throw e;
    const { cls } = e.value, said = str(e.value, this);
    if (cls === ERRORS.SystemExit) { this.busy = false; return; }
    throw new CodeError(`${cls.name}: ${e.hint ?? (said || "the program stopped here")}`, e.line);
  }

  enter(fn: Func, args: V[], names: Record<string, V>): Frame {
    if (this.frames.length >= MAX_DEPTH) raise("RuntimeError", "maximum recursion depth exceeded", "Too many functions calling each other. A real board would run out of memory here.");
    const { code } = fn, slots: unknown[] = new Array(code.slots).fill(undefined), { inputs } = code, open = inputs.filter((i) => !i.named).length;
    const wants = () => { const need = inputs.filter((i, k) => !i.named && !fn.defaults[k]).length; return need === open ? `${open || "no"} input${open === 1 ? "" : "s"}` : `${need} to ${open} inputs`; };
    if (args.length > open && code.rest === null) raise("TypeError", `function takes ${open} positional arguments but ${args.length} were given`, `${fn.name}() takes ${wants()}, but this gives it ${args.length}${fn.owner ? ". The first one is always self, which Python fills in by itself." : ""}`);
    for (let i = 0; i < Math.min(args.length, open); i++) slots[i] = args[i];
    if (code.rest !== null) slots[code.rest] = new Tuple(args.slice(open));
    let extra: Dict | null = null;
    if (code.names !== null) slots[code.names] = extra = new Dict();
    for (const n in names) {
      const i = inputs.findIndex((x) => x.name === n);
      if (i < 0) { if (extra) extra.set(n, names[n]); else raise("TypeError", `unexpected keyword argument '${n}'`, `${fn.name}() has no input called "${n}"${inputs.length ? `. It has: ${inputs.map((x) => x.name).join(", ")}` : ""}`); continue; }
      if (slots[i] !== undefined) raise("TypeError", `function got multiple values for argument '${n}'`, `${fn.name}() gets "${n}" twice`);
      slots[i] = names[n];
    }
    for (let i = 0; i < inputs.length; i++) if (slots[i] === undefined) {
      if (fn.defaults[i] === undefined) raise("TypeError", `function missing required argument '${inputs[i].name}'`, `${fn.name}() also needs a value for "${inputs[i].name}"${fn.owner && i === 0 ? `. Call it on something made with ${fn.owner.name}().` : ""}`);
      slots[i] = fn.defaults[i];
    }
    for (const i of code.shared) slots[i] = { v: slots[i] } as Cell;
    const f: Frame = { fn, code, pc: 0, slots, base: this.stack.length, tries: [], held: [] };
    this.frames.push(f);
    return f;
  }
  /** Runs a function to its end before going on. Only for built-ins that need an answer. */
  call(fn: V, args: V[], names: Record<string, V> = {}): V {
    if (fn instanceof Native) return fn.run(args, names, this);
    if (fn instanceof Bound) { if (fn.fn instanceof Func || fn.fn instanceof Native) return this.call(fn.fn, [fn.self, ...args], names); return fn.fn(fn.self as never, args, names, this); }
    const before = this.inner, depth = this.frames.length, line = this.line;
    if (fn instanceof Func) this.enter(fn, args, names);
    else { this.stack.push(fn); this.begin(fn, args, names); if (this.frames.length === depth) return this.stack.pop() as V; }
    this.inner = depth;
    try {
      for (let n = 0; this.frames.length > depth; n++) {
        if (n > MAX_INNER) throw new CodeError("This function never finishes", this.line);
        if (this.wakeAt > this.time) this.time = this.wakeAt;
        if (this.waiting) raise("RuntimeError", "can't wait here", "This can't wait for something to happen, because another function is waiting for its answer");
        this.step();
      }
    } finally { this.inner = before; this.line = line; }
    return this.stack.pop() as V;
  }
  /** Calls whatever is on top of the stack, replacing it with the result, now or when its function returns. */
  private begin(fn: V, args: V[], names: Record<string, V>): void {
    const st = this.stack, spot = st.length - 1;
    if (fn instanceof Func) { st.pop(); this.enter(fn, args, names); return; }
    if (fn instanceof Bound) {
      if (fn.fn instanceof Func) { st.pop(); this.enter(fn.fn, [fn.self, ...args], names); return; }
      this.time += US_PER_CALL;
      const v = fn.fn instanceof Native ? fn.fn.run([fn.self, ...args], names, this) : fn.fn(fn.self as never, args, names, this);
      st[spot] = v; return;
    }
    if (fn instanceof Native) { this.time += US_PER_CALL + fn.us; st[spot] = fn.run(args, names, this); return; }
    if (fn instanceof Class) {
      const maker = fn.order.find((c) => c.native?.make);
      if (maker && (maker === fn || !maker.name.endsWith("object"))) { if (maker !== fn) raise("TypeError", "can't build on a built-in type", `ProtoLab can't build a class on top of ${maker.name}`); this.time += US_PER_CALL * 2; st[spot] = maker.native!.make!(args, names, this); return; }
      const made = new Instance(fn), init = fn.find("__init__");
      if (fn.extends(ERRORS.BaseException)) made.items.set("args", new Tuple(args));
      st[spot] = made;
      if (init instanceof Func) { st.pop(); this.enter(init, [made, ...args], names).after = () => made; return; }
      if ((args.length || Object.keys(names).length) && !fn.extends(ERRORS.BaseException)) raise("TypeError", "function takes 0 positional arguments", `${fn.name}() takes no inputs, because the class has no __init__`);
      return;
    }
    if (fn instanceof Thing && fn.cls.native!.call) { this.time += US_PER_CALL; st[spot] = fn.cls.native!.call(fn as never, args, names, this); return; }
    if (fn instanceof Instance) { const f = fn.cls.find("__call__"); if (f) { this.begin(new Bound(fn, f as Func, "__call__"), args, names); return; } }
    raise("TypeError", `'${typeName(fn)}' object isn't callable`, `The brackets try to run this as a function, but it is ${aType(fn)}${fn === null ? "" : ". Look for a variable with the same name as a function."}`);
  }

  // ---- names and attributes ----
  private missing(name: string): never {
    const said = plain(name), all = [...this.prog.globals.filter((_, i) => this.globals[i] !== undefined), ...Object.keys(this.builtins)], low = said.toLowerCase();
    const found = this.flavour.find?.(said);
    if (found) return raise("NameError", `name '${said}' isn't defined`, `There is nothing called "${said}" yet. Put "${found}" at the top.`);
    const libs = ["machine", "time", "random", "math", "Pin", "PWM", "ADC", "I2C"], fix = ({ true: "True", false: "False", none: "None", null: "None", nil: "None" } as Record<string, string>)[low];
    const near = all.find((n) => n.toLowerCase() === low) ?? all.find((n) => n.length > 3 && distance(n.toLowerCase(), low) === 1);
    return raise("NameError", `name '${said}' isn't defined`, fix ? `Python writes this as ${fix}, with a capital letter`
      : ["sleep", "sleep_ms", "sleep_us", "ticks_ms", "ticks_us"].includes(said) ? `There is nothing called "${said}" yet. Put "import time" at the top and write time.${said}(...).`
      : libs.includes(said) ? `There is nothing called "${said}" yet. Put "${/^[A-Z]/.test(said) ? `from machine import ${said}` : `import ${said}`}" at the top.`
      : `There is nothing called "${said}" yet. ${near && near !== said ? `Did you mean "${near}"?` : "Check the spelling, or give it a value first."}`);
  }
  private unset(name: string): never { return raise("NameError", `local variable '${plain(name)}' referenced before assignment`, `"${plain(name)}" has no value yet inside this function. If you mean the one outside, put "global ${plain(name)}" at the start of the function.`); }
  attribute(of: V, name: string): V {
    const v = this.lookup(of, name);
    if (v !== undefined) return v;
    if (of instanceof Module && of.absent[name]) return raise("AttributeError", `'module' object has no attribute '${name}'`, of.absent[name]);
    if (name === "__enter__") return raise("AttributeError", `'${typeName(of)}' object has no attribute '__enter__'`, `with only works on something that opens and closes, and this is ${aType(of)}`);
    const what = of instanceof Module ? `The ${of.name} library` : aType(of)[0].toUpperCase() + aType(of).slice(1), names = this.namesOf(of), near = names.find((n) => n.toLowerCase() === name.toLowerCase()) ?? names.find((n) => n.length > 2 && distance(n, name) === 1);
    return raise("AttributeError", of instanceof Module ? `'module' object has no attribute '${name}'` : `'${typeName(of)}' object has no attribute '${name}'`, `${of === null ? "This is None, which" : what} has no "${name}".${near ? ` Did you mean "${near}"?` : of instanceof Module ? " ProtoLab may not have it yet." : ""}`);
  }
  private namesOf(of: V): string[] {
    if (of instanceof Module) return Object.keys(of.items);
    if (of instanceof Instance) return [...of.items.keys(), ...of.cls.order.flatMap((c) => [...c.items.keys()])];
    return Object.keys((of instanceof Thing ? of.cls.native?.methods : METHODS_OF(of)) ?? {});
  }
  lookup(of: V, name: string): V | undefined {
    if (of instanceof Instance) {
      const own = of.items.get(name);
      if (own !== undefined) return own;
      const v = of.cls.find(name);
      if (v instanceof Func) return new Bound(of, v, name);
      if (v instanceof Native && v.name === "property") return this.call(v, [of]);
      if (v !== undefined) return v instanceof Native && v.name === "staticmethod" ? v.run([], {}, this) : v;
      return name === "__class__" ? of.cls : name === "__dict__" ? Dict.of(Object.fromEntries(of.items)) : undefined;
    }
    if (of instanceof Module) return of.items[name];
    if (of instanceof Thing) { const m = of.cls.native!.methods?.[name]; return m ? new Bound(of, m, name) : of.cls.native!.get?.(of as never, name); }
    if (of instanceof Class) { const v = of.find(name); if (v !== undefined) return v instanceof Native && v.name === "staticmethod" ? v.run([], {}, this) : v; return name === "__name__" ? of.name : undefined; }
    if (of instanceof Super) {
      const { order } = (of.self as Instance).cls;
      for (const c of order.slice(order.indexOf(of.after) + 1)) { const v = c.items.get(name); if (v !== undefined) return v instanceof Func ? new Bound(of.self, v, name) : v; }
      if (name === "__init__") return new Native("__init__", (args) => { if (of.self instanceof Instance && of.self.cls.extends(ERRORS.BaseException)) of.self.items.set("args", new Tuple(args)); return null; });
      return undefined;
    }
    if (of instanceof Func && name === "__name__") return of.name;
    const m = METHODS_OF(of)?.[name];
    return m ? new Bound(of, m, name) : undefined;
  }
  setAttribute(of: V, name: string, v: V) {
    if (of instanceof Instance) { of.items.set(name, v); return; }
    if (of instanceof Class && !of.native) { of.items.set(name, v); return; }
    if (of instanceof Module) { of.items[name] = v; return; }
    if (of instanceof Thing && of.cls.native!.set?.(of as never, name, v)) return;
    raise("AttributeError", `'${typeName(of)}' object has no attribute '${name}'`, `Nothing called "${name}" can be stored on ${aType(of)}`);
  }
  module(name: string): Module {
    const m = this.modules.get(name) ?? this.libraries(name, this);
    if (!m) return raise("ImportError", `no module named '${name}'`, `ProtoLab doesn't have a library called "${name}". It has machine, time, math, random, dht, ssd1306 and a few more, listed in the README.`);
    this.modules.set(name, m);
    return m;
  }

  // ---- one step ----
  private step() { this.time += US_PER_STEP; const f = this.frames[this.frames.length - 1]; try { this.exec(f, f.code.steps[f.pc++]); } catch (e) { this.guard(() => { throw e; }); } }
  private take(n: number): V[] { return this.stack.splice(this.stack.length - n, n) as V[]; }
  private args(n: number, names: string[] | null): [V[], Record<string, V>] {
    const all = this.take(n);
    if (!names) return [all, {}];
    const flat = all.slice(0, n - names.length), named: Record<string, V> = {};
    names.forEach((k, i) => { named[k] = all[flat.length + i]; });
    return [flat, named];
  }
  private exec(f: Frame, i: Step) {
    const st = this.stack as V[];
    this.line = i.line;
    switch (i.op) {
      case "local": { const v = f.slots[i.a as number] as V | undefined; if (v === undefined) this.unset(i.b as string); st.push(v!); return; }
      case "const": st.push(i.a as V); return;
      case "global": { let v = this.globals[i.a as number]; if (v === undefined) v = this.builtins[i.b as string]; if (v === undefined) this.missing(i.b as string); st.push(v!); return; }
      case "setlocal": f.slots[i.a as number] = st.pop()!; return;
      case "setglobal": this.globals[i.a as number] = st.pop()!; return;
      case "bin": { const b = st.pop()!, a = st.pop()!; st.push(binary(i.a as string, a, b, this, i.b as boolean)); return; }
      case "cmp": { const b = st.pop()!, a = st.pop()!; st.push(compare(i.a as string, a, b, this)); return; }
      case "jmp": f.pc = i.a as number; return;
      case "jf": if (!truth(st.pop()!, this)) f.pc = i.a as number; return;
      case "jt": if (truth(st.pop()!, this)) f.pc = i.a as number; return;
      case "callm": {
        const { name, names } = i.a as { name: string; names: string[] | null }, [args, named] = this.args(i.b as number, names), of = st[st.length - 1];
        // A library call straight on an object is by far the most common, so it skips making a bound method.
        const m: Method | undefined = of instanceof Thing ? of.cls.native!.methods?.[name] : of instanceof Instance || of instanceof Module || of instanceof Class || of instanceof Super ? undefined : METHODS_OF(of)?.[name];
        if (m) { this.time += US_PER_CALL; const spot = st.length - 1; st[spot] = m(of as never, args, named, this); return; }
        this.begin(this.attribute(of, name), args, named);
        return;
      }
      case "call": { const [args, named] = this.args(i.b as number, i.a as string[] | null); this.begin(st[st.length - 1], args, named); return; }
      case "callx": { const d = st.pop() as unknown as Dict, l = st.pop() as unknown as List, named: Record<string, V> = {}; for (const [k, v] of d.map.values()) named[String(k)] = v; this.begin(st[st.length - 1], l.items, named); return; }
      case "attr": st.push(this.attribute(st.pop()!, i.a as string)); return;
      case "item": { const at = st.pop()!, of = st.pop()!; st.push(getItem(of, at, this)); return; }
      case "next": { const v = (st[st.length - 1] as unknown as Iter).next(); if (v === undefined) { st.pop(); f.pc = i.a as number; } else st.push(v); return; }
      case "iter": st.push(iterate(st.pop()!, this)); return;
      case "pop": st.pop(); return;
      case "return": {
        const v = st.pop()!;
        st.length = f.base; this.frames.pop();
        if (f.code.kind === "module") return;
        const out = f.after ? f.after(v) : v;
        if (out !== undefined) st.push(out);
        return;
      }
      case "not": st.push(!truth(st.pop()!, this)); return;
      case "unary": st.push(unary(i.a as string, st.pop()!, this)); return;
      case "jfkeep": if (!truth(st[st.length - 1], this)) f.pc = i.a as number; else st.pop(); return;
      case "jtkeep": if (truth(st[st.length - 1], this)) f.pc = i.a as number; else st.pop(); return;
      case "setitem": { const at = st.pop()!, of = st.pop()!, v = st.pop()!; setItem(of, at, v, this); return; }
      case "setattr": { const of = st.pop()!, v = st.pop()!; this.setAttribute(of, i.a as string, v); return; }
      case "cell": { const { v } = f.slots[i.a as number] as Cell; if (v === undefined) this.unset(i.b as string); st.push(v!); return; }
      case "setcell": (f.slots[i.a as number] as Cell).v = st.pop()!; return;
      case "free": { const own = f.own?.get(i.b as string), v = own === undefined ? f.fn.cells[i.a as number].v : own; if (v === undefined) this.unset(i.b as string); st.push(v!); return; }
      case "setfree": f.fn.cells[i.a as number].v = st.pop()!; return;
      case "own": { const own = f.own!.get(i.b as string), all = this.globals[i.a as number], v = own !== undefined ? own : all !== undefined ? all : this.builtins[i.b as string]; if (v === undefined) this.missing(i.b as string); st.push(v!); return; }
      case "setown": f.own!.set(i.b as string, st.pop()!); return;
      case "dup": st.push(st[st.length - 1]); return;
      case "dup2": st.push(st[st.length - 2], st[st.length - 1]); return;
      case "swap": { const b = st.pop()!, a = st.pop()!; st.push(b, a); return; }
      case "roll3": { const c = st.pop()!, b = st.pop()!, a = st.pop()!; st.push(c, a, b); return; }
      case "list": st.push(new List(this.take(i.a as number))); return;
      case "tuple": st.push(new Tuple(this.take(i.a as number))); return;
      case "set": st.push(new PySet(this.take(i.a as number))); return;
      case "dict": { const all = this.take((i.a as number) * 2), d = new Dict(); for (let k = 0; k < all.length; k += 2) d.set(all[k], all[k + 1]); st.push(d); return; }
      case "append": { const v = st.pop()!; (st[st.length - 1] as unknown as List).items.push(v); return; }
      case "extend": { const v = st.pop()!; (st[st.length - 1] as unknown as List).items.push(...listOf(v, this)); return; }
      case "put": { const v = st.pop()!; (st[st.length - 1] as unknown as Dict).set(i.a as string, v); return; }
      case "merge": { const v = st.pop()!, d = st[st.length - 1] as unknown as Dict; if (!(v instanceof Dict)) raise("TypeError", "argument after ** must be a mapping", "Only a dictionary can come after **"); for (const [k, x] of (v as Dict).map.values()) d.set(k, x); return; }
      case "add": { const box = st[st.length - (i.a as number)], v = st.pop()!; if (box instanceof List) { if (box.items.length > 100_000) raise("MemoryError", "memory allocation failed", "That is more than the board's memory can hold"); box.items.push(v); } else (box as unknown as PySet).add(v); return; }
      case "add2": { const box = st[st.length - (i.a as number)] as unknown as Dict, v = st.pop()!, k = st.pop()!; box.set(k, v); return; }
      case "totuple": st.push(new Tuple((st.pop() as unknown as List).items)); return;
      case "toset": st.push(new PySet((st.pop() as unknown as List).items)); return;
      case "slice": { const step = st.pop()!, to = st.pop()!, from = st.pop()!; st.push(new Slice(from, to, step)); return; }
      case "format": { const spec = i.b ? (st.pop() as string) : "", v = st.pop()!; st.push(i.a === "r" ? format(repr(v, this), spec, this) : i.a ? format(str(v, this), spec, this) : format(v, spec, this)); return; }
      case "join": st.push(this.take(i.a as number).join("")); return;
      case "unpack": {
        const n = i.a as number, star = i.b as number, v = st.pop()!, all = listOf(v, this);
        if (star < 0 ? all.length !== n : all.length < n - 1) raise("ValueError", all.length > n ? "too many values to unpack" : `need more than ${all.length} values to unpack`, `There ${n === 1 ? "is 1 name" : `are ${n} names`} on the left and ${all.length} value${all.length === 1 ? "" : "s"} on the right`);
        const out = star < 0 ? all : [...all.slice(0, star), new List(all.slice(star, all.length - (n - star - 1))), ...all.slice(all.length - (n - star - 1))];
        for (let k = out.length - 1; k >= 0; k--) st.push(out[k]);
        return;
      }
      case "function": {
        const code = i.a as Code, { defaults, captures } = i.b as { defaults: boolean[]; captures: { free: boolean; i: number }[] }, given = this.take(defaults.filter(Boolean).length);
        st.push(new Func(code.name, code, defaults.map((d) => (d ? given.shift() : undefined)), captures.map((c) => (c.free ? f.fn.cells[c.i] : (f.slots[c.i] as Cell)))));
        return;
      }
      case "class": {
        const body = st.pop() as unknown as Func, bases = this.take(i.b as number).filter((b) => b !== this.builtins.object);
        for (const b of bases) if (!(b instanceof Class)) raise("TypeError", "a class can only build on another class", `${repr(b, this)} isn't a class, so nothing can build on it`);
        const own = new Map<string, V>(), frame = this.enter(body, [], {});
        frame.own = own;
        frame.after = () => { const c = new Class(i.a as string, bases as Class[], own); for (const v of own.values()) if (v instanceof Func) v.owner ??= c; else if (v instanceof Native && (v as Native & { inner?: Func }).inner) (v as Native & { inner: Func }).inner.owner ??= c; return c; };
        return;
      }
      case "import": { let m: V = this.module((i.a as string).split(".")[0]); if (!i.b) for (const p of (i.a as string).split(".").slice(1)) m = this.attribute(m, p); st.push(m); return; }
      case "from": { const m = this.module(i.a as string), v = m.items[i.b as string]; if (v === undefined) { if (m.absent[i.b as string]) raise("ImportError", `can't import name ${i.b}`, m.absent[i.b as string]); const near = Object.keys(m.items).find((n) => n.toLowerCase() === (i.b as string).toLowerCase() || distance(n, i.b as string) === 1); raise("ImportError", `can't import name ${String(i.b)}`, `The ${m.name} library has no "${String(i.b)}".${near ? ` Did you mean "${near}"?` : " ProtoLab may not have it yet."}`); } st.push(v); return; }
      case "try": f.tries.push({ to: i.a as number, depth: st.length, held: f.held.length }); return;
      case "endtry": f.tries.pop(); return;
      case "matches": {
        const want = st.pop()!, e = st.pop() as unknown as PyError, list = want instanceof Tuple ? want.items : [want];
        for (const c of list) if (!(c instanceof Class)) raise("TypeError", "exceptions must be classes", `except needs the name of a kind of error, such as OSError, not ${aType(c)}`);
        st.push(list.some((c) => e.value.cls.extends(c as Class))); return;
      }
      case "handling": { const e = st.pop() as unknown as PyError; f.held.push(e); st.push(e.value); return; }
      case "handled": f.held.pop(); return;
      case "reraise": throw st.pop();
      case "again": { const e = this.frames.toReversed().flatMap((x) => x.held.slice(-1))[0]; if (!e) raise("RuntimeError", "no active exception to reraise", "raise by itself only works inside an except block"); throw e; }
      case "raise": {
        let v: V = st.pop()!;
        if (v instanceof Class && v.extends(ERRORS.BaseException)) v = this.call(v, []);
        if (!(v instanceof Instance) || !v.cls.extends(ERRORS.BaseException)) raise("TypeError", "exceptions must derive from BaseException", `raise needs an error, such as ValueError("too far"), not ${aType(v)}`);
        throw new PyError(v as Instance);
      }
      case "failed": raise("AssertionError", i.a ? st.pop()! : "", i.a ? undefined : "This assert expected something that isn't true"); return;
      case "del": {
        const { i: at, name } = i.b as { i: number; name: string };
        const gone = i.a === "setlocal" ? f.slots[at] : i.a === "setcell" ? (f.slots[at] as Cell).v : i.a === "setfree" ? f.fn.cells[at].v : i.a === "setown" ? f.own!.get(name) : this.globals[at];
        if (gone === undefined) this.missing(name);
        if (i.a === "setlocal") f.slots[at] = undefined; else if (i.a === "setcell") (f.slots[at] as Cell).v = undefined; else if (i.a === "setfree") f.fn.cells[at].v = undefined; else if (i.a === "setown") f.own!.delete(name); else this.globals[at] = undefined;
        return;
      }
      case "delitem": { const at = st.pop()!, of = st.pop()!; delItem(of, at, this); return; }
      case "delattr": { const of = st.pop()!; if (!(of instanceof Instance) || !of.items.delete(i.a as string)) this.attribute(of, i.a as string); return; }
      default: throw new Error(`Unknown step ${i.op}`);
    }
  }
}

/** How many letters apart two words are, up to 2. */
export function distance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 1) return 2;
  let i = 0; while (i < a.length && a[i] === b[i]) i++;
  if (i === a.length && i === b.length) return 0;
  if (a.slice(i + 1) === b.slice(i + 1) || a.slice(i) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i)) return 1;
  return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2) ? 1 : 2;
}
