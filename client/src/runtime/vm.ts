import type { Scalar, Type } from "./cpp/parser";
import { CodeError } from "./errors";
import type { LibraryType } from "./libraries";
import type { Hardware, Native } from "./natives";
import { arith, toText, wrap, zero, type Value } from "./ops";

export type Instr = { line: number } & (
  | { op: "const"; v: Value } | { op: "new"; t: Type } | { op: "pop" } | { op: "dup" } | { op: "dup2" }
  | { op: "load" | "store"; global: boolean; slot: number }
  | { op: "inc"; global: boolean; slot: number; t: Scalar; delta: number; post: boolean }
  | { op: "index" } | { op: "setIndex" } | { op: "incIndex"; t: Scalar; delta: number; post: boolean }
  | { op: "bin"; k: string; t: Scalar } | { op: "neg" | "bitnot"; t: Scalar } | { op: "not" } | { op: "conv"; t: Scalar }
  | { op: "text"; t: Scalar; format: boolean } | { op: "concat" } | { op: "cmpText"; k: string } | { op: "charAt" }
  | { op: "jmp" | "jz" | "jnz"; to: number }
  | { op: "call"; fn: number; argc: number } | { op: "native"; fn: Native; argc: number } | { op: "ret" });
export interface CompiledFn { name: string; locals: number; code: Instr[] }
/** Pins a sketch names. `known` is false when any pin number is only decided while running. */
export interface PinUse { outputs: number[]; inputs: number[]; known: boolean; /** It includes a library that uses A4 and A5 for I2C. */ i2c?: boolean; /** The SDA and SCL pins it chose, where it has a choice. */ bus?: [sda: number, scl: number]; devices?: DeviceUse[]; /** On a Raspberry Pi: the analog chip's channels it reads. */ adc?: AdcUse[]; /** How RPi.GPIO was told to count pins. "none" when it never was. */ counting?: "BOARD" | "BCM" | "none"; /** The numbers it gave RPi.GPIO, before they become GPIO numbers. */ said?: number[] }
export interface AdcUse { line: number; channel?: number; /** Null when they are only decided while running. */ pins: { clock: number; mosi: number; miso: number; select: number } | null }
/** A screen or I2C part the sketch talks to. A value is undefined when it is only decided while running. An LCD entry with neither pins nor address marks a println(). */
export interface DeviceUse { type: LibraryType; line: number; address?: number; pins?: (number | undefined)[] }
export interface Compiled { fns: CompiledFn[]; globals: number; main: number; pins: PinUse }

/** What the simulator needs from whatever runs the code. */
export interface Runner {
  time: number; wakeAt: number; stop: number;
  waiting: ((until: number) => number | undefined) | null;
  run(until: number): void;
}
interface Frame { fn: CompiledFn; pc: number; locals: Value[] }

const US_PER_INSTR = 0.5; // about 8 cycles of a 16 MHz AVR
const MAX_DEPTH = 200; // roughly where 2 KB of RAM would run out

export class VM implements Runner {
  /** Virtual time in microseconds. */
  time = 0;
  wakeAt = 0;
  /** Where the current run() ends. Something booked for an earlier moment brings it forward. */
  stop = 0;
  /** Set by a call that has to wait for something to happen. Moves time on, at most to `until`, and returns the call's result once there is one. */
  waiting: ((until: number) => number | undefined) | null = null;
  private readonly globals: Value[];
  private readonly stack: Value[] = [];
  private readonly frames: Frame[] = [];

  /** `start` is the time on the clock when the board switches on. */
  constructor(private readonly prog: Compiled, private readonly hw: Hardware, start = 0) {
    this.time = this.wakeAt = start;
    this.globals = new Array(prog.globals).fill(0);
    this.enter(prog.main, 0, 0);
  }

  private enter(index: number, argc: number, line: number) {
    if (this.frames.length >= MAX_DEPTH) throw new CodeError("Too many functions calling each other. A real board would run out of memory and restart.", line);
    const fn = this.prog.fns[index];
    const locals: Value[] = new Array(fn.locals).fill(0);
    for (let i = argc - 1; i >= 0; i--) locals[i] = this.stack.pop()!;
    this.frames.push({ fn, pc: 0, locals });
  }

