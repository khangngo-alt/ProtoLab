import { CodeError } from "../errors";
import type { Native } from "../natives";
import { HEADERS, IR_DATA, LIBRARY, libraryOf, READING, type LibraryType } from "../libraries";
import { arith, sizeOf, wrap } from "../ops";
import type { Compiled, CompiledFn, Instr } from "../vm";
import { AVR, type Target } from "./target";
import { parse, type Decl, type Expr, type Fn, type Init, type Scalar, type Stmt, type Type } from "./parser";

type Sym = { global: boolean; slot: number; type: Type; isConst: boolean; value?: number; /** Starting value, and whether anything ever changes it. */ start?: number; changed?: boolean };
type Op<T = Instr> = T extends Instr ? Omit<T, "line"> : never;

const RANK: Partial<Record<Scalar, number>> = { bool: 0, char: 0, i8: 0, u8: 0, i16: 1, u16: 2, i32: 3, u32: 4, float: 5, double: 6 };
type Num = Exclude<Scalar, "void" | "String" | "cstr">;
const isNum = (t: Type): t is Num => typeof t === "string" && t in RANK;
const isText = (t: Type): t is "String" | "cstr" => t === "String" || t === "cstr";
const SHOWN: Record<Scalar, string> = { void: "void", bool: "bool", char: "char", i8: "int8_t", u8: "byte", i16: "int", u16: "unsigned int", i32: "long", u32: "unsigned long", float: "float", double: "double", String: "String", cstr: "text", ...(Object.fromEntries(Object.entries(LIBRARY).map(([t, l]) => [t, l.spoken])) as Record<LibraryType, string>) };
const SHOWN_WIDE: typeof SHOWN = { ...SHOWN, i16: "short", u16: "uint16_t", i32: "int", u32: "unsigned int" };

function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

