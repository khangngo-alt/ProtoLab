import { gpioAt, POSITION } from "../../parts/pi4";
import { OledDriver } from "../oled";
import { inputs, need } from "./builtins";
import type { BoardHardware } from "./modules";
import {
  aType, Bound, Class, ERRORS, flt, Func, int, isInt, List, listOf, makeError, Module, Native, Dict, PyError, raise, real, str, Thing, truth, Tuple,
  type Caller, type Method, type Run, type V,
} from "./objects";
import type { Machine } from "./vm";

const fn = (name: string, run: Run, us = 0) => new Native(name, run, us);
const hex = (n: number) => `0x${n.toString(16).padStart(2, "0")}`;
const kind = (name: string, ...on: Class[]) => new Class(name, on, new Map());
const ZERO_ERROR = kind("GPIOZeroError", ERRORS.Exception), IN_USE = kind("GPIOPinInUse", ZERO_ERROR), BAD_VALUE = kind("OutputDeviceBadValue", ZERO_ERROR, ERRORS.ValueError), BAD_PIN = kind("PinInvalidPin", ZERO_ERROR, ERRORS.ValueError), CLOSED = kind("DeviceClosed", ZERO_ERROR), NO_PIN = kind("GPIOPinMissing", ZERO_ERROR, ERRORS.ValueError);
function fail(cls: Class, text: string, hint: string): never { throw new PyError(makeError(cls, [text]), hint); }

/** Something that happens at a set time while the program does other things. `run` gives the microseconds until the next time, or null when it's done. */
class Task {
  at: number;
  constructor(private readonly vm: Machine, us: number, private readonly run: () => number | null) { this.at = vm.time + us; vm.alarms.add(this); vm.schedule(); }
  ring() { if (this.at > this.vm.time) return; const next = this.run(); if (next === null) this.cancel(); else if (this.at !== Infinity) this.at += Math.max(1, next); }
  cancel() { this.at = Infinity; this.vm.alarms.delete(this); this.vm.schedule(); }
}
/** Holds the program here until `done` has an answer. Time runs out after `seconds`, if they are given. */
function hold(vm: Caller, done: () => V | undefined, seconds: V | undefined = null, late: V = false): V {
  const m = vm as Machine, limit = seconds === null || seconds === undefined ? Infinity : m.time + real(seconds, "the timeout") * 1e6; let found: V = null;
  m.waiting = (until) => { const v = done(); if (v !== undefined) { found = v; return 1; } if (m.time >= limit) { found = late; return 1; } m.time = Math.min(until, limit); };
  m.answer = () => found;
  return null;
}
/** Checks that a value can be called later, and explains the usual slip. */
function callable(v: V, name: string, vm: Caller): V {
  if (v !== null && !(vm as Machine).callable(v)) raise("ValueError", "value must be None or a callable", `${name} needs a function's name without brackets: ${name} = pressed, not ${name} = pressed(). This is ${aType(v)}.`);
  return v;
}
/** gpiozero hands over the device only to functions that take an input. */
const wantsDevice = (f: V): boolean => { const own = f instanceof Func ? f : f instanceof Bound && f.fn instanceof Func ? f.fn : null; return !!own && own.code.inputs.filter((i) => !i.named).length > (own === f ? 0 : 1); };