  private element(line: number): [Value[], number] {
    const i = this.stack.pop() as number, arr = this.stack.pop() as Value[];
    if (i < 0 || i >= arr.length)
      throw new CodeError(`Index ${i} is outside this array. It has ${arr.length} item${arr.length === 1 ? "" : "s"}, numbered 0 to ${arr.length - 1}.`, line);
    return [arr, i];
  }

  /** Runs until virtual time reaches `until`. Always returns, whatever the sketch does. */
  run(until: number) {
    const st = this.stack;
    this.stop = until;
    while (this.time < this.stop) {
      if (this.wakeAt > this.time) { this.time = Math.min(this.wakeAt, this.stop); continue; }
      if (this.waiting) {
        const v = this.waiting(this.stop);
        if (v !== undefined) { this.waiting = null; st[st.length - 1] = v; }
        continue;
      }
      const f = this.frames[this.frames.length - 1];
      const i = f.fn.code[f.pc++];
      this.time += US_PER_INSTR;
      switch (i.op) {
        case "const": st.push(i.v); break;
        case "new": st.push(zero(i.t)); break;
        case "pop": st.pop(); break;
        case "dup": st.push(st[st.length - 1]); break;
        case "dup2": st.push(st[st.length - 2], st[st.length - 1]); break;
        case "load": st.push((i.global ? this.globals : f.locals)[i.slot]); break;
        case "store": (i.global ? this.globals : f.locals)[i.slot] = st.pop()!; break;
        case "inc": {
          const vars = i.global ? this.globals : f.locals, old = vars[i.slot] as number;
          vars[i.slot] = wrap(old + i.delta, i.t);
          st.push(i.post ? old : vars[i.slot]);
          break;
        }
        case "index": { const [a, k] = this.element(i.line); st.push(a[k]); break; }
        case "setIndex": { const v = st.pop()!; const [a, k] = this.element(i.line); a[k] = v; st.push(v); break; }
        case "incIndex": { const [a, k] = this.element(i.line); const old = a[k] as number; a[k] = wrap(old + i.delta, i.t); st.push(i.post ? old : a[k]); break; }
        case "bin": {
          const b = st.pop() as number, a = st.pop() as number;
          if (b === 0 && i.t !== "float" && i.t !== "double" && (i.k === "/" || i.k === "%")) throw new CodeError("This divides by zero", i.line);
          st.push(arith(i.k, a, b, i.t));
          break;
        }
        case "neg": st.push(wrap(-(st.pop() as number), i.t)); break;
        case "bitnot": st.push(wrap(~(st.pop() as number), i.t)); break;
        case "not": st.push(st.pop() ? 0 : 1); break;
        case "conv": st.push(wrap(st.pop() as number, i.t)); break;
        case "text": { const fmt = i.format ? (st.pop() as number) : undefined; st.push(toText(st.pop()!, i.t, fmt)); break; }
        case "concat": { const b = st.pop() as string, a = st.pop() as string; st.push(a + b); break; }
        case "cmpText": { const b = st.pop() as string, a = st.pop() as string; st.push(arith(i.k, a < b ? -1 : a > b ? 1 : 0, 0, "i16")); break; }
        case "charAt": { const k = st.pop() as number, t = st.pop() as string; st.push(t.charCodeAt(k) || 0); break; }
        case "jmp": f.pc = i.to; break;
        case "jz": if (!st.pop()) f.pc = i.to; break;
        case "jnz": if (st.pop()) f.pc = i.to; break;
        case "call": this.enter(i.fn, i.argc, i.line); break;
        case "native": {
          const args = st.splice(st.length - i.argc, i.argc);
          this.time += i.fn.us ?? 0;
          try { st.push(i.fn.run(this.hw, args) ?? 0); } catch (e) { throw e instanceof CodeError ? new CodeError(e.message, i.line) : e; }
          break;
        }
        case "ret": this.frames.pop(); break; // the return value is already on the stack
      }
    }
  }
}