export function compile(src: string, target: Target = AVR): Compiled {
  const { natives: NATIVES, serial: SERIAL, strings: STRING_METHODS, constants: CONSTANTS, wide, memory } = target;
  // Anything narrower than an int becomes one before any maths is done with it.
  const promote = (t: Scalar): Scalar => (RANK[t]! < RANK[target.int]! ? target.int : t);
  const common = (a: Scalar, b: Scalar): Scalar => { const [x, y] = [promote(a), promote(b)]; return RANK[x]! >= RANK[y]! ? x : y; };
  const typeName = (t: Type): string => (typeof t === "object" ? `an array of ${typeName(t.of)}` : (wide ? SHOWN_WIDE : SHOWN)[t]);
  const whole = (t: Scalar) => t !== "float" && t !== "double";
  let bus = target.bus as [number, number] | (() => (number | undefined)[]) | undefined;
  const prog = parse(src, target);
  const globals = new Map<string, Sym>();
  let globalCount = 0;
  const fnIndex = new Map<string, number>();
  const compiled: CompiledFn[] = [];
  const newGlobal = () => globalCount++;
  const uses: { out: boolean; value: () => number | undefined }[] = [];
  const devices: { type: LibraryType; line: number; address?: () => number | undefined; pins?: (() => number | undefined)[] }[] = [];

  for (const f of prog.fns) {
    if (fnIndex.has(f.name)) throw new CodeError(`There are two functions named ${f.name}`, f.line);
    if (Object.hasOwn(NATIVES, f.name)) throw new CodeError(`${f.name} is already an Arduino function. Pick another name.`, f.line);
    fnIndex.set(f.name, fnIndex.size);
  }
  for (const need of ["setup", "loop"]) if (!fnIndex.has(need)) throw new CodeError(`Every sketch needs a ${need}() function`, 1);

  class FnCompiler {
    code: Instr[] = [];
    slots = 0;
    scopes: Map<string, Sym>[] = [];
    breaks: number[][] = [];
    continues: number[][] = [];
    constructor(readonly ret: Scalar, readonly atGlobal = false) {}

    emit(line: number, i: Op): number { this.code.push({ ...i, line } as Instr); return this.code.length - 1; }
    jump(line: number, op: "jmp" | "jz" | "jnz", to = -1) { return this.emit(line, { op, to }); }
    land(at: number | number[], to = this.code.length) { for (const a of [at].flat()) (this.code[a] as { to: number }).to = to; }

    find(name: string): Sym | undefined {
      for (let i = this.scopes.length - 1; i >= 0; i--) { const s = this.scopes[i].get(name); if (s) return s; }
      return globals.get(name);
    }
    unknown(name: string, line: number, what: "variable" | "function"): never {
      if (Object.hasOwn(target.refused, name)) throw new CodeError(target.refused[name], line);
      const pool = what === "function"
        ? [...Object.keys(NATIVES), ...fnIndex.keys()]
        : [...Object.keys(CONSTANTS), "Serial", ...globals.keys(), ...this.scopes.flatMap((s) => [...s.keys()])];
      const best = pool.map((n) => ({ n, d: n.toLowerCase() === name.toLowerCase() ? 0 : distance(n, name) })).sort((a, b) => a.d - b.d)[0];
      const hint = best && best.d <= Math.min(2, name.length / 3) ? ` Did you mean ${best.n}? C++ cares about capital letters.` : what === "variable" ? ` Declare it first, for example: int ${name} = 0;` : "";
      throw new CodeError(what === "function" ? `ProtoLab doesn't know a function called ${name}.${hint}` : `${name} hasn't been declared.${hint}`, line);
    }

    /** Value known before running, for array sizes, enums and case labels. */
    constant(e: Expr): number | undefined {
      switch (e.k) {
        case "num": return e.v;
        case "id": return this.find(e.name)?.value ?? (this.find(e.name) || !Object.hasOwn(CONSTANTS, e.name) ? undefined : CONSTANTS[e.name].v);
        case "un": { const a = this.constant(e.a); return a === undefined ? undefined : e.op === "-" ? -a : e.op === "+" ? a : e.op === "~" ? ~a : a ? 0 : 1; }
        case "bin": {
          const a = this.constant(e.a), b = this.constant(e.b);
          return a === undefined || b === undefined || (b === 0 && "/%".includes(e.op)) ? undefined : arith(e.op, a, b, "i32");
        }
        case "sizeof": return this.sizeof(e.a, e.line);
        default: return undefined;
      }
    }
    sizeof(a: Expr | Type, line: number): number {
      if (typeof a === "string" || "of" in a) return sizeOf(a, wide);
      const scratch = this.code.length;
      const t = this.expr(a);
      this.code.length = scratch; // sizeof never runs its operand
      if (typeof t === "object" && t.len === null) throw new CodeError("sizeof can't measure an array passed into a function. Pass its length as well.", line);
      return sizeOf(t, wide);
    }

    convert(from: Type, to: Type, line: number) {
      if (typeof to === "object" || typeof from === "object") {
        if (typeof to === "object" && typeof from === "object" && JSON.stringify(strip(to)) === JSON.stringify(strip(from))) return;
        throw new CodeError(`Expected ${typeName(to)} but this is ${typeName(from)}`, line);
      }
      if (from === "void") throw new CodeError("This function doesn't return a value", line);
      if (from === to || to === "void" || (from === "cstr" && to === "String")) return;
      if (to === "String" && from === "char") { this.emit(line, { op: "text", t: from, format: false }); return; }
      if (isNum(from) && isNum(to)) { this.emit(line, { op: "conv", t: to }); return; }
      throw new CodeError(isText(to) ? `Expected text but this is ${typeName(from)}. Wrap it in String(...).` : `Expected a number but this is ${typeName(from)}`, line);
    }
    number(e: Expr): Scalar {
      const t = this.expr(e);
      if (!isNum(t)) throw new CodeError(t === "void" ? "This function doesn't return a value" : `Expected a number but this is ${typeName(t)}`, e.line);
      return t;
    }

    args(name: string, n: { args: Type[]; optional?: number }, args: Expr[], line: number) {
      const max = n.args.length, min = max - (n.optional ?? 0);
      if (args.length < min || args.length > max) throw new CodeError(`${name}() needs ${min === max ? min : `${min} to ${max}`} value${max === 1 ? "" : "s"} in its brackets but got ${args.length}`, line);
      args.forEach((a, i) => {
        const want = n.args[i];
        // These are handed over by address, so the library can use or fill in the original.
        if (want === "TwoWire" || want === "sensors_event_t") {
          const t = this.expr(a.k === "addr" ? a.a : a);
          if (t !== want) throw new CodeError(`${name}() needs ${want === "TwoWire" ? "&Wire" : "a sensors_event_t, like &a,"} here but this is ${typeName(t)}`, a.line);
          if (a.k !== "addr") throw new CodeError(`Put & in front of this, like ${want === "TwoWire" ? "&Wire" : `&${a.k === "id" ? a.name : "a"}`}. It lets the library ${want === "TwoWire" ? "use the original" : "fill in your variable"}.`, a.line);
          return;
        }
        this.convert(this.expr(a), want, a.line);
      });
    }

    expr(e: Expr): Type {
      const { line } = e;
      switch (e.k) {
        case "num": this.emit(line, { op: "const", v: e.v }); return e.t;
        case "str": this.emit(line, { op: "const", v: e.v }); return "cstr";
        case "id": {
          const s = this.find(e.name);
          if (s) { this.emit(line, { op: "load", global: s.global, slot: s.slot }); return s.type; }
          if (Object.hasOwn(CONSTANTS, e.name)) { this.emit(line, { op: "const", v: CONSTANTS[e.name].v }); return CONSTANTS[e.name].t; }
          if (fnIndex.has(e.name) || Object.hasOwn(NATIVES, e.name)) throw new CodeError(`${e.name} is a function. Add () to call it.`, line);
          return this.unknown(e.name, line, "variable");
        }
        case "comma": this.expr(e.a); this.emit(line, { op: "pop" }); return this.expr(e.b);
        case "sizeof": this.emit(line, { op: "const", v: this.sizeof(e.a, line) }); return target.uint;
        case "cast": {
          const t = this.expr(e.a);
          if (e.t === "void") return "void";
          this.convert(t, e.t, line);
          return e.t;
        }
        case "un": {
          const t = this.number(e.a);
          if (e.op === "!") { this.emit(line, { op: "not" }); return "bool"; }
          const r = promote(t);
          if (e.op === "~" && !whole(r)) throw new CodeError("~ only works on whole numbers", line);
          if (e.op !== "+") this.emit(line, { op: e.op === "-" ? "neg" : "bitnot", t: r });
          return r;
        }
        case "logic": {
          this.number(e.a);
          const skip = this.jump(line, e.op === "&&" ? "jz" : "jnz");
          this.number(e.b);
          this.emit(line, { op: "conv", t: "bool" });
          const end = this.jump(line, "jmp");
          this.land(skip);
          this.emit(line, { op: "const", v: e.op === "&&" ? 0 : 1 });
          this.land(end);
          return "bool";
        }
        case "cond": {
          this.number(e.c);
          const toB = this.jump(line, "jz");
          const ta = this.expr(e.a);
          const fixA = this.emit(line, { op: "conv", t: "void" });
          const end = this.jump(line, "jmp");
          this.land(toB);
          const tb = this.expr(e.b);
          if (isNum(ta) && isNum(tb)) {
            const t = ta === tb ? ta : common(ta, tb);
            (this.code[fixA] as { t: Scalar }).t = t;
            this.emit(line, { op: "conv", t });
            this.land(end);
            return t;
          }
          if (!isText(ta) || !isText(tb)) throw new CodeError("Both results of ? : must be the same kind of value", line);
          this.code[fixA] = { op: "jmp", to: fixA + 1, line };
          this.land(end);
          return ta === tb ? ta : "String";
        }
        case "bin": return this.binary(e.op, () => this.expr(e.a), () => this.expr(e.b), line);
        case "index": {
          const t = this.expr(e.a);
          this.convert(this.number(e.i), "i32", line);
          if (typeof t === "object") { this.emit(line, { op: "index" }); return t.of; }
          if (isText(t)) { this.emit(line, { op: "charAt" }); return "char"; }
          throw new CodeError("Only arrays and text can be used with [ ]", line);
        }
        case "assign": return this.assign(e);
        case "inc": {
          if (e.a.k === "index") {
            const t = this.element(e.a);
            if (!isNum(t)) throw new CodeError("++ and -- only work on numbers", line);
            this.emit(line, { op: "incIndex", t, delta: e.delta, post: e.post });
            return t;
          }
          const s = this.variable(e.a);
          if (!isNum(s.type)) throw new CodeError("++ and -- only work on numbers", line);
          this.emit(line, { op: "inc", global: s.global, slot: s.slot, t: s.type, delta: e.delta, post: e.post });
          return s.type;
        }
        case "addr": throw new CodeError("Pointers aren't supported in ProtoLab. & only works for &Wire and for sensor readings inside getEvent().", line);
        case "member": {
          let path = e.name, root = e.obj;
          while (root.k === "member") { path = `${root.name}.${path}`; root = root.obj; }
          const t = this.expr(root);
          if (t === "IrReceiver") {
            const key = path.replace(/^decodedIRData\./, ""), item = path !== key && Object.hasOwn(IR_DATA, key) ? IR_DATA[key] : undefined;
            if (!item) throw new CodeError(path.startsWith("decodedIRData") ? `A message from the remote has ${Object.keys(IR_DATA).map((x) => `.${x}`).join(", ")}, but not .${key}` : `.${e.name} needs () after it to run`, line);
            this.emit(line, { op: "native", fn: { args: [], ret: item.t, us: 1, run: (h) => item.of(h.irData()) }, argc: 1 });
            return item.t;
          }
          if (t !== "sensors_event_t") throw new CodeError(libraryOf(t) || t === "String" ? `.${e.name} needs () after it to run` : `.${e.name} doesn't work on ${typeName(t)}`, line);
          if (!Object.hasOwn(READING, path)) throw new CodeError(`A sensor reading has ${Object.keys(READING).map((x) => `.${x}`).join(", ")}, but not .${path}`, line);
          this.emit(line, { op: "const", v: READING[path] }); this.emit(line, { op: "index" });
          return "float";
        }
        case "call": return this.call(e.name, e.args, line);
        case "method": return this.method(e.obj, e.name, e.args, line);
      }
    }

    binary(op: string, left: () => Type, right: () => Type, line: number): Type {
      const ta = left();
      const fixA = this.emit(line, { op: "conv", t: "void" }); // patched once both types are known
      const tb = right();
      const patch = (i: Op) => { this.code[fixA] = { ...i, line } as Instr; };
      if (isText(ta) || isText(tb)) {
        if (ta !== "String" && tb !== "String") throw new CodeError('Wrap the first piece in String("...") before combining or comparing text', line);
        for (const t of [ta, tb]) if (typeof t !== "string" || t === "void") throw new CodeError(`Text can't be combined with ${typeName(t)}`, line);
        if (op !== "+" && !["==", "!=", "<", ">", "<=", ">="].includes(op)) throw new CodeError(`${op} doesn't work on text`, line);
        patch({ op: "text", t: ta as Scalar, format: false });
        this.emit(line, { op: "text", t: tb as Scalar, format: false });
        this.emit(line, op === "+" ? { op: "concat" } : { op: "cmpText", k: op });
        return op === "+" ? "String" : "bool";
      }
      if (!isNum(ta) || !isNum(tb)) throw new CodeError(`${op} needs a number on both sides`, line);
      const shift = op === "<<" || op === ">>";
      const t = shift ? promote(ta) : common(ta, tb);
      if (!whole(t) && ["%", "&", "|", "^", "<<", ">>"].includes(op)) throw new CodeError(`${op} only works on whole numbers`, line);
      patch({ op: "conv", t });
      if (!shift) this.emit(line, { op: "conv", t });
      this.emit(line, { op: "bin", k: op, t });
      return ["==", "!=", "<", ">", "<=", ">="].includes(op) ? "bool" : t;
    }

    variable(e: Expr): Sym {
      if (e.k !== "id") throw new CodeError("Only a variable can be changed here", e.line);
      const s = this.find(e.name);
      if (!s) {
        if (Object.hasOwn(CONSTANTS, e.name)) throw new CodeError(`${e.name} is a fixed Arduino value and can't be changed`, e.line);
        return this.unknown(e.name, e.line, "variable");
      }
      if (s.isConst) throw new CodeError(`${e.name} is const, so it can't be changed`, e.line);
      s.changed = true;
      return s;
    }
    /** Pushes an array and an index, ready for a write. Returns the element type. */
    element(e: Expr & { k: "index" }): Type {
      let root: Expr = e;
      while (root.k === "index") root = root.a;
      const s = this.variable(root);
      if (typeof s.type !== "object") throw new CodeError("Changing single characters of text isn't supported", e.line);
      const t = this.expr(e.a) as { of: Type };
      this.convert(this.number(e.i), "i32", e.line);
      return t.of;
    }
    assign(e: Expr & { k: "assign" }): Type {
      const { line, to } = e;
      if (to.k === "index") {
        const t = this.element(to);
        const from = e.op ? (this.emit(line, { op: "dup2" }), this.binary(e.op, () => (this.emit(line, { op: "index" }), t), () => this.expr(e.v), line)) : this.expr(e.v);
        this.convert(from, t, line);
        this.emit(line, { op: "setIndex" });
        return t;
      }
      const s = this.variable(to);
      if (typeof s.type === "object") throw new CodeError("A whole array can't be assigned at once. Copy it item by item.", line);
      const from = e.op ? this.binary(e.op, () => this.expr(to), () => this.expr(e.v), line) : this.expr(e.v);
      this.convert(from, s.type, line);
      this.emit(line, { op: "dup" });
      this.emit(line, { op: "store", global: s.global, slot: s.slot });
      return s.type;
    }

    /** Remembers which pin a call uses, so the Lab TA can compare the code with the wiring. */
    notePin(name: string, args: Expr[]) {
      if (!["pinMode", "digitalWrite", "analogWrite", "digitalRead", "analogRead", "tone", "pulseIn", "ledcAttach", "ledcWriteTone", "touchRead", "analogReadMilliVolts"].includes(name) || !args[0]) return;
      const mode = name === "pinMode" && args[1] ? this.constant(args[1]) : undefined;
      this.usesPin(args[0], name.endsWith("Write") || ["tone", "ledcAttach", "ledcWriteTone"].includes(name) || mode === 1, name === "analogRead");
    }
    /** A value that never changes, once the whole sketch has been read. */
    steady(e: Expr): () => number | undefined {
      const sym = e.k === "id" ? this.find(e.name) : undefined, fixed = this.constant(e);
      return () => fixed ?? (sym && !sym.changed ? sym.start : undefined);
    }
    usesPin(pin: Expr, out: boolean, analog = false) {
      const value = this.steady(pin);
      uses.push({ out, value: () => { const v = value(); return v !== undefined && analog && !wide && v < 8 ? v + 14 : v; } });
    }
    /** Remembers the pins and I2C address a library call names. */
    noteDevice(type: LibraryType, name: string, args: Expr[], line: number) {
      const { pin, address } = LIBRARY[type];
      if (pin?.in === name) { const all = pin.all ? args.slice(pin.after ?? 0) : args.slice(0, 1); for (const a of all) this.usesPin(a, pin.out); if (pin.all) devices.push({ type, line, pins: all.map((a) => this.steady(a)) }); }
      if (address?.in === name) { const a = args[address.arg]; devices.push({ type, line, address: a ? this.steady(a) : () => address.or }); }
    }
    /** Turns a print() call's arguments into text on the stack. */
    printed(args: Expr[], name: string, line: number) { if (args.length || name.endsWith("print")) this.textOf(args, name, line); else this.emit(line, { op: "const", v: "" }); }
    native(name: string, n: Native, args: Expr[], line: number): Type {
      this.args(name, n, args, line);
      this.emit(line, { op: "native", fn: n, argc: args.length });
      if (isNum(n.ret)) this.emit(line, { op: "conv", t: n.ret });
      return n.ret;
    }
    /** Turns one or two arguments (value, format) into text, as Serial.print and String() do. */
    textOf(args: Expr[], name: string, line: number) {
      if (args.length < 1 || args.length > 2) throw new CodeError(`${name}() takes a value and, optionally, a format`, line);
      const t = this.expr(args[0]);
      if (typeof t === "object" || t === "void") throw new CodeError(typeof t === "object" ? "Print array items one at a time with a loop" : "This function doesn't return a value to print", line);
      if (args[1]) this.convert(this.number(args[1]), "i16", line);
      this.emit(line, { op: "text", t, format: !!args[1] });
    }

    call(name: string, args: Expr[], line: number): Type {
      const index = fnIndex.get(name);
      if (index !== undefined) {
        const f = prog.fns[index];
        this.args(name, { args: f.params.map((p) => p.type) }, args, line);
        this.emit(line, { op: "call", fn: index, argc: args.length });
        return f.ret;
      }
      if (name === "String") {
        if (args.length) this.textOf(args, name, line);
        else this.emit(line, { op: "const", v: "" });
        return "String";
      }
      if (name === "abs" || name === "min" || name === "max" || name === "constrain") {
        const need = { abs: 1, min: 2, max: 2, constrain: 3 }[name];
        if (args.length !== need) throw new CodeError(`${name}() needs ${need} value${need > 1 ? "s" : ""} in its brackets but got ${args.length}`, line);
        const start = this.code.length;
        const t = args.map((a) => this.number(a)).reduce(common, target.int);
        this.code.length = start;
        for (const a of args) this.convert(this.number(a), t, line);
        const pick: Native["run"] = (_h, v) => {
          const [a, b, c] = v as number[];
          return name === "abs" ? Math.abs(a) : name === "min" ? Math.min(a, b) : name === "max" ? Math.max(a, b) : a < b ? b : a > c ? c : a;
        };
        this.emit(line, { op: "native", fn: { args: [], ret: t, run: pick }, argc: need });
        return t;
      }
      if (Object.hasOwn(NATIVES, name)) { this.notePin(name, args); return this.native(name, NATIVES[name], args, line); }
      return this.unknown(name, line, "function");
    }

    method(obj: Expr, name: string, args: Expr[], line: number): Type {
      if (obj.k === "id" && obj.name === "Serial" && !this.find("Serial")) {
        if (name === "print" || name === "println") {
          this.printed(args, `Serial.${name}`, line);
          const end = name === "println" ? "\r\n" : "";
          this.emit(line, { op: "native", fn: { args: [], ret: "void", us: 5, run: (h, [t]) => h.serialWrite(t + end) }, argc: 1 });
          return "void";
        }
        if (name === "write") {
          if (args.length !== 1) throw new CodeError("Serial.write() takes one value", line);
          const t = this.expr(args[0]);
          if (!isText(t) && !isNum(t)) throw new CodeError(`Serial.write() can't send ${typeName(t)}`, line);
          this.emit(line, { op: "text", t: isText(t) ? t : "char", format: false });
          this.emit(line, { op: "native", fn: { args: [], ret: "void", us: 5, run: (h, [x]) => h.serialWrite(x as string) }, argc: 1 });
          return "void";
        }
        if (Object.hasOwn(SERIAL, name)) return this.native(`Serial.${name}`, SERIAL[name], args, line);
        throw new CodeError(`Serial.${name}() isn't available in ProtoLab yet`, line);
      }
      const t = this.expr(obj), lib = libraryOf(t);
      if (lib) {
        const type = t as LibraryType;
        if (lib.print && (name === "print" || name === "println")) {
          this.printed(args, `.${name}`, line);
          const end = name === "println" ? "\r\n" : "", { print } = lib;
          if (end && type.startsWith("LiquidCrystal")) devices.push({ type, line });
          this.emit(line, { op: "native", fn: { args: [], ret: "void", us: 5, run: (h, [id, text]) => print(h, id as number, text + end) }, argc: 2 });
          return "void";
        }
        if (lib.data) throw new CodeError(`A sensor reading holds values, not functions. Leave out the () after ${name}.`, line);
        if (!Object.hasOwn(lib.methods, name)) {
          const near = Object.keys(lib.methods).find((m) => m.toLowerCase() === name.toLowerCase());
          throw new CodeError(near ? `Did you mean .${near}()? C++ cares about capital letters.` : `.${name}() isn't something ProtoLab's ${type === "TwoWire" ? "Wire" : type} can do. It has ${[...(lib.print ? ["print"] : []), ...Object.keys(lib.methods)].join(", ")}.`, line);
        }
        const m = lib.methods[name];
        if (type === "TwoWire" && name === "begin" && args.length) {
          if (!target.bus) throw new CodeError("Wire.begin() takes nothing in its brackets here. I2C always uses A4 and A5 on this board.", line);
          if (args.length < 2) throw new CodeError("Wire.begin() needs both pins, SDA first and then SCL, or none.", line);
          const at = args.map((a) => this.steady(a)); bus = () => at.map((x) => x());
        }
        this.args(name, m, args, line);
        this.noteDevice(type, name, args, line);
        this.emit(line, { op: "native", fn: m, argc: args.length + 1 });
        if (isNum(m.ret)) this.emit(line, { op: "conv", t: m.ret });
        return m.ret;
      }
      if (t !== "String") throw new CodeError(`.${name}() doesn't work on ${typeName(t)}`, line);
      if (!Object.hasOwn(STRING_METHODS, name)) throw new CodeError(`String.${name}() isn't available in ProtoLab yet`, line);
      const m = STRING_METHODS[name];
      this.args(name, m, args, line);
      this.emit(line, { op: "native", fn: m, argc: args.length + 1 });
      if (m.mutates) { const s = this.variable(obj); this.emit(line, { op: "store", global: s.global, slot: s.slot }); this.emit(line, { op: "const", v: 0 }); return "void"; }
      if (isNum(m.ret)) this.emit(line, { op: "conv", t: m.ret });
      return m.ret;
    }

    declare(d: Decl) {
      const scope = this.atGlobal ? globals : this.scopes[this.scopes.length - 1];
      if (scope.has(d.name) || (this.atGlobal && fnIndex.has(d.name))) throw new CodeError(`${d.name} is declared twice`, d.line);
      const lib = libraryOf(d.base);
      if (lib && !lib.data) {
        if (!this.atGlobal) throw new CodeError(`Create the ${d.base} above setup(), so it lasts for the whole sketch: ${lib.example}`, d.line);
        this.args(d.name, lib.create!, d.args!, d.line);
        this.noteDevice(d.base as LibraryType, "create", d.args!, d.line);
        this.emit(d.line, { op: "native", fn: lib.create!, argc: d.args!.length });
        const slot = newGlobal();
        this.emit(d.line, { op: "store", global: true, slot });
        scope.set(d.name, { global: true, slot, type: d.base, isConst: true });
        return;
      }
      let type: Type = d.base;
      if (d.dims.length) {
        const lens = d.dims.map((e, i) => {
          if (e) {
            const n = this.constant(e);
            if (n === undefined) throw new CodeError("An array's size must be a fixed number", d.line);
            if (n < 1 || n > memory.most) throw new CodeError(`An array can't have ${n} items here. The board has only ${memory.bytes} bytes of memory.`, d.line);
            return n;
          }
          if (i === 0 && d.init?.k === "list") return d.init.items.length;
          throw new CodeError(`Give the array ${d.name} a size, like ${d.name}[4]`, d.line);
        });
        type = lens.reduceRight<Type>((of, len) => ({ of, len }), d.base);
      }
      const global = this.atGlobal || d.isStatic;
      const sym: Sym = { global, slot: global ? newGlobal() : this.slots++, type, isConst: d.isConst };
      const once = d.isStatic && !this.atGlobal ? newGlobal() : null;
      let skip = -1;
      if (once !== null) { this.emit(d.line, { op: "load", global: true, slot: once }); skip = this.jump(d.line, "jnz"); }

      const { init } = d;
      if (typeof type === "object") {
        this.emit(d.line, { op: "new", t: type });
        if (init) this.fill(type, init, d.line);
      } else if (init) {
        const e = init.k === "list" ? init.items[0] : init;
        if (!e || e.k === "list" || (init.k === "list" && init.items.length > 1)) throw new CodeError(`${d.name} holds one value, not a list. Add [] to make it an array.`, d.line);
        if (global && isNum(type)) sym.start = this.constant(e);
        if (d.isConst && isNum(type)) { const v = this.constant(e); if (v !== undefined) sym.value = wrap(v, type); }
        this.convert(this.expr(e), type, d.line);
      } else {
        if (d.isConst) throw new CodeError(`${d.name} is const, so it needs a starting value`, d.line);
        this.emit(d.line, { op: "new", t: type });
      }
      this.emit(d.line, { op: "store", global, slot: sym.slot });
      if (once !== null) { this.emit(d.line, { op: "const", v: 1 }); this.emit(d.line, { op: "store", global: true, slot: once }); this.land(skip); }
      scope.set(d.name, sym);
    }
    /** Fills the array on top of the stack, leaving it there. */
    fill(t: { of: Type; len: number | null }, init: Init, line: number) {
      if (init.k !== "list") throw new CodeError("Start an array with a list in braces, like {1, 2, 3}", line);
      if (init.items.length > t.len!) throw new CodeError(`This list has ${init.items.length} items but the array holds ${t.len}`, line);
      init.items.forEach((item, i) => {
        this.emit(line, { op: "dup" });
        this.emit(line, { op: "const", v: i });
        if (typeof t.of === "object") { this.emit(line, { op: "index" }); this.fill(t.of, item, line); }
        else {
          if (item.k === "list") throw new CodeError("Too many braces in this list", line);
          this.convert(this.expr(item), t.of, item.line);
          this.emit(line, { op: "setIndex" });
        }
        this.emit(line, { op: "pop" });
      });
    }

    block(body: Stmt[]) { this.scopes.push(new Map()); for (const s of body) this.stmt(s); this.scopes.pop(); }
    loop(body: Stmt): number[] {
      this.breaks.push([]); this.continues.push([]);
      this.block([body]);
      this.land(this.continues.pop()!);
      return this.breaks.pop()!;
    }

    stmt(s: Stmt): void {
      const { line } = s;
      switch (s.k) {
        case "expr": this.expr(s.e); this.emit(line, { op: "pop" }); return;
        case "decl": s.ds.forEach((d) => this.declare(d)); return;
        case "block": this.block(s.body); return;
        case "if": {
          this.number(s.c);
          const no = this.jump(line, "jz");
          this.block([s.a]);
          if (!s.b) return this.land(no);
          const end = this.jump(line, "jmp");
          this.land(no);
          this.block([s.b]);
          return this.land(end);
        }
        case "while": {
          const top = this.code.length;
          this.number(s.c);
          const out = this.jump(line, "jz");
          const breaks = this.loop(s.body);
          this.jump(line, "jmp", top);
          return this.land([out, ...breaks]);
        }
        case "do": {
          const top = this.code.length;
          const breaks = this.loop(s.body);
          this.number(s.c);
          this.jump(line, "jnz", top);
          return this.land(breaks);
        }
        case "for": {
          this.scopes.push(new Map());
          if (s.init) this.stmt(s.init);
          const top = this.code.length;
          let out: number[] = [];
          if (s.c) { this.number(s.c); out = [this.jump(line, "jz")]; }
          const breaks = this.loop(s.body);
          if (s.step) { this.expr(s.step); this.emit(line, { op: "pop" }); }
          this.jump(line, "jmp", top);
          this.land([...out, ...breaks]);
          this.scopes.pop();
          return;
        }
        case "switch": {
          const slot = this.slots++;
          this.convert(this.number(s.v), "i32", line);
          this.emit(line, { op: "store", global: false, slot });
          const entries = s.cases.map((c) => {
            if (!c.v) return -1;
            const v = this.constant(c.v);
            if (v === undefined) throw new CodeError("case needs a fixed value, such as a number or a const", c.line);
            this.emit(c.line, { op: "load", global: false, slot });
            this.emit(c.line, { op: "const", v });
            this.emit(c.line, { op: "bin", k: "==", t: "i32" });
            return this.jump(c.line, "jnz");
          });
          const miss = this.jump(line, "jmp");
          this.breaks.push([]);
          this.scopes.push(new Map());
          let fallback = -1;
          s.cases.forEach((c, i) => {
            if (entries[i] >= 0) this.land(entries[i]);
            else fallback = this.code.length;
            c.body.forEach((b) => this.stmt(b));
          });
          this.scopes.pop();
          this.land(miss, fallback >= 0 ? fallback : this.code.length);
          return this.land(this.breaks.pop()!);
        }
        case "break": case "continue": {
          const list = s.k === "break" ? this.breaks : this.continues;
          if (!list.length) throw new CodeError(`${s.k} only works inside a loop${s.k === "break" ? " or switch" : ""}`, line);
          list[list.length - 1].push(this.jump(line, "jmp"));
          return;
        }
        case "return":
          if (s.v) {
            if (this.ret === "void") throw new CodeError("This function is void, so it can't return a value", line);
            this.convert(this.expr(s.v), this.ret, line);
          } else {
            if (this.ret !== "void") throw new CodeError("This function must return a value", line);
            this.emit(line, { op: "const", v: 0 });
          }
          this.emit(line, { op: "ret" });
      }
    }
  }

  const strip = (t: Type): unknown => (typeof t === "object" ? [strip(t.of)] : t);

  const main = new FnCompiler("void", true);
  const fixedValue = (name: string, v: number, line: number) => {
    const slot = newGlobal();
    main.emit(line, { op: "const", v });
    main.emit(line, { op: "store", global: true, slot });
    globals.set(name, { global: true, slot, type: target.int, isConst: true, value: v });
  };
  for (const h of new Set(prog.headers)) for (const [name, v] of Object.entries(HEADERS[h]?.constants ?? {})) fixedValue(name, v, 1);
  const i2c = prog.headers.some((h) => HEADERS[h]?.i2c);
  if (prog.headers.some((h) => HEADERS[h]?.types.includes("IrReceiver"))) globals.set("IrReceiver", { global: true, slot: newGlobal(), type: "IrReceiver", isConst: true });
  if (i2c) globals.set("Wire", { global: true, slot: newGlobal(), type: "TwoWire", isConst: true });
  let nextEnum = 0;
  for (const o of prog.order) {
    if ("decl" in o) { main.declare(o.decl); continue; }
    const e = prog.enums[o.enumIndex];
    const v = e.v ? main.constant(e.v) : o.enumIndex > 0 ? nextEnum : 0;
    if (v === undefined) throw new CodeError("An enum value must be a fixed number", e.line);
    if (globals.has(e.name)) throw new CodeError(`${e.name} is declared twice`, e.line);
    fixedValue(e.name, v, e.line);
    nextEnum = v + 1;
  }

  prog.fns.forEach((f: Fn) => {
    const c = new FnCompiler(f.ret);
    c.scopes.push(new Map(f.params.map((p, i) => [p.name, { global: false, slot: i, type: p.type, isConst: false }])));
    c.slots = f.params.length;
    c.block(f.body);
    c.emit(f.line, { op: "new", t: f.ret });
    c.emit(f.line, { op: "ret" });
    compiled.push({ name: f.name, locals: c.slots, code: c.code });
  });

  main.emit(1, { op: "call", fn: fnIndex.get("setup")!, argc: 0 });
  main.emit(1, { op: "pop" });
  const top = main.emit(1, { op: "call", fn: fnIndex.get("loop")!, argc: 0 });
  main.emit(1, { op: "pop" });
  main.jump(1, "jmp", top);
  compiled.push({ name: "main", locals: main.slots, code: main.code });
  const listed = (out: boolean) => [...new Set(uses.filter((u) => u.out === out).flatMap((u) => u.value() ?? []))].sort((a, b) => a - b);
  const chosen = typeof bus === "function" ? bus() : bus, known = i2c && chosen?.every((x) => x !== undefined) ? { bus: chosen as [number, number] } : {};
  const pins = { outputs: listed(true), inputs: listed(false), known: uses.every((u) => u.value() !== undefined),
    ...(i2c && { i2c }), ...known, ...(devices.length && { devices: devices.map((d) => ({ type: d.type, line: d.line, ...(d.address && { address: d.address() }), ...(d.pins && { pins: d.pins.map((x) => x()) }) })) }) };
  return { fns: compiled, globals: globalCount, main: compiled.length - 1, pins };
}