const NOTES: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
function pitch(v: V): number {
  if (typeof v === "string") {
    const m = /^([A-G])([#♯b♭]?)(\d)$/.exec(v);
    if (!m) return raise("ValueError", `invalid note specification: ${v}`, `A note is written like "A4" or "C#5", and this is "${v}"`);
    return 440 * 2 ** ((NOTES[m[1]] + (/[#♯]/.test(m[2]) ? 1 : m[2] ? -1 : 0) + (Number(m[3]) + 1) * 12 - 69) / 12);
  }
  const n = real(v, "a tone");
  return n >= 0 && n < 128 ? 440 * 2 ** ((n - 69) / 12) : n;
}

/** What pins are taken, and by what. */
interface Zero { hw: BoardHardware; open: Map<number, Device>; all: Set<Device> }
type Make = (args: V[], names: Record<string, V>, vm: Machine) => V;

abstract class Device extends Thing {
  closed = false;
  constructor(readonly zero: Zero, readonly cls: Class, readonly pins: number[], /** Other devices may use these pins too. */ shared = false) {
    super();
    for (const p of pins) {
      const by = zero.open.get(p);
      if (by && !shared) fail(IN_USE, `pin GPIO${p} is already in use by ${by.repr()}`, `GPIO${p} is already used by another ${by.cls.name}. Each pin can belong to one thing at a time, so change one of the numbers, or make the device once, above your loop.`);
    }
    if (!shared) for (const p of pins) zero.open.set(p, this);
    zero.all.add(this);
  }
  get hw() { return this.zero.hw; }
  /** Whether the program ending would switch something off. */
  abstract busy(): boolean;
  abstract value(): V;
  abstract release(): void;
  get(name: string): V | undefined {
    if (name === "closed") return this.closed;
    if (this.closed) return fail(CLOSED, `${this.cls.name} is closed or uninitialized`, `This ${this.cls.name} was closed, so it can't be used any more`);
    switch (name) { case "value": return this.value(); case "is_active": return truth(this.value(), null as never); case "pin": return this.pins.length === 1 ? new PinName(this.pins[0]) : undefined; case "values": return new Values(this); }
    return undefined;
  }
  set(_name: string, _v: V, _vm?: Caller): boolean { return false; }
  close() { if (this.closed) return; this.release(); this.closed = true; for (const p of this.pins) if (this.zero.open.get(p) === this) { this.zero.open.delete(p); this.hw.pwmOff(p); this.hw.pinMode(p, 0); } this.zero.all.delete(this); }
  repr() { return `<gpiozero.${this.cls.name} object on pin${this.pins.length === 1 ? "" : "s"} ${this.pins.map((p) => `GPIO${p}`).join(", ")}, is_active=${this.closed ? "False" : str(this.get("is_active")!, null as never)}>`; }
}
/** A pin by name, as `led.pin` and board.D4 give it. */
class PinName extends Thing { readonly cls = PIN_NAME; constructor(readonly n: number) { super(); } repr() { return `GPIO${this.n}`; } }
const PIN_NAME: Class = new Class("Pin", [], new Map(), { methods: {}, get: (p: PinName, name) => (name === "number" || name === "id" ? p.n : undefined) });
class Values extends Thing { readonly cls = VALUES; constructor(readonly of: Device) { super(); } }
const VALUES: Class = new Class("values", [], new Map(), { methods: {} });

/** Anything whose value a program sets. */
abstract class Settable extends Device {
  private feed: Task | null = null; from: V = null; private delay = 0.01;
  machine: Machine | null = null;
  abstract accept(v: V): void;
  release() { this.feed?.cancel(); this.feed = null; }
  get(name: string): V | undefined { return name === "source" ? this.from : name === "source_delay" ? flt(this.delay) : super.get(name); }
  set(name: string, v: V): boolean {
    if (name === "value") { this.accept(v); return true; }
    if (name === "source_delay") { this.delay = real(v, "source_delay"); return true; }
    if (name !== "source") return false;
    this.feed?.cancel(); this.feed = null; this.from = v;
    if (v === null) return true;
    const from = v instanceof Values ? v.of : v;
    if (!(from instanceof Device)) return raise("TypeError", "source must be a device or its values", `source follows another gpiozero device: led.source = pot. This is ${aType(v)}.`);
    this.accept(from.value());
    this.feed = new Task(this.machine!, this.delay * 1e6, () => { if (!from.closed) this.accept(from.value()); return Math.max(0.001, this.delay) * 1e6; });
    return true;
  }
}

type Step = [levels: number[], us: number];
const FADES_A_SECOND = 25;
const mix = (a: number[], b: number[], k: number) => a.map((x, i) => x + (b[i] - x) * k);
function flashes(on: number[], off: number[], [onTime, offTime, fadeIn, fadeOut]: number[]): Step[] {
  const fade = (from: number[], to: number[], s: number): Step[] => { const n = Math.floor(FADES_A_SECOND * s); return Array.from({ length: n }, (_, i) => [mix(from, to, i / n), 1e6 / FADES_A_SECOND]); };
  const all = [...fade(off, on, fadeIn), [on, onTime * 1e6] as Step, ...fade(on, off, fadeOut), [off, offTime * 1e6] as Step].filter(([, us]) => us > 0);
  return all.length ? all : [[on, 1000], [off, 1000]];
}
/** One or more pins that switch or fade: every light, buzzer and motor. */
class Output extends Settable {
  v: number[]; show: Task | null = null;
  constructor(zero: Zero, cls: Class, pins: number[], readonly high: boolean, readonly fades: boolean, readonly hz: number, start: number[] | null) {
    super(zero, cls, pins);
    this.v = start ?? pins.map((p) => (high === !!zero.hw.level(p) ? 1 : 0));
    if (fades) for (const p of pins) zero.hw.pwm(p, { hz, duty: high ? 0 : 1 }); else for (const p of pins) zero.hw.pinMode(p, 1);
    if (start) this.put(start);
  }
  put(v: number[]) { this.v = v; v.forEach((x, i) => { const out = this.high ? x : 1 - x; if (this.fades) this.hw.pwm(this.pins[i], { duty: out }); else this.hw.digitalWrite(this.pins[i], out > 0 ? 1 : 0); }); }
  /** Stops any blinking first, as every direct command does. */
  now(v: number[]) { this.show?.cancel(); this.show = null; this.put(v); }
  value(): V { return this.pins.length === 1 ? (this.fades ? flt(this.v[0]) : this.v[0]) : new Tuple(this.v.map((x) => (this.fades ? flt(x) : x))); }
  level(v: V): number {
    if (!this.fades) return truth(v, null as never) ? 1 : 0;
    const x = real(v, "the value");
    return x >= 0 && x <= 1 ? x : fail(BAD_VALUE, "PWM value must be between 0 and 1", `The value goes from 0 (off) to 1 (fully on), and this gives ${str(v, null as never)}${x > 1 && x <= 255 ? ". For a number out of 255, divide it by 255." : ""}`);
  }
  accept(v: V) {
    if (this.pins.length === 1) { this.now([this.level(v)]); return; }
    const all = v instanceof Tuple || v instanceof List ? v.items : null;
    if (all?.length !== this.pins.length) raise("ValueError", "RGB value must be 3 numbers", `A colour is three numbers from 0 to 1: (1, 0, 0) is red. This is ${aType(v)}.`);
    this.now(all!.map((x) => this.level(x)));
  }
  cycle(steps: Step[], n: V | undefined, background: boolean, vm: Machine): V {
    this.show?.cancel();
    const turns = n === null || n === undefined ? Infinity : int(n, "n"), end = this.v.map(() => 0);
    let at = 0, left = turns;
    if (turns < 1) { this.now(end); return null; }
    this.put(steps[0][0]);
    const task: Task = new Task(vm, steps[0][1], () => {
      if (++at === steps.length) { at = 0; if (--left < 1) { this.put(end); this.show = null; return null; } }
      this.put(steps[at][0]); return steps[at][1];
    });
    this.show = task;
    return background ? null : hold(vm, () => (this.show === task ? undefined : null));
  }
  get(name: string): V | undefined { return name === "is_lit" ? super.get("is_active") : name === "value" || name === "is_active" ? (super.get("closed"), name === "value" ? super.get(name) : !this.closed && this.v.some((x) => x > 0)) : super.get(name); }
  set(name: string, v: V): boolean {
    if (this.pins.length === 3 && name === "color") { this.accept(v); return true; }
    const i = this.pins.length === 3 ? ["red", "green", "blue"].indexOf(name) : -1;
    if (i >= 0) { this.now(this.v.map((x, k) => (k === i ? this.level(v) : x))); return true; }
    return super.set(name, v);
  }
  release() { super.release(); this.now(this.v.map(() => 0)); }
  busy() { return !!this.show || this.from !== null || this.v.some((x) => x > 0); }
}
class MotorThing extends Output {
  constructor(zero: Zero, cls: Class, pins: number[], fades: boolean, readonly enable: number | null) { super(zero, cls, pins, true, fades, 100, [0, 0]); if (enable !== null) { zero.open.set(enable, this); this.pins.push(enable); zero.hw.pinMode(enable, 1); zero.hw.digitalWrite(enable, 1); } }
  value(): V { const d = this.v[0] - this.v[1]; return this.fades ? flt(d) : d; }
  drive(speed: number) { if (!(Math.abs(speed) <= 1)) fail(BAD_VALUE, "Motor value must be between -1 and 1", `A motor's speed goes from 0 to 1, and this gives ${speed}${Math.abs(speed) <= 100 ? ". For a percentage, divide it by 100." : ""}`); if (!this.fades && ![0, 1].includes(Math.abs(speed))) fail(BAD_VALUE, "Motor value must be -1, 0, or 1", "With pwm=False this motor is only on or off"); this.now([Math.max(0, speed), Math.max(0, -speed)]); }
  accept(v: V) { this.drive(real(v, "the speed")); }
}
class Tune extends Settable {
  tone: number | null = null;
  constructor(zero: Zero, cls: Class, pin: number, readonly mid: number, readonly octaves: number) { super(zero, cls, [pin]); zero.hw.pwm(pin, { duty: 0 }); }
  play(hz: number | null) {
    const { mid, octaves } = this;
    if (hz !== null && (hz < (mid / 2 ** octaves) * 0.999 || hz > mid * 2 ** octaves * 1.001)) raise("ValueError", "tone is out of the device's range", `This buzzer was set up for ${Math.round(mid / 2 ** octaves)} to ${Math.round(mid * 2 ** octaves)} Hz, and this asks for ${Math.round(hz)}. For a wider range: TonalBuzzer(${this.pins[0]}, octaves=${Math.min(4, Math.ceil(Math.abs(Math.log2(Math.max(1, hz) / mid))))}).`);
    this.tone = hz; this.hw.pwm(this.pins[0], hz === null ? { duty: 0 } : { hz, duty: 0.5 });
  }
  value(): V { return this.tone === null ? null : flt(Math.log2(this.tone / this.mid) / this.octaves); }
  accept(v: V) { if (v === null) { this.play(null); return; } const x = real(v, "the value"); if (Math.abs(x) > 1) raise("ValueError", "value must be between -1 and 1", "The value goes from -1 (lowest) to 1 (highest)"); this.play(this.mid * 2 ** (x * this.octaves)); }
  get(name: string): V | undefined { return name === "is_active" ? this.tone !== null : name === "tone" ? (this.tone === null ? null : flt(this.tone)) : name === "octaves" ? this.octaves : super.get(name); }
  release() { super.release(); this.play(null); }
  busy() { return this.tone !== null || this.from !== null; }
}
class ServoThing extends Settable {
  v: number | null = null;
  constructor(zero: Zero, cls: Class, pin: number, readonly least: number, readonly most: number, readonly frame: number, readonly angles: [number, number] | null) {
    super(zero, cls, [pin]);
    if (least >= most) raise("ValueError", "min_pulse_width must be less than max_pulse_width", "min_pulse_width has to be the smaller of the two");
    if (most >= frame) raise("ValueError", "max_pulse_width must be less than frame_width", "Pulse widths are in seconds: 1.5 milliseconds is 0.0015");
  }
  move(v: number | null) { if (v !== null && !(Math.abs(v) <= 1.0001)) fail(BAD_VALUE, "Servo value must be between -1 and 1, or None", `A servo's value goes from -1 to 1, and this gives ${v}${this.angles ? "" : ". To use degrees, use AngularServo."}`); this.v = v; this.hw.pwm(this.pins[0], v === null ? { duty: 0 } : { hz: 1 / this.frame, duty: (this.least + ((v + 1) / 2) * (this.most - this.least)) / this.frame }); }
  value(): V { return this.v === null ? null : flt(this.v); }
  accept(v: V) { this.move(v === null ? null : real(v, "the value")); }
  turn(v: V) {
    const [a, b] = this.angles!; if (v === null) { this.move(null); return; }
    const x = real(v, "the angle");
    if (x < Math.min(a, b) || x > Math.max(a, b)) fail(BAD_VALUE, `Servo angle must be between ${a} and ${b}, or None`, `This servo was set up for ${a} to ${b} degrees, and this asks for ${x}. For 0 to 180, create it with min_angle=0, max_angle=180.`);
    this.move(((x - a) / (b - a)) * 2 - 1);
  }
  get(name: string): V | undefined {
    if (this.angles) { const [a, b] = this.angles; if (name === "angle") return this.v === null ? null : flt(a + ((this.v + 1) / 2) * (b - a)); if (name === "min_angle") return flt(a); if (name === "max_angle") return flt(b); }
    return name === "is_active" ? this.v !== null : name === "pulse_width" ? (this.v === null ? null : flt(this.least + ((this.v + 1) / 2) * (this.most - this.least))) : name === "min_pulse_width" ? flt(this.least) : name === "max_pulse_width" ? flt(this.most) : name === "frame_width" ? flt(this.frame) : super.get(name);
  }
  set(name: string, v: V): boolean { if (name === "angle" && this.angles) { this.turn(v); return true; } return super.set(name, v); }
  release() { super.release(); this.v = null; this.hw.pwm(this.pins[0], { duty: 0 }); }
  busy() { return this.v !== null || this.from !== null; }
}

/** What each kind of input calls "on" and "off". */
interface Words { when: string; whenNot: string; is: string; wait: string; waitNot: string }
const ANY: Words = { when: "when_activated", whenNot: "when_deactivated", is: "is_active", wait: "wait_for_active", waitNot: "wait_for_inactive" };
abstract class Sensed extends Device {
  readonly jobs: { on: V; off: V; held: V } = { on: null, off: null, held: null };
  protected since: number;
  constructor(zero: Zero, cls: Class, pins: number[], readonly words: Words, readonly vm: Machine) { super(zero, cls, pins); this.since = vm.time; }
  abstract active(): boolean;
  protected tell(f: V) { if (f !== null) this.vm.interrupt(f, wantsDevice(f) ? [this] : []); }
  protected changed(on: boolean) { this.since = this.vm.time; this.tell(on ? this.jobs.on : this.jobs.off); }
  value(): V { return this.active() ? 1 : 0; }
  wait(on: boolean, seconds: V | undefined) { return hold(this.vm, () => (this.active() === on ? true : undefined), seconds); }
  private job(name: string): keyof Sensed["jobs"] | null { const { when, whenNot } = this.words; return name === when || name === ANY.when ? "on" : name === whenNot || name === ANY.whenNot ? "off" : name === "when_held" && this instanceof InputThing && this.held ? "held" : null; }
  get(name: string): V | undefined {
    const j = this.job(name); if (j) return this.jobs[j];
    if (name === this.words.is || name === "is_active") return this.active();
    if (name === "active_time" || name === "inactive_time") return this.active() === (name === "active_time") ? flt((this.vm.time - this.since) / 1e6) : null;
    return super.get(name);
  }
  set(name: string, v: V): boolean {
    const j = this.job(name); if (!j) return false;
    if (v === null && this.jobs[j] === null) this.hw.report({ rule: "callback-none", severity: "warning", title: `${name} was given nothing`, message: `${name} needs the name of a function to run later. With brackets, as in ${name} = hello(), the function runs once straight away and its answer, None, is what gets stored. Leave the brackets off: ${name} = hello.` });
    this.jobs[j] = callable(v, name, this.vm); return true;
  }
  busy() { return Object.values(this.jobs).some((f) => f !== null); }
  release() { this.jobs.on = this.jobs.off = this.jobs.held = null; }
}
class InputThing extends Sensed {
  private last: boolean; private quiet = -Infinity; private timer: Task | null = null; private isHeld = false; private heldAt = 0;
  constructor(zero: Zero, cls: Class, pin: number, words: Words, vm: Machine, readonly pull: boolean | null, readonly on: 0 | 1, readonly bounce: number, readonly held: { time: number; again: boolean } | null) {
    super(zero, cls, [pin], words, vm);
    zero.hw.pinMode(pin, pull === null ? 0 : pull ? 2 : 3);
    this.last = zero.hw.digitalRead(pin) === on;
    zero.hw.watch(pin, (level) => {
      if (vm.time < this.quiet) return;
      const now = level === on; if (now === this.last) return;
      this.last = now; this.quiet = vm.time + this.bounce * 1e6; this.isHeld = false; this.timer?.cancel(); this.timer = null;
      this.changed(now);
      if (now && this.held) this.timer = new Task(vm, this.held.time * 1e6, () => { if (!this.isHeld) this.heldAt = vm.time; this.isHeld = true; this.tell(this.jobs.held); return this.held!.again ? this.held!.time * 1e6 : null; });
    });
  }
  active() { return this.hw.digitalRead(this.pins[0]) === this.on; }
  get(name: string): V | undefined { return name === "pull_up" ? this.pull : !this.held ? super.get(name) : name === "is_held" ? this.isHeld : name === "held_time" ? (this.isHeld ? flt((this.vm.time - this.heldAt) / 1e6) : null) : name === "hold_time" ? flt(this.held.time) : name === "hold_repeat" ? this.held.again : super.get(name); }
  set(name: string, v: V): boolean { if (this.held && name === "hold_time") { this.held.time = real(v, "hold_time"); return true; } if (this.held && name === "hold_repeat") { this.held.again = truth(v, this.vm); return true; } return super.set(name, v); }
  release() { super.release(); this.timer?.cancel(); this.hw.watch(this.pins[0], null); }
}
/** Metres a sound travels in a microsecond, there and back. */
const M_PER_US = 343.26 / 2 / 1e6;
/** How long the library waits between pings, and for an echo that never comes. */
const PING_GAP_US = 60_000, ECHO_WAIT_US = 100_000;
class SonarThing extends Sensed {
  private readonly seen: number[] = []; private rose: number | null = null; private readonly task: Task; private was: boolean | null = null;
  constructor(zero: Zero, cls: Class, echo: number, readonly trig: number, vm: Machine, readonly many: number, readonly most: number, public near: number, readonly partial: boolean) {
    super(zero, cls, [echo, trig], { when: "when_in_range", whenNot: "when_out_of_range", is: "in_range", wait: "wait_for_in_range", waitNot: "wait_for_out_of_range" }, vm);
    const { hw } = zero;
    hw.pinMode(echo, 0); hw.pinMode(trig, 1); hw.digitalWrite(trig, 0);
    let step: "ping" | "end" | "late" = "ping";
    hw.watch(echo, (level) => {
      if (level) { this.rose = vm.time; return; }
      if (this.rose === null) return;
      step = "ping"; this.task.at = vm.time + PING_GAP_US; vm.schedule(); this.seen.push(Math.min(this.most, (vm.time - this.rose) * M_PER_US)); this.rose = null;
      if (this.seen.length > many) this.seen.shift();
      if (!this.full()) return;
      const now = this.active(); if (this.was !== null && now !== this.was) this.changed(now); this.was = now;
    });
    this.task = new Task(vm, 100, () => {
      if (step === "ping") { step = "end"; this.rose = null; hw.digitalWrite(trig, 1); return 10; }
      if (step === "end") { step = "late"; hw.digitalWrite(trig, 0); return ECHO_WAIT_US; }
      step = "ping";
      if (this.rose === null) hw.report({ rule: "no-echo", severity: "warning", title: "No echo from the distance sensor", message: `DistanceSensor is still waiting to hear from the sensor on GPIO${echo}, so the program waits with it. Check the sensor's 5V and GND, that Trig goes to GPIO${trig}, and that Echo reaches GPIO${echo} through its two resistors. In the code, echo comes first: DistanceSensor(echo, trigger).` });
      return PING_GAP_US;
    });
  }
  private full() { return this.seen.length >= (this.partial ? 1 : this.many); }
  private middle() { const s = [...this.seen].sort((a, b) => a - b), n = s.length; return n ? (s[(n - 1) >> 1] + s[n >> 1]) / 2 : 0; }
  active() { return this.middle() < this.near; }
  value(): V { return flt(this.middle() / this.most); }
  /** The library waits until it has enough readings to trust. */
  ready(what: () => V): V { return this.full() ? what() : hold(this.vm, () => (this.full() ? what() : undefined)); }
  get(name: string): V | undefined {
    switch (name) { case "distance": return this.ready(() => flt(this.middle())); case "value": return this.ready(() => this.value()); case "in_range": case "is_active": return this.ready(() => this.active()); case "max_distance": return flt(this.most); case "threshold_distance": return flt(this.near); case "echo": return new PinName(this.pins[0]); case "trigger": return new PinName(this.trig); }
    return super.get(name);
  }
  set(name: string, v: V): boolean { if (name === "threshold_distance") { this.near = real(v, "threshold_distance"); return true; } return super.set(name, v); }
  wait(on: boolean, seconds: V | undefined) { return hold(this.vm, () => (this.full() && this.active() === on ? true : undefined), seconds); }
  release() { super.release(); this.task.cancel(); this.hw.watch(this.pins[0], null); }
}
class AdcChip extends Device {
  constructor(zero: Zero, cls: Class, readonly wires: SpiPins, readonly channel: number, readonly volts: number, readonly less: number | null) {
    super(zero, cls, Object.values(wires), true);
    for (const p of [wires.clock, wires.mosi, wires.select]) { zero.hw.pinMode(p, 1); zero.hw.digitalWrite(p, p === wires.select ? 1 : 0); }
    zero.hw.pinMode(wires.miso, 0);
  }
  raw(): number { const read = (c: number) => this.hw.mcp(this.wires, c); return this.less === null ? read(this.channel) : Math.max(0, read(this.channel) - read(this.less)); }
  value(): V { return flt(this.raw() / 1023); }
  get(name: string): V | undefined { return name === "raw_value" ? this.raw() : name === "voltage" ? flt((this.raw() / 1023) * this.volts) : name === "channel" ? this.channel : name === "bits" ? 10 : name === "max_voltage" ? flt(this.volts) : name === "is_active" ? this.raw() > 0 : super.get(name); }
  release() {} busy() { return false; }
}
export interface SpiPins { clock: number; mosi: number; miso: number; select: number }
export const SPI: SpiPins = { clock: 11, mosi: 10, miso: 9, select: 8 };

/** Libraries a new Raspberry Pi doesn't come with, and how each is installed. */
export const INSTALL: Record<string, string> = { adafruit_dht: "adafruit-circuitpython-dht", RPLCD: "RPLCD smbus2", luma: "luma.oled", mpu6050: "mpu6050-raspberrypi", smbus2: "smbus2" };
const NEEDS_I2C = new Set(["RPLCD.i2c", "luma.core.interface.serial", "mpu6050", "smbus2", "smbus"]);
const MICRO = "MicroPython is for boards like the Pico. A Raspberry Pi uses gpiozero: from gpiozero import LED";
const ABSENT: Record<string, string> = {
  machine: MICRO, micropython: MICRO, utime: "On a Raspberry Pi this library is called time", dht: "On a Raspberry Pi, read this sensor with adafruit_dht", ssd1306: "On a Raspberry Pi, draw on an OLED with luma.oled", pico_i2c_lcd: "On a Raspberry Pi, write to an LCD with RPLCD", gpio_lcd: "On a Raspberry Pi, write to an LCD with RPLCD", imu: "On a Raspberry Pi, read this sensor with mpu6050",
  threading: "ProtoLab doesn't have threads. gpiozero does things in the background by itself: led.blink() and button.when_pressed", asyncio: "ProtoLab doesn't have async code. gpiozero does things in the background by itself: led.blink() and button.when_pressed",
  os: "ProtoLab runs the Pi's pins, not Linux, so there are no files or commands", subprocess: "ProtoLab runs the Pi's pins, not Linux, so there are no files or commands", pathlib: "ProtoLab runs the Pi's pins, not Linux, so there are no files or commands", json: "There are no files or web pages in ProtoLab, so json isn't here", csv: "There are no files in ProtoLab, so csv isn't here",
  socket: "ProtoLab's Raspberry Pi has no network", requests: "ProtoLab's Raspberry Pi has no network", urllib: "ProtoLab's Raspberry Pi has no network", flask: "ProtoLab's Raspberry Pi has no network", smtplib: "ProtoLab's Raspberry Pi has no network",
  picamera: "ProtoLab doesn't have a camera", picamera2: "ProtoLab doesn't have a camera", cv2: "ProtoLab doesn't have a camera", tkinter: "ProtoLab's Raspberry Pi has no desktop to open windows on", pygame: "ProtoLab's Raspberry Pi has no desktop to open windows on", numpy: "ProtoLab doesn't have numpy. Ordinary lists work", PIL: "ProtoLab doesn't have PIL. luma.oled's draw.text() works without a font",
  pigpio: "ProtoLab has gpiozero and RPi.GPIO, which do the same jobs", lgpio: "ProtoLab has gpiozero and RPi.GPIO, which do the same jobs", gpiod: "ProtoLab has gpiozero and RPi.GPIO, which do the same jobs", wiringpi: "ProtoLab has gpiozero and RPi.GPIO, which do the same jobs", spidev: "To read an MCP3008 chip, use: from gpiozero import MCP3008", serial: "ProtoLab doesn't have the Pi's serial port. print() shows text in the Serial tab", sense_hat: "ProtoLab doesn't have a Sense HAT", Adafruit_DHT: "That library is no longer kept up. Use adafruit_dht", datetime: "ProtoLab doesn't have datetime. time.time() and time.strftime() work", digitalio: "ProtoLab doesn't have digitalio. Use: from gpiozero import LED", busio: "ProtoLab doesn't have busio. mpu6050, RPLCD and luma.oled open I2C by themselves",
};
const FIND: [RegExp, string][] = [
  [/^(LED|PWMLED|RGBLED|Button|Buzzer|TonalBuzzer|Servo|AngularServo|Motor|DistanceSensor|MotionSensor|LineSensor|MCP3008|DigitalInputDevice|DigitalOutputDevice|PWMOutputDevice)$/, "from gpiozero import $1"], [/^GPIO$/, "import RPi.GPIO as GPIO"], [/^(sleep|time)$/, "from time import $1"], [/^pause$/, "from signal import pause"],
  [/^(CharLCD)$/, "from RPLCD.i2c import CharLCD"], [/^canvas$/, "from luma.core.render import canvas"], [/^ssd1306$/, "from luma.oled.device import ssd1306"], [/^(random|math|board|adafruit_dht)$/, "import $1"], [/^mpu6050$/, "from mpu6050 import mpu6050"], [/^(Pin|ADC|PWM|machine)$/, "from gpiozero import LED"],
];
const TICKING = (use: string) => `That is MicroPython's. On a Raspberry Pi use ${use}.`;
const BUS: [number, number] = [2, 3], I2C_BIT_US = 10;

export interface PiPython { module(name: string): Module | null; names(name: string): string[]; find(name: string): string | undefined; ended(): void }
/** Every library ProtoLab's Raspberry Pi has. `shared` holds the ones any board's Python has. */
export function piPython(hw: BoardHardware, shared: Record<string, () => Record<string, V>>): PiPython {
  const zero: Zero = { hw, open: new Map(), all: new Set() };
  const device = (d: Device, vm: Machine) => { if (d instanceof Settable) d.machine = vm; return d; };
  const COMMON: Record<string, Method> = { close: (d: Device) => { d.close(); return null; }, __enter__: (d: Device) => d, __exit__: (d: Device) => { d.close(); return null; } };
  const cls = (name: string, make: Make, methods: Record<string, Method> = {}): Class => {
    const guard = (m: Method): Method => (d: Device, a, n, vm) => { d.get("value_"); return m(d as never, a, n, vm); };
    const c: Class = new Class(name, [], new Map(), { make: (a, n, vm) => { const d = make(a, n, vm as Machine); return d instanceof Device ? device(d, vm as Machine) : d; }, methods: { ...Object.fromEntries(Object.entries(methods).map(([k, m]) => [k, guard(m)])), ...COMMON }, get: (d: Device, k) => d.get(k), set: (d: Device, k, v) => d.set(k, v) });
    return c;
  };
  /** 17, "GPIO17" and "BOARD11" are all the same pin. */
  const pinOf = (v: V | undefined, who: string): number => {
    if (v === undefined || v === null) return fail(NO_PIN, "No pin given", `${who} needs a pin's number: ${who}(17)`);
    let n: number | undefined, said = str(v, null as never);
    if (typeof v === "string") { const m = /^(?:(GPIO|BCM)?(\d+)|(?:BOARD|J8:)(\d+))$/.exec(v); n = m ? (m[3] ? gpioAt(Number(m[3])) : Number(m[2])) : undefined; } else n = int(v, "a pin");
    if (n !== undefined && hw.exists(n)) return n;
    return fail(BAD_PIN, `${said} is not a valid pin name`, typeof v === "string" ? `There is no pin called "${said}". Use the number after GPIO, such as ${who}(17).` : `A Raspberry Pi has no GPIO${n} you can use. Its pins are GPIO2 to GPIO27, and the number is the one after GPIO, not the position on the header.`);
  };
  const num = (v: V | undefined, or: number, what: string) => (v === undefined ? or : real(v, what)), yes = (v: V | undefined, or: boolean, vm: Caller) => (v === undefined ? or : truth(v, vm)), back = (v: V | undefined, vm: Caller) => yes(v, true, vm);
  const triple = (v: V | undefined, or: number[], d: Output) => { if (v === undefined) return or; const all = v instanceof Tuple || v instanceof List ? v.items : null; return all?.length === 3 ? all.map((x) => d.level(x)) : raise("ValueError", "RGB value must be 3 numbers", "A colour is three numbers from 0 to 1: (1, 0, 0) is red"); };

  // ---- gpiozero: outputs ----
  const SWITCH: Record<string, Method> = { on: (d: Output) => { d.now(d.v.map(() => 1)); return null; }, off: (d: Output) => { d.now(d.v.map(() => 0)); return null; }, toggle: (d: Output) => { d.now(d.v.map((x) => 1 - x)); return null; } };
  const blink = (name: string): Method => (d: Output, args, names, vm) => { const [a, b, n, bg] = inputs(name, args, names, ["on_time", "off_time", "n", "background"]); return d.cycle(flashes([1], [0], [num(a, 1, "on_time"), num(b, 1, "off_time"), 0, 0]), n, back(bg, vm), vm as Machine); };
  const fadeBlink: Method = (d: Output, args, names, vm) => { const [a, b, i, o, n, bg] = inputs("blink", args, names, ["on_time", "off_time", "fade_in_time", "fade_out_time", "n", "background"]); return d.cycle(flashes([1], [0], [num(a, 1, "on_time"), num(b, 1, "off_time"), num(i, 0, "fade_in_time"), num(o, 0, "fade_out_time")]), n, back(bg, vm), vm as Machine); };
  const pulse: Method = (d: Output, args, names, vm) => { const [i, o, n, bg] = inputs("pulse", args, names, ["fade_in_time", "fade_out_time", "n", "background"]); return d.cycle(flashes([1], [0], [0, 0, num(i, 1, "fade_in_time"), num(o, 1, "fade_out_time")]), n, back(bg, vm), vm as Machine); };
  const simple = (name: string, methods: Record<string, Method>): Class => { const c: Class = cls(name, (args, names, vm) => { const [p, high, start] = inputs(name, args, names, ["pin", "active_high", "initial_value", "pin_factory"]), pin = pinOf(p, name); return new Output(zero, c, [pin], yes(high, true, vm), false, 0, start === null ? null : [yes(start, false, vm) ? 1 : 0]); }, { ...SWITCH, ...methods }); return c; };
  const fading = (name: string): Class => { const c: Class = cls(name, (args, names, vm) => { const [p, high, start, hz] = inputs(name, args, names, ["pin", "active_high", "initial_value", "frequency", "pin_factory"]), pin = pinOf(p, name), f = num(hz, 100, "the frequency"); if (f <= 0) raise("ValueError", "frequency must be greater than 0", "The frequency has to be more than 0"); const d = new Output(zero, c, [pin], yes(high, true, vm), true, f, [0]); if (start !== undefined) d.accept(start); return d; }, { ...SWITCH, blink: fadeBlink, pulse }); return c; };
  const RGB: Class = cls("RGBLED", (args, names, vm) => {
    const [r, g, b, high, start, pwm] = inputs("RGBLED", args, names, ["red", "green", "blue", "active_high", "initial_value", "pwm", "pin_factory"]), d = new Output(zero, RGB, [r, g, b].map((p) => pinOf(p, "RGBLED")), yes(high, true, vm), yes(pwm, true, vm), 100, [0, 0, 0]);
    if (start !== undefined) d.accept(start); return d;
  }, {
    ...SWITCH,
    blink: (d: Output, args, names, vm) => { const [a, b, i, o, on, off, n, bg] = inputs("blink", args, names, ["on_time", "off_time", "fade_in_time", "fade_out_time", "on_color", "off_color", "n", "background"]); return d.cycle(flashes(triple(on, [1, 1, 1], d), triple(off, [0, 0, 0], d), [num(a, 1, "on_time"), num(b, 1, "off_time"), num(i, 0, "fade_in_time"), num(o, 0, "fade_out_time")]), n, back(bg, vm), vm as Machine); },
    pulse: (d: Output, args, names, vm) => { const [i, o, on, off, n, bg] = inputs("pulse", args, names, ["fade_in_time", "fade_out_time", "on_color", "off_color", "n", "background"]); return d.cycle(flashes(triple(on, [1, 1, 1], d), triple(off, [0, 0, 0], d), [0, 0, num(i, 1, "fade_in_time"), num(o, 1, "fade_out_time")]), n, back(bg, vm), vm as Machine); },
  });
  const speed = (v: V | undefined) => { const s = num(v, 1, "the speed"); return s >= 0 ? s : raise("ValueError", "forward speed must be between 0 and 1", "The speed can't be less than 0. Use backward() to turn the other way."); };
  const MOTOR: Class = cls("Motor", (args, names, vm) => { const [f, b, e, pwm] = inputs("Motor", args, names, ["forward", "backward", "enable", "pwm", "pin_factory"]); return new MotorThing(zero, MOTOR, [pinOf(f, "Motor"), pinOf(b, "Motor")], yes(pwm, true, vm), e === undefined || e === null ? null : pinOf(e, "Motor")); }, {
    forward: (m: MotorThing, args, names) => { m.drive(speed(inputs("forward", args, names, ["speed"])[0])); return null; }, backward: (m: MotorThing, args, names) => { m.drive(-speed(inputs("backward", args, names, ["speed"])[0])); return null; },
    reverse: (m: MotorThing) => { m.drive(m.v[1] - m.v[0]); return null; }, stop: (m: MotorThing) => { m.drive(0); return null; },
  });
  const TUNE: Class = cls("TonalBuzzer", (args, names) => { const [p, start, mid, oct] = inputs("TonalBuzzer", args, names, ["pin", "initial_value", "mid_tone", "octaves", "pin_factory"]), n = oct === undefined ? 1 : int(oct, "octaves"); if (n < 1 || n > 9) raise("ValueError", "octaves must be between 1 and 9", "octaves goes from 1 to 9"); const t = new Tune(zero, TUNE, pinOf(p, "TonalBuzzer"), mid === undefined ? 440 : pitch(mid), n); if (start !== undefined) t.accept(start); return t; },
    { play: (t: Tune, args) => { need("play", args, 1); t.play(args[0] === null ? null : pitch(args[0])); return null; }, stop: (t: Tune) => { t.play(null); return null; } });
  const TURNS: Record<string, Method> = { min: (s: ServoThing) => { s.move(-1); return null; }, mid: (s: ServoThing) => { s.move(0); return null; }, max: (s: ServoThing) => { s.move(1); return null; }, detach: (s: ServoThing) => { s.move(null); return null; } };
  const SERVO: Class = cls("Servo", (args, names) => { const [p, v, a, b, f] = inputs("Servo", args, names, ["pin", "initial_value", "min_pulse_width", "max_pulse_width", "frame_width", "pin_factory"]), s = new ServoThing(zero, SERVO, pinOf(p, "Servo"), num(a, 0.001, "min_pulse_width"), num(b, 0.002, "max_pulse_width"), num(f, 0.02, "frame_width"), null); s.accept(v === undefined ? 0 : v); return s; }, TURNS);
  const ANGLE: Class = cls("AngularServo", (args, names) => { const [p, v, lo, hi, a, b, f] = inputs("AngularServo", args, names, ["pin", "initial_angle", "min_angle", "max_angle", "min_pulse_width", "max_pulse_width", "frame_width", "pin_factory"]), s = new ServoThing(zero, ANGLE, pinOf(p, "AngularServo"), num(a, 0.001, "min_pulse_width"), num(b, 0.002, "max_pulse_width"), num(f, 0.02, "frame_width"), [num(lo, -90, "min_angle"), num(hi, 90, "max_angle")]); s.turn(v === undefined ? 0 : v); return s; }, TURNS);

  // ---- gpiozero: inputs ----
  const waits = (w: Words): Record<string, Method> => Object.fromEntries([[w.wait, true], [w.waitNot, false], [ANY.wait, true], [ANY.waitNot, false]].map(([name, on]) => [name, ((d: Sensed, args, names) => d.wait(on as boolean, inputs(name as string, args, names, ["timeout"])[0])) as Method]));
  const input = (name: string, words: Words, wants: string[], more: { pull: boolean | null; hold?: boolean }): Class => {
    const c: Class = cls(name, (args, names, vm) => {
      const got = inputs(name, args, names, wants), at = (k: string) => got[wants.indexOf(k)], pull = at("pull_up"), up = pull === undefined ? more.pull : pull === null ? null : truth(pull, vm), state = at("active_state"), pin = pinOf(got[0], name), bounce = at("bounce_time");
      if (up === null && (state === undefined || state === null)) fail(ZERO_ERROR, `Pin GPIO${pin} is defined as floating, but "active_state" is not defined`, "With pull_up=None nothing holds the pin, so gpiozero also needs active_state=True or active_state=False");
      if (up !== null && state !== undefined && state !== null) fail(ZERO_ERROR, `Pin GPIO${pin} is not floating, but "active_state" is not None`, "active_state is only for pull_up=None");
      return new InputThing(zero, c, pin, words, vm, up, up === null ? (truth(state!, vm) ? 1 : 0) : up ? 0 : 1, bounce === undefined || bounce === null ? 0 : real(bounce, "bounce_time"), more.hold ? { time: num(at("hold_time"), 1, "hold_time"), again: yes(at("hold_repeat"), false, vm) } : null);
    }, waits(words));
    return c;
  };
  const queue = ["queue_len", "sample_rate", "threshold", "partial", "pin_factory"];
  const SONAR: Class = cls("DistanceSensor", (args, names, vm) => {
    const [e, t, len, most, near, partial] = inputs("DistanceSensor", args, names, ["echo", "trigger", "queue_len", "max_distance", "threshold_distance", "partial", "pin_factory"]), m = num(most, 1, "max_distance");
    if (m <= 0) raise("ValueError", "invalid maximum distance (must be positive)", "max_distance is in metres, and has to be more than 0");
    return new SonarThing(zero, SONAR, pinOf(e, "DistanceSensor"), pinOf(t, "DistanceSensor"), vm, len === undefined ? 9 : Math.max(1, int(len, "queue_len")), m, num(near, 0.3, "threshold_distance"), yes(partial, false, vm));
  }, waits({ when: "", whenNot: "", is: "", wait: "wait_for_in_range", waitNot: "wait_for_out_of_range" }));
  const MCP: Class = cls("MCP3008", (args, names, vm) => {
    const [ch, diff, volts, port, dev, ck, mo, mi, se] = inputs("MCP3008", args, names, ["channel", "differential", "max_voltage", "port", "device", "clock_pin", "mosi_pin", "miso_pin", "select_pin", "pin_factory"]), c = ch === undefined ? 0 : int(ch, "the channel");
    if (c < 0 || c > 7) raise("ValueError", "channel must be between 0 and 7", `An MCP3008 has channels 0 to 7, and this asks for ${c}`);
    if ([port, dev].some((x) => x !== undefined) && [ck, mo, mi, se].some((x) => x !== undefined)) fail(ZERO_ERROR, "SPIBadArgs", "Give either port and device, or the four pins, but not both");
    const at = (v: V | undefined, or: number) => (v === undefined ? or : pinOf(v, "MCP3008"));
    return new AdcChip(zero, MCP, { clock: at(ck, SPI.clock), mosi: at(mo, SPI.mosi), miso: at(mi, SPI.miso), select: at(se, dev !== undefined && int(dev) === 1 ? 7 : SPI.select) }, c, num(volts, 3.3, "max_voltage"), yes(diff, false, vm) ? c ^ 1 : null);
  });
  const BUTTON: Words = { when: "when_pressed", whenNot: "when_released", is: "is_pressed", wait: "wait_for_press", waitNot: "wait_for_release" };
  const gpiozero = (): Record<string, V> => ({
    LED: simple("LED", { blink: blink("blink") }), Buzzer: simple("Buzzer", { beep: blink("beep") }), DigitalOutputDevice: simple("DigitalOutputDevice", { blink: blink("blink") }), OutputDevice: simple("OutputDevice", {}), PWMLED: fading("PWMLED"), PWMOutputDevice: fading("PWMOutputDevice"),
    RGBLED: RGB, Motor: MOTOR, TonalBuzzer: TUNE, Servo: SERVO, AngularServo: ANGLE,
    Button: input("Button", BUTTON, ["pin", "pull_up", "active_state", "bounce_time", "hold_time", "hold_repeat", "pin_factory"], { pull: true, hold: true }), DigitalInputDevice: input("DigitalInputDevice", ANY, ["pin", "pull_up", "active_state", "bounce_time", "pin_factory"], { pull: false }),
    MotionSensor: input("MotionSensor", { when: "when_motion", whenNot: "when_no_motion", is: "motion_detected", wait: "wait_for_motion", waitNot: "wait_for_no_motion" }, ["pin", "pull_up", "active_state", ...queue], { pull: false }),
    LineSensor: input("LineSensor", { when: "when_no_line", whenNot: "when_line", is: "is_active", wait: "wait_for_no_line", waitNot: "wait_for_line" }, ["pin", "pull_up", "active_state", ...queue], { pull: false }),
    DistanceSensor: SONAR, MCP3008: MCP, GPIOZeroError: ZERO_ERROR, GPIOPinInUse: IN_USE, OutputDeviceBadValue: BAD_VALUE,
  });
  const one = "ProtoLab doesn't have this group yet. Make one LED(...) for each light.", chip = "ProtoLab's chip for reading voltage is the MCP3008.";
  const missing: Record<string, string> = { LEDBoard: one, LEDBarGraph: one, TrafficLights: one, PiTraffic: one, StatusZero: one, LEDCharDisplay: one, LightSensor: "LightSensor times a capacitor, which ProtoLab doesn't have. Read a light sensor through an MCP3008 chip: MCP3008(0).value", RotaryEncoder: "ProtoLab doesn't have a rotary encoder. A knob works through an MCP3008 chip.", Robot: "ProtoLab doesn't have Robot. Make two Motor(...) objects.", PhaseEnableMotor: "ProtoLab doesn't have this driver. Motor(forward, backward) works with the L298N.", ButtonBoard: "Make one Button(...) for each button.", CPUTemperature: "ProtoLab runs the Pi's pins, not its processor", MCP3004: chip, MCP3204: chip, MCP3208: chip, MCP3002: chip };

  // ---- RPi.GPIO ----
  const BOARD = 10, BCM = 11, OUT = 0, IN = 1, OFF = 20, DOWN = 21, UP = 22, RISING = 31, FALLING = 32, BOTH = 33;
  let mode: number | null = null; const set = new Map<number, number>(), waves = new Map<number, Wave>(), events = new Map<number, { edge: number; calls: V[]; seen: boolean; quiet: number; gap: number; said: number }>();
  class Wave extends Thing {
    readonly cls = WAVE; on = false; duty = 0;
    constructor(readonly pin: number, public hz: number) { super(); waves.set(pin, this); }
    put() { if (this.on) hw.pwm(this.pin, { hz: this.hz, duty: this.duty / 100 }); return null; }
    stop() { if (this.on) { this.on = false; hw.pwmOff(this.pin); } return null; }
  }
  const dutyOf = (v: V) => { const d = real(v, "the duty"); return d >= 0 && d <= 100 ? d : raise("ValueError", "dutycycle must have a value from 0.0 to 100.0", `The duty is a percentage from 0 to 100, and this gives ${d}`); }, hzOf = (v: V) => { const f = real(v, "the frequency"); return f > 0 ? f : raise("ValueError", "frequency must be greater than 0.0", "The frequency has to be more than 0"); };
  const WAVE: Class = new Class("PWM", [], new Map(), { methods: { start: (w: Wave, args) => { need("start", args, 1); w.duty = dutyOf(args[0]); w.on = true; return w.put(); }, ChangeDutyCycle: (w: Wave, args) => { need("ChangeDutyCycle", args, 1); w.duty = dutyOf(args[0]); return w.put(); }, ChangeFrequency: (w: Wave, args) => { need("ChangeFrequency", args, 1); w.hz = hzOf(args[0]); return w.put(); }, stop: (w: Wave) => w.stop() }, make: (args, names) => {
    const [c, f] = inputs("PWM", args, names, ["channel", "frequency"], 2), pin = channel(c!);
    if (set.get(pin) !== OUT) raise("RuntimeError", "You must setup() the GPIO channel as an output first", `Set the pin up before PWM: GPIO.setup(${str(c!, null as never)}, GPIO.OUT)`);
    if (waves.has(pin)) raise("RuntimeError", "A PWM object already exists for this GPIO channel", "This pin already has a PWM. Make it once, above your loop, then use ChangeDutyCycle().");
    return new Wave(pin, hzOf(f!));
  } });
  const channel = (v: V): number => {
    if (mode === null) raise("RuntimeError", "Please set pin numbering mode using GPIO.setmode(GPIO.BOARD) or GPIO.setmode(GPIO.BCM)", "Say how you count the pins first: GPIO.setmode(GPIO.BCM) for the numbers after GPIO, or GPIO.setmode(GPIO.BOARD) for positions on the header");
    const n = int(v, "a pin"), p = mode === BOARD ? gpioAt(n) : n;
    if (p !== undefined && hw.exists(p)) return p;
    return raise("ValueError", "The channel sent is invalid on a Raspberry Pi", mode === BOARD ? `Position ${n} on the header isn't a GPIO pin. ${POSITION[n] ? `If you mean GPIO${n}, that is position ${POSITION[n]}, or use GPIO.setmode(GPIO.BCM).` : "Positions 1, 2, 4 and 17 are power, and 6, 9, 14, 20, 25, 30, 34 and 39 are GND."}` : `A Raspberry Pi has no GPIO${n} you can use. ${gpioAt(n) !== undefined ? `Position ${n} on the header is GPIO${gpioAt(n)}.` : "Use GPIO2 to GPIO27."}`);
  };
  const several = (v: V, vm: Caller): number[] => (v instanceof List || v instanceof Tuple ? listOf(v, vm).map(channel) : [channel(v)]);
  const unhook = (p: number) => { if (events.delete(p)) hw.watch(p, null); };
  const edgeOf = (v: V) => { const e = int(v, "the edge"); return [RISING, FALLING, BOTH].includes(e) ? e : raise("ValueError", "The edge must be set to RISING, FALLING or BOTH", "The edge is GPIO.RISING, GPIO.FALLING or GPIO.BOTH"); };
  const listen = (p: number, said: number, edge: number, gap: number, vm: Machine) => {
    if (set.get(p) !== IN) raise("RuntimeError", "You must setup() the GPIO channel as an input first", `Set the pin up first: GPIO.setup(${said}, GPIO.IN, pull_up_down=GPIO.PUD_UP)`);
    if (events.has(p)) raise("RuntimeError", "Conflicting edge detection already enabled for this GPIO channel", "This pin already has an edge detector. Add it once, above your loop.");
    const e = { edge, calls: [] as V[], seen: false, quiet: -Infinity, gap: gap * 1000, said }; events.set(p, e);
    hw.watch(p, (level) => { if ((edge === RISING && !level) || (edge === FALLING && level) || vm.time < e.quiet) return; e.quiet = vm.time + e.gap; e.seen = true; for (const f of e.calls) vm.interrupt(f, [e.said]); });
    return e;
  };
  const tidy = (p: number) => { unhook(p); waves.get(p)?.stop(); waves.delete(p); if (set.delete(p)) hw.pinMode(p, 0); };
  const CONSTANTS = { BOARD, BCM, OUT, IN, PUD_OFF: OFF, PUD_DOWN: DOWN, PUD_UP: UP, HIGH: 1, LOW: 0, RISING, FALLING, BOTH, VERSION: "0.7.1" };
  const gpio = new Module("RPi.GPIO", {
    ...CONSTANTS, PWM: WAVE,
    setmode: fn("setmode", (args) => { need("setmode", args, 1); const m = int(args[0], "the mode"); if (m !== BOARD && m !== BCM) raise("ValueError", "An invalid mode was passed to setmode()", "Use GPIO.setmode(GPIO.BCM) or GPIO.setmode(GPIO.BOARD)"); if (mode !== null && mode !== m) raise("ValueError", "A different mode has already been set!", "GPIO.setmode() was already called with the other way of counting. Pick one for the whole program."); mode = m; return null; }),
    getmode: fn("getmode", () => mode), setwarnings: fn("setwarnings", () => null),
    setup: fn("setup", (args, names, vm) => {
      const [c, d, pull, start] = inputs("setup", args, names, ["channel", "direction", "pull_up_down", "initial"], 2), way = int(d!, "the direction"), pins = several(c!, vm), p = pull === undefined ? OFF : int(pull, "pull_up_down");
      if (way !== IN && way !== OUT) raise("ValueError", "An invalid direction was passed to setup()", "The second input is GPIO.IN or GPIO.OUT");
      if (![OFF, UP, DOWN].includes(p)) raise("ValueError", "Invalid value for pull_up_down - should be either PUD_OFF, PUD_UP or PUD_DOWN", "pull_up_down is GPIO.PUD_UP or GPIO.PUD_DOWN");
      if (way === OUT && p !== OFF) raise("ValueError", "pull_up_down parameter is not valid for outputs", "pull_up_down is only for inputs");
      const all = start === undefined ? null : start instanceof List || start instanceof Tuple ? start.items : pins.map(() => start);
      pins.forEach((pin, i) => { set.set(pin, way); hw.pinMode(pin, way === OUT ? 1 : p === UP ? 2 : p === DOWN ? 3 : 0); if (way === OUT && all) hw.digitalWrite(pin, truth(all[i] ?? null, vm) ? 1 : 0); });
      return null;
    }),
    output: fn("output", (args, _n, vm) => {
      need("output", args, 2); const pins = several(args[0], vm), v = args[1], all = v instanceof List || v instanceof Tuple ? v.items : pins.map(() => v);
      if (all.length !== pins.length) raise("RuntimeError", "Number of channels != number of values", `There are ${pins.length} pins but ${all.length} values`);
      pins.forEach((p, i) => { if (set.get(p) !== OUT) raise("RuntimeError", "The GPIO channel has not been set up as an OUTPUT", `Set the pin up first: GPIO.setup(${mode === BOARD ? POSITION[p] : p}, GPIO.OUT)`); hw.digitalWrite(p, truth(all[i], vm) ? 1 : 0); });
      return null;
    }),
    input: fn("input", (args) => { need("input", args, 1); const p = channel(args[0]), way = set.get(p); if (way === undefined) raise("RuntimeError", "You must setup() the GPIO channel first", `Set the pin up first: GPIO.setup(${str(args[0], null as never)}, GPIO.IN, pull_up_down=GPIO.PUD_UP)`); return way === OUT ? hw.level(p) : hw.digitalRead(p); }),
    add_event_detect: fn("add_event_detect", (args, names, vm) => { const [c, e, f, gap] = inputs("add_event_detect", args, names, ["channel", "edge", "callback", "bouncetime"], 2), it = listen(channel(c!), int(c!), edgeOf(e!), num(gap, 0, "bouncetime"), vm as Machine); if (f !== undefined && f !== null) it.calls.push(callable(f, "callback", vm)); return null; }),
    add_event_callback: fn("add_event_callback", (args, names, vm) => { const [c, f] = inputs("add_event_callback", args, names, ["channel", "callback"], 2), it = events.get(channel(c!)); if (!it) return raise("RuntimeError", "Add event detection using add_event_detect first before adding a callback", "Call GPIO.add_event_detect() on this pin first"); it.calls.push(callable(f!, "callback", vm)); return null; }),
    event_detected: fn("event_detected", (args) => { need("event_detected", args, 1); const it = events.get(channel(args[0])), seen = !!it?.seen; if (it) it.seen = false; return seen; }),
    remove_event_detect: fn("remove_event_detect", (args) => { need("remove_event_detect", args, 1); unhook(channel(args[0])); return null; }),
    wait_for_edge: fn("wait_for_edge", (args, names, vm) => { const [c, e, gap, ms] = inputs("wait_for_edge", args, names, ["channel", "edge", "bouncetime", "timeout"], 2), p = channel(c!), it = listen(p, int(c!), edgeOf(e!), num(gap, 0, "bouncetime"), vm as Machine), m = vm as Machine, end = ms === undefined ? Infinity : m.time + real(ms, "the timeout") * 1000; return hold(vm, () => { if (it.seen) { unhook(p); return c!; } if (m.time >= end) { unhook(p); return null; } return undefined; }, ms === undefined ? null : flt(real(ms) / 1000), null); }),
    cleanup: fn("cleanup", (args, _n, vm) => { need("cleanup", args, 0, 1); if (args.length) for (const p of several(args[0], vm)) tidy(p); else { for (const p of [...set.keys()]) tidy(p); mode = null; } return null; }),
    gpio_function: fn("gpio_function", (args) => { need("gpio_function", args, 1); return set.get(channel(args[0])) ?? IN; }),
  });

  // ---- time and signal ----
  const BORN = 1_767_225_600, seconds = () => hw.now() / 1e6;
  const date = (s: number) => { const d = new Date(s * 1000), day = Math.floor((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - Date.UTC(d.getUTCFullYear(), 0, 1)) / 864e5) + 1; return { d, day }; };
  const time = (): Record<string, V> => ({
    sleep: fn("sleep", (args) => { need("sleep", args, 1); const s = real(args[0], "sleep()'s input"); if (s < 0) raise("ValueError", "sleep length must be non-negative", "sleep() can't wait a negative time"); hw.sleep(s * 1e6); return null; }),
    time: fn("time", () => flt(BORN + seconds())), time_ns: fn("time_ns", () => BigInt(BORN) * 1_000_000_000n + BigInt(Math.floor(hw.now() * 1000))), monotonic: fn("monotonic", () => flt(seconds())), perf_counter: fn("perf_counter", () => flt(seconds())),
    localtime: fn("localtime", (args) => { const { d, day } = date(args.length && args[0] !== null ? real(args[0]) : BORN + seconds()); return new Tuple([d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), (d.getUTCDay() + 6) % 7, day, 0]); }),
    strftime: fn("strftime", (args) => {
      need("strftime", args, 1); const { d, day } = date(BORN + seconds()), two = (n: number) => String(n).padStart(2, "0"), name = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { ...o, timeZone: "UTC" }).format(d);
      const all: Record<string, string> = { Y: String(d.getUTCFullYear()), y: two(d.getUTCFullYear() % 100), m: two(d.getUTCMonth() + 1), d: two(d.getUTCDate()), H: two(d.getUTCHours()), I: two(d.getUTCHours() % 12 || 12), M: two(d.getUTCMinutes()), S: two(d.getUTCSeconds()), p: d.getUTCHours() < 12 ? "AM" : "PM", A: name({ weekday: "long" }), a: name({ weekday: "short" }), B: name({ month: "long" }), b: name({ month: "short" }), j: String(day).padStart(3, "0"), "%": "%" };
      return str(args[0], null as never).replace(/%([a-zA-Z%])/g, (m, k: string) => all[k] ?? m);
    }),
  });

  // ---- sensors and screens ----
  const nobody = (address: number): never => raise("OSError", "[Errno 121] Remote I/O error", `Nothing answered at address ${hex(address)}. Check the part's power, that SDA goes to GPIO2 and SCL to GPIO3, and the address.`);
  const put = (a: number, bytes: number[]) => { if (!hw.devices.put(BUS, a & 127, bytes, I2C_BIT_US)) nobody(a); }, fetch = (a: number, n: number) => hw.devices.get(BUS, a & 127, n, I2C_BIT_US) ?? nobody(a);
  const signed = (hi: number, lo: number) => { const v = (hi << 8) | lo; return v > 32767 ? v - 65536 : v; };
  class Climate extends Thing { constructor(readonly cls: Class, readonly pin: number, readonly kind: "DHT11" | "DHT22") { super(); } read() { return hw.dht(this.pin, this.kind) ?? raise("RuntimeError", "DHT sensor not found, check wiring", `The ${this.kind} on GPIO${this.pin} didn't answer. Check its power, its GND and the data wire. On a real Pi this also happens now and then, so many programs put the reading inside try and except RuntimeError.`); } }
  const dht = (kind: "DHT11" | "DHT22"): Class => { const c: Class = new Class(kind, [], new Map(), { methods: { exit: () => null, measure: (d: Climate) => { d.read(); return null; } }, get: (d: Climate, name) => {
    if (name !== "temperature" && name !== "humidity") return undefined;
    const b = d.read(), [hi, lo] = name === "temperature" ? [b[2], b[3]] : [b[0], b[1]];
    return kind === "DHT11" ? hi : flt(((hi & (name === "temperature" ? 127 : 255)) * 256 + lo) / 10 * (name === "temperature" && hi & 128 ? -1 : 1));
  }, make: (args, names) => { const [p] = inputs(kind, args, names, ["pin", "use_pulseio"], 1); if (!(p instanceof PinName)) return raise("TypeError", "expected a pin from the board library", `This library takes its pin from board: import board, then adafruit_dht.${kind}(board.D${isInt(p!) ? int(p!) : 4})`); return new Climate(c, p.n, kind); } }); return c; };
  class Tilt extends Thing { readonly cls = TILT; constructor(readonly at: number) { super(); put(at, [0x6b, 0]); } read() { put(this.at, [0x3b]); const b = fetch(this.at, 14); return [0, 2, 4, 6, 8, 10, 12].map((i) => signed(b[i], b[i + 1])); } }
  const xyz = (v: number[]) => Dict.of({ x: flt(v[0]), y: flt(v[1]), z: flt(v[2]) }), G = 9.80665;
  const TILT: Class = new Class("mpu6050", [], new Map(), { methods: {
    get_accel_data: (t: Tilt, args, names, vm) => { const [g] = inputs("get_accel_data", args, names, ["g"]); return xyz(t.read().slice(0, 3).map((v) => (v / 16384) * (yes(g, false, vm) ? 1 : G))); },
    get_gyro_data: (t: Tilt) => xyz(t.read().slice(4).map((v) => v / 131)), get_temp: (t: Tilt) => flt(t.read()[3] / 340 + 36.53),
  }, make: (args, names) => new Tilt(int(inputs("mpu6050", args, names, ["address", "bus"], 1)[0]!, "the address")) });

  const at = (v: V | undefined) => (v === undefined ? undefined : int(v, "the address"));
  const SMBUS: Class = new Class("SMBus", [], new Map(), { methods: {
    read_byte: (_b: never, [a]) => fetch(int(a), 1)[0], write_byte: (_b: never, [a, v]) => { put(int(a), [int(v) & 255]); return null; }, write_quick: (_b: never, [a]) => { put(int(a), []); return null; },
    read_byte_data: (_b: never, [a, r]) => { put(int(a), [int(r)]); return fetch(int(a), 1)[0]; }, write_byte_data: (_b: never, [a, r, v]) => { put(int(a), [int(r), int(v) & 255]); return null; },
    read_word_data: (_b: never, [a, r]) => { put(int(a), [int(r)]); const [lo, hi] = fetch(int(a), 2); return (hi << 8) | lo; }, read_i2c_block_data: (_b: never, [a, r, n]) => { put(int(a), [int(r)]); return new List(fetch(int(a), int(n ?? 32))); }, write_i2c_block_data: (_b: never, [a, r, l], _n, vm) => { put(int(a), [int(r), ...listOf(l, vm).map((x) => int(x) & 255)]); return null; },
    close: () => null, __enter__: (b: Thing) => b, __exit__: () => null,
  }, make: (args) => { need("SMBus", args, 0, 1); if (args.length && int(args[0], "the bus") !== 1) raise("OSError", "[Errno 2] No such file or directory", "The I2C pins on the header are bus 1: SMBus(1)"); hw.devices.open(BUS); return new Smbus(); } });
  class Smbus extends Thing { readonly cls = SMBUS; }

  class Letters extends Thing {
    x = 0; y = 0; wrapped = false; lamp = true;
    constructor(readonly cls: Class, readonly id: number, readonly address: number | null, readonly cols: number, readonly rows: number, readonly wraps: boolean) { super(); }
    get lcd() { if (this.address !== null && !hw.devices.answers(this.id)) nobody(this.address); return hw.devices.lcdOf(this.id); }
    go(x: number, y: number) { this.x = x; this.y = y; this.lcd.setCursor(x, y); }
    write(text: string) {
      const { lcd } = this;
      for (const c of text) {
        // A new line straight after the edge has already happened.
        if (this.wrapped && (c === "\n" || c === "\r")) { if (c === "\n") this.wrapped = false; continue; }
        this.wrapped = false;
        if (c === "\n") { this.go(this.x, (this.y + 1) % this.rows); continue; }
        if (c === "\r") { this.go(0, this.y); continue; }
        // RPLCD knows which letters this screen keeps under another number.
        lcd.print(c === "°" ? "\xdf" : c === "ß" ? "\xe2" : c); this.x++;
        if (this.wraps && this.x >= this.cols) { this.go(0, (this.y + 1) % this.rows); this.wrapped = true; }
      }
    }
  }
  const screen = (make: (c: Class, args: V[], names: Record<string, V>, vm: Caller) => V): Class => { const c: Class = new Class("CharLCD", [], new Map(), { methods: {
    write_string: (l: Letters, args) => { need("write_string", args, 1); if (typeof args[0] !== "string") raise("TypeError", "expected str", `write_string() only shows text, and this is ${aType(args[0])}. Use str(...) or an f-string.`); l.write(args[0] as string); return null; },
    clear: (l: Letters) => { l.lcd.clear(); l.x = l.y = 0; l.wrapped = false; return null; }, home: (l: Letters) => { l.lcd.home(); l.x = l.y = 0; return null; }, close: (l: Letters, args, names, vm) => { if (yes(inputs("close", args, names, ["clear"])[0], false, vm)) l.lcd.clear(); return null; },
    lf: (l: Letters) => { l.write("\n"); return null; }, cr: (l: Letters) => { l.write("\r"); return null; }, crlf: (l: Letters) => { l.write("\r\n"); return null; },
    shift_display: (l: Letters, [n]) => { const k = int(n, "the amount"); for (let i = 0; i < Math.min(80, Math.abs(k)); i++) l.lcd.scroll(k > 0); return null; },
    create_char: (l: Letters, [slot, map], _n, vm) => { const rows = listOf(map, vm).map((r) => int(r)); if (int(slot) < 0 || int(slot) > 7 || rows.length !== 8) raise("AssertionError", "", "create_char() takes a number from 0 to 7 and a tuple of 8 numbers"); l.lcd.createChar(int(slot), rows); l.go(l.x, l.y); return null; },
  }, get: (l: Letters, name) => (name === "cursor_pos" ? new Tuple([l.y, l.x]) : name === "backlight_enabled" ? l.lamp : undefined), set: (l: Letters, name, v) => {
    if (name === "cursor_pos") { const p = v instanceof Tuple || v instanceof List ? v.items.map((n) => int(n, "a position")) : []; if (p.length !== 2) raise("ValueError", "Cursor position should be determined by a 2-tuple.", "The position is a row and a column: lcd.cursor_pos = (1, 0)"); if (p[0] < 0 || p[0] >= l.rows || p[1] < 0 || p[1] >= l.cols) raise("ValueError", `Cursor position ${p[0]}, ${p[1]} invalid on a ${l.rows}x${l.cols} LCD.`, `This screen has rows 0 to ${l.rows - 1} and columns 0 to ${l.cols - 1}. The row comes first.`); l.wrapped = false; l.go(p[1], p[0]); return true; }
    if (name === "backlight_enabled") { l.lamp = truth(v, null as never); l.lcd.lamp?.(l.lamp); return true; }
    if (name === "cursor_mode") { l.lcd.show(2, v === "line"); l.lcd.show(1, v === "blink"); return true; }
    if (name === "display_enabled") { l.lcd.show(4, truth(v, null as never)); return true; }
    return false;
  }, make: (args, names, vm) => make(c, args, names, vm) }); return c; };
  const size = (cols: number, rows: number) => { if (rows !== 2 || cols !== 16) hw.report({ rule: "lcd-size", severity: "warning", title: "This screen has 2 rows of 16 letters", message: `The code says it has ${rows} rows of ${cols}, so text can land off the screen. CharLCD expects a 20 by 4 screen unless you add cols=16, rows=2.` }); };
  const LCD_I2C = screen((c, args, names, vm) => {
    const [, a, , port, cols, rows, , , auto, lamp] = inputs("CharLCD", args, names, ["i2c_expander", "address", "expander_params", "port", "cols", "rows", "dotsize", "charmap", "auto_linebreaks", "backlight_enabled"], 2), w = num(cols, 20, "cols"), h = num(rows, 4, "rows"), address = at(a)!;
    if (port !== undefined && int(port) !== 1) raise("OSError", "[Errno 2] No such file or directory", "The I2C pins on the header are port 1");
    hw.devices.open(BUS); const id = hw.devices.lcdOpen(BUS, address, h > 1 ? 2 : 1, I2C_BIT_US) ?? nobody(address); size(w, h);
    const l = new Letters(c, id, address, w, h, yes(auto, true, vm)); if (!yes(lamp, true, vm)) { l.lamp = false; l.lcd.lamp?.(false); } return l;
  });
  const LCD_PINS = screen((c, args, names, vm) => {
    const got = inputs("CharLCD", args, names, ["numbering_mode", "pin_rs", "pin_rw", "pin_e", "pins_data", "pin_backlight", "backlight_mode", "backlight_enabled", "cols", "rows", "dotsize", "charmap", "auto_linebreaks", "compat_mode"]), w = num(got[8], 20, "cols"), h = num(got[9], 4, "rows");
    if (got[0] === undefined || got[1] === undefined || got[3] === undefined || got[4] === undefined) raise("ValueError", "numbering_mode, pin_rs, pin_e and pins_data are needed", "CharLCD() needs numbering_mode=GPIO.BCM, pin_rs=, pin_e= and pins_data=[...]");
    const was = mode; mode = int(got[0]!, "numbering_mode"); const data = listOf(got[4]!, vm).map(channel), [rs, e] = [channel(got[1]!), channel(got[3]!)], rw = got[2] === undefined || got[2] === null ? null : channel(got[2]); mode = was ?? mode;
    if (data.length !== 4) raise("ValueError", "pins_data must have 4 or 8 pins", "ProtoLab's screen uses four data pins: pins_data=[D4, D5, D6, D7]");
    const id = hw.devices.lcdNew(rs, rw, e, data); hw.devices.lcdOf(id).begin(h > 1 ? 2 : 1); size(w, h);
    return new Letters(c, id, null, w, h, yes(got[12], true, vm));
  });

  // luma.oled draws on a picture in memory, and the screen gets it when the `with` block ends.
  class Wires extends Thing { readonly cls = WIRES; constructor(readonly address: number) { super(); } }
  const WIRES: Class = new Class("i2c", [], new Map(), { methods: {}, make: (args, names) => { const [, port, a] = inputs("i2c", args, names, ["bus", "port", "address"]); if (port !== undefined && int(port) !== 1) raise("OSError", "I2C device not found on /dev/i2c", "The I2C pins on the header are port 1: i2c(port=1, address=0x3C)"); return new Wires(at(a) ?? 0x3c); } });
  class Oled extends Thing {
    readonly cls = OLED; constructor(readonly id: number, readonly address: number, readonly w: number, readonly h: number) { super(); screens.add(this); }
    show(bits: Uint8Array) { hw.devices.oledDraw(this.id); hw.devices.oledOf(this.id).bits = bits; if (!hw.devices.oledShow(this.id)) nobody(this.address); }
  }
  const screens = new Set<Oled>();
  const OLED: Class = new Class("ssd1306", [], new Map(), {
    methods: { clear: (o: Oled) => { o.show(new Uint8Array((o.w * o.h) / 8)); return null; }, hide: (o: Oled) => { hw.devices.oledLight(o.id, false); return null; }, show: (o: Oled) => { hw.devices.oledLight(o.id, true); return null; }, contrast: () => null, cleanup: (o: Oled) => { o.show(new Uint8Array((o.w * o.h) / 8)); return null; } },
    get: (o: Oled, name) => (name === "width" ? o.w : name === "height" ? o.h : name === "size" ? new Tuple([o.w, o.h]) : name === "bounding_box" ? new Tuple([0, 0, o.w - 1, o.h - 1]) : name === "mode" ? "1" : undefined),
    make: (args, names) => {
      const [s, w, h, turn] = inputs("ssd1306", args, names, ["serial_interface", "width", "height", "rotate", "framebuffer", "mode"], 1);
      if (!(s instanceof Wires)) return raise("TypeError", "expected a serial interface", `ssd1306() needs the I2C connection first: ssd1306(i2c(port=1, address=0x3C)), not ${aType(s!)}`);
      if (turn !== undefined && int(turn) !== 0) raise("ValueError", "rotation isn't available", "ProtoLab doesn't have rotate= for this screen");
      hw.devices.open(BUS); const W = num(w, 128, "width"), H = num(h, 64, "height"); return new Oled(hw.devices.oledOpen(BUS, s.address, W, H, I2C_BIT_US) ?? nobody(s.address), s.address, W, H);
    },
  });
  const lit = (v: V | undefined): number | null => (v === undefined || v === null ? null : typeof v === "string" ? (/^(black|#0{3}|#0{6})$/i.test(v) ? 0 : 1) : v instanceof Tuple ? (v.items.some((x) => real(x) > 0) ? 1 : 0) : int(v, "a colour") ? 1 : 0);
  const spots = (v: V, vm: Caller): number[] => listOf(v, vm).flatMap((x) => (x instanceof Tuple || x instanceof List ? spots(x, vm) : [Math.trunc(real(x, "a position"))]));
  class Pen extends Thing { readonly cls = PEN; readonly on: OledDriver; constructor(o: Oled) { super(); this.on = new OledDriver(o.w, o.h); this.on.bits = new Uint8Array((o.w * o.h) / 8); } }
  const corners = (name: string, v: V | undefined, vm: Caller) => { const p = v === undefined ? [] : spots(v, vm); if (p.length !== 4) raise("ValueError", "coordinate list must contain exactly 2 coordinates", `${name}() takes two corners: draw.${name}((0, 0, 40, 20), outline="white")`); if (p[2] < p[0] || p[3] < p[1]) raise("ValueError", "x1 must be greater than or equal to x0", "The first corner is the top left, and the second the bottom right"); return p; };
  const PEN: Class = new Class("ImageDraw", [], new Map(), { methods: {
    text: (p: Pen, args, names, vm) => {
      const [xy, t, fill] = inputs("text", args, names, ["xy", "text", "fill", "font", "anchor", "spacing"], 2), [x, y] = spots(xy!, vm), c = fill === undefined ? 1 : lit(fill);
      if (typeof t !== "string") raise("TypeError", "expected string", `draw.text() only draws text, and this is ${aType(t!)}. Use str(...) or an f-string.`);
      if (c === null) return null; p.on.wrap(false); p.on.textSize(1); p.on.textColor(c);
      (t as string).split("\n").forEach((line, i) => { p.on.setCursor(x, y + 2 + i * 11); p.on.print(line); }); return null;
    },
    rectangle: (p: Pen, args, names, vm) => { const [xy, fill, edge] = inputs("rectangle", args, names, ["xy", "fill", "outline", "width"], 1), [x, y, a, b] = corners("rectangle", xy, vm), f = lit(fill), o = lit(edge); if (f !== null) p.on.fill(x, y, a - x + 1, b - y + 1, f); if (o !== null || f === null) p.on.rect(x, y, a - x + 1, b - y + 1, o ?? 1); return null; },
    ellipse: (p: Pen, args, names, vm) => {
      const [xy, fill, edge] = inputs("ellipse", args, names, ["xy", "fill", "outline", "width"], 1), [x, y, a, b] = corners("ellipse", xy, vm), f = lit(fill), o = lit(edge) ?? (f === null ? 1 : null), cx = (x + a) / 2, cy = (y + b) / 2, rx = (a - x + 1) / 2, ry = (b - y + 1) / 2;
      const half = (r: number, d: number, w: number) => (Math.abs(d) >= r ? -1 : w * Math.sqrt(1 - (d / r) ** 2));
      for (let r = Math.max(0, y); r <= Math.min(p.on.h - 1, b); r++) { const w = half(ry, r - cy, rx), n = half(ry - 1, r - cy, rx - 1); for (let c = Math.max(0, x); c <= Math.min(p.on.w - 1, a); c++) { const d = Math.abs(c - cx); if (d > w) continue; const ring = d > n; if (ring && o !== null) p.on.pixel(c, r, o); else if (f !== null) p.on.pixel(c, r, f); } }
      return null;
    },
    line: (p: Pen, args, names, vm) => { const [xy, fill, wide] = inputs("line", args, names, ["xy", "fill", "width"], 1), s = spots(xy!, vm), c = fill === undefined ? 1 : lit(fill), w = Math.max(1, num(wide, 1, "width")); if (c === null) return null; for (let i = 0; i + 3 < s.length; i += 2) { const flat = Math.abs(s[i + 2] - s[i]) >= Math.abs(s[i + 3] - s[i + 1]); for (let k = 0; k < Math.min(w, 64); k++) { const d = k - ((w - 1) >> 1); p.on.line(s[i] + (flat ? 0 : d), s[i + 1] + (flat ? d : 0), s[i + 2] + (flat ? 0 : d), s[i + 3] + (flat ? d : 0), c); } } return null; },
    point: (p: Pen, args, names, vm) => { const [xy, fill] = inputs("point", args, names, ["xy", "fill"], 1), s = spots(xy!, vm), c = fill === undefined ? 1 : lit(fill); if (c !== null) for (let i = 0; i + 1 < s.length; i += 2) p.on.pixel(s[i], s[i + 1], c); return null; },
    polygon: (p: Pen, args, names, vm) => { const [xy, fill, edge] = inputs("polygon", args, names, ["xy", "fill", "outline"], 1), s = spots(xy!, vm), f = lit(fill), o = lit(edge) ?? f ?? 1; if (f !== null) for (let i = 2; i + 3 < s.length; i += 2) p.on.triangle([s[0], s[1], s[i], s[i + 1], s[i + 2], s[i + 3]], f, true); for (let i = 0; i + 1 < s.length; i += 2) p.on.line(s[i], s[i + 1], s[(i + 2) % s.length], s[(i + 3) % s.length], o); return null; },
  } });
  class Page extends Thing { readonly cls = PAGE; pen: Pen | null = null; constructor(readonly to: Oled) { super(); } }
  const PAGE: Class = new Class("canvas", [], new Map(), { methods: { __enter__: (c: Page) => (c.pen = new Pen(c.to)), __exit__: (c: Page) => { c.to.show(c.pen!.on.bits!); return null; } }, make: (args) => { need("canvas", args, 1); return args[0] instanceof Oled ? new Page(args[0]) : raise("TypeError", "expected a device", `canvas() needs the screen: with canvas(device) as draw. This is ${aType(args[0])}.`); } });

  const PINS: Record<string, V> = { ...Object.fromEntries(Array.from({ length: 26 }, (_, i) => [`D${i + 2}`, new PinName(i + 2)])), SDA: new PinName(2), SCL: new PinName(3), CE0: new PinName(8), MISO: new PinName(9), MOSI: new PinName(10), SCLK: new PinName(11) };
  const tone = (name: string, f: (v: V) => number) => fn(name, (args) => { need(name, args, 1); return flt(f(args[0])); });
  const shuffled = (): Record<string, V> => ({ ...shared.random(), shuffle: fn("shuffle", ([l]) => { if (!(l instanceof List)) return raise("TypeError", "expected a list", "shuffle() mixes up a list"); for (let i = l.items.length - 1; i > 0; i--) { const j = Math.floor(hw.random() * (i + 1)); [l.items[i], l.items[j]] = [l.items[j], l.items[i]]; } return null; }), sample: fn("sample", ([l, n], _k, vm) => { const all = [...listOf(l, vm)], out: V[] = []; if (int(n) > all.length) raise("ValueError", "Sample larger than population", "sample() can't pick more things than there are"); for (let k = int(n); k > 0; k--) out.push(...all.splice(Math.floor(hw.random() * all.length), 1)); return new List(out); }) });
  const old = { sleep_ms: TICKING("time.sleep(0.5) for half a second"), sleep_us: TICKING("time.sleep()"), ticks_ms: TICKING("time.monotonic(), which counts in seconds"), ticks_us: TICKING("time.monotonic(), which counts in seconds"), ticks_diff: TICKING("time.monotonic() and subtract"), ticks_add: TICKING("time.monotonic() and add") };
  const LIBRARIES: Record<string, () => Module> = {
    gpiozero: () => new Module("gpiozero", gpiozero(), missing), RPi: () => new Module("RPi", { GPIO: gpio }), "RPi.GPIO": () => gpio,
    "gpiozero.tones": () => new Module("gpiozero.tones", { Tone: new Class("Tone", [], new Map<string, V>([["from_note", tone("from_note", pitch)], ["from_frequency", tone("from_frequency", (v) => real(v))], ["from_midi", tone("from_midi", (v) => 440 * 2 ** ((real(v) - 69) / 12))]]), { make: (args) => { need("Tone", args, 1); return flt(pitch(args[0])); } }) }),
    time: () => new Module("time", time(), old), signal: () => new Module("signal", { pause: fn("pause", (_a, _n, vm) => hold(vm, () => undefined)) }, { signal: "ProtoLab only has pause() from this library" }),
    math: () => new Module("math", shared.math()), random: () => new Module("random", shuffled()), sys: () => new Module("sys", { ...shared.sys(), platform: "linux", version: "3.13.5", argv: new List(["main.py"]) }),
    board: () => new Module("board", PINS), adafruit_dht: () => new Module("adafruit_dht", { DHT11: dht("DHT11"), DHT22: dht("DHT22") }), mpu6050: () => new Module("mpu6050", { mpu6050: TILT }), smbus: () => new Module("smbus", { SMBus: SMBUS }), smbus2: () => new Module("smbus2", { SMBus: SMBUS }, { i2c_msg: "ProtoLab only has SMBus from this library" }),
    "RPLCD.i2c": () => new Module("RPLCD.i2c", { CharLCD: LCD_I2C }), "RPLCD.gpio": () => new Module("RPLCD.gpio", { CharLCD: LCD_PINS }), RPLCD: () => new Module("RPLCD", { i2c: module("RPLCD.i2c"), gpio: module("RPLCD.gpio") }, { CharLCD: "This screen comes in two kinds: from RPLCD.i2c import CharLCD, or from RPLCD.gpio import CharLCD" }),
    "luma.core.interface.serial": () => new Module("luma.core.interface.serial", { i2c: WIRES }, { spi: "ProtoLab's OLED uses I2C: from luma.core.interface.serial import i2c" }), "luma.core.render": () => new Module("luma.core.render", { canvas: PAGE }), "luma.oled.device": () => new Module("luma.oled.device", { ssd1306: OLED }, { sh1106: "ProtoLab's OLED is an ssd1306: from luma.oled.device import ssd1306" }),
  };
  const ready = new Map<string, Module>(), told = new Set<string>();
  function module(name: string): Module { const m = ready.get(name) ?? LIBRARIES[name](); ready.set(name, m); return m; }
  return {
    module: (name) => {
      if (Object.hasOwn(LIBRARIES, name)) {
        const top = name.split(".")[0], pip = INSTALL[top];
        if (pip && !told.has(top)) { told.add(top); hw.report({ rule: "library-file", severity: "info", title: `${top} isn't on a new Raspberry Pi`, message: `It works here straight away. On a real one, open the Terminal and type: pip install ${pip}${NEEDS_I2C.has(name) ? ". I2C also starts switched off. Turn it on in Raspberry Pi Configuration, under Interfaces" : ""}. If pip refuses, it wants a virtual environment first: python3 -m venv --system-site-packages env, then source env/bin/activate.` }); }
        return module(name);
      }
      const top = name.split(".")[0];
      return raise("ImportError", `no module named '${name}'`, Object.hasOwn(ABSENT, top) ? `${ABSENT[top]}.` : `ProtoLab doesn't have a library called "${name}". Its Raspberry Pi has gpiozero, RPi.GPIO, time, math, random and a few more, listed in the README.`);
    },
    names: (name) => (Object.hasOwn(LIBRARIES, name) ? Object.keys(module(name).items) : []),
    find: (name) => { for (const [is, say] of FIND) if (is.test(name)) return name.replace(is, say); return undefined; },
    ended: () => {
      const busy = [...zero.all].filter((d) => d.busy()), calls = [...events.values()].some((e) => e.calls.length);
      if (busy.length || calls || [...waves.values()].some((w) => w.on && w.duty)) hw.report({ rule: "program-ended", severity: "warning", title: "Your program reached its end", message: `${busy.length ? `When a program ends, gpiozero switches its pins off, so ${busy.length === 1 ? `your ${busy[0].cls.name} on GPIO${busy[0].pins[0]} stopped` : "everything stopped"}.` : "Nothing is left running to answer the pins."} To keep going, add these two lines at the end: from signal import pause, then pause().` });
      for (const d of [...zero.all]) d.close();
      // RPi.GPIO leaves pins as they were until cleanup(), but its PWM and its callbacks end with the program.
      for (const p of [...events.keys()]) unhook(p);
      for (const w of waves.values()) w.stop();
      for (const o of screens) if (hw.devices.answers(o.id)) o.show(new Uint8Array((o.w * o.h) / 8));
    },
  };
}
