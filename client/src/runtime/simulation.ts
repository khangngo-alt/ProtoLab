import type { ProjectDoc } from "@protolab/shared";
import { pwmSlices } from "../circuit/meter";
import { buildNetlist } from "../circuit/netlist";
import { inspect, pinLabel, type Finding } from "../circuit/rules";
import { solveDoc, type Solution } from "../circuit/solveDoc";
import { ACTIVE_HZ } from "../parts/buzzers";
import { boardPart, boardSpec, findDef } from "../parts/registry";
import { LED_BURN_A } from "../parts/led";
import type { Board, Interaction, PinState, PinStates } from "../parts/types";
import { compile } from "./cpp/compile";
import { CodeError } from "./errors";
import type { Hardware } from "./natives";
import { VM } from "./vm";

export interface LedState { current: number; brightness: number; burned: boolean }
export interface Snapshot {
  timeMs: number; pins: Record<string, PinState>; leds: Record<string, LedState>; findings: Finding[]; halted: boolean;
  /** The note each sounding buzzer is making, in hertz. */
  sounds: Record<string, number>;
  /** Volts stored in each capacitor. */
  caps: Record<string, number>;
}
/** One light: the part's id, plus the light's own name when the part has several. */
export const lightKey = (part: string, name?: string) => (name ? `${part}.${name}` : part);
/** What burned lights look like to the circuit. */
export function burnedAct(keys: Iterable<string>): Record<string, Interaction> {
  const act: Record<string, Interaction> = {};
  // An imported part's id may contain a dot of its own, so each key is entered both ways. A name that matches nothing is ignored.
  for (const key of keys) {
    const cut = key.lastIndexOf(".");
    (act[key] ??= {}).burned = true;
    if (cut > 0) (act[key.slice(0, cut)] ??= {})[`burned:${key.slice(cut + 1)}`] = true;
  }
  return act;
}

/** Capacitors move at most this far per step, which keeps charging curves within about 2%. */
const STEP_V = 0.15, MIN_STEP_S = 2e-6;
/** The lowest and highest notes worth playing. */
const HEARD = { min: 20, max: 20_000 };
/** With no swing for this long, a buzzer has gone quiet. */
const QUIET_US = 60_000;
/** Longer than any half-swing of a note. */
const STEADY_US = 300_000;
/** Rules that stop the simulation. */
const HALTS = new Set(["short-circuit", "knob-short"]);
/** Brightness is averaged over this window, like an eye would. */
const WINDOW_US = 10_000;
const TX_BUFFER = 64;

/** One running project: the sketch, the circuit and the clock. No DOM, so it runs in a worker or a test. */
export class Simulation {
  doc: ProjectDoc;
  error: { message: string; line: number } | null = null;
  halted = false;

  private net;
  private readonly board: string | undefined;
  private readonly spec: Board | undefined;
  private caps: Record<string, number> = {};
  private stepS = MIN_STEP_S;
  /** The pin playing a tone(), and when it should stop. */
  private toning: { pin: string; until: number } | null = null;
  /** For each passive buzzer: which way it is pushed, when it last swung, and the time between swings. */
  private readonly swings = new Map<string, { high: boolean; at: number; period: number; since: number }>();
  private cycles: Record<string, number> = {};
  private sounds: Record<string, number> = {};
  private vm: VM | null = null;
  /** Virtual microseconds, used when there is no board to keep time. */
  private idleClock = 0;
  private readonly regs: Record<string, { mode: 0 | 1 | 2; level: 0 | 1; duty?: number; hz?: number }> = {};
  private readonly act: Record<string, Interaction> = {};
  private readonly burned = new Set<string>();
  private solutions = new Map<string, Solution>();
  private readonly found = new Map<string, Finding>();
  private charge: Record<string, number> = {};
  private chargedAt = 0;
  private windowStart = 0;
  private leds: Record<string, LedState> = {};
  private seed = 1;
  private out = "";
  private readonly rx: number[] = [];
  private byteUs = 0;
  private txEnd = 0;

  constructor(doc: ProjectDoc) {
    this.doc = doc;
    this.net = buildNetlist(doc);
    const board = boardPart(doc);
    this.board = board?.id;
    this.spec = boardSpec(board?.type);
    this.trackCaps();
    if (!this.board) {
      if (!doc.parts.some((p) => findDef(p.type)?.category === "Power")) this.fail(new CodeError("Nothing here has power. Add an Arduino board to run code, or a battery to power a circuit by itself.", 1));
      return;
    }
    try { this.vm = new VM(compile(doc.files[0].content), this.hardware()); } catch (e) { this.fail(e); }
  }

  private get clock() { return this.vm?.time ?? this.idleClock; }
  get timeMs() { return this.clock / 1000; }
  takeSerial() { const s = this.out; this.out = ""; return s; }
  sendSerial(text: string) { this.rx.push(...new TextEncoder().encode(text)); }
  interact(part: string, state: Interaction) { this.settle(); this.act[part] = { ...this.act[part], ...state }; this.solutions.clear(); this.stepS = MIN_STEP_S; }
  updateDoc(doc: ProjectDoc) { this.settle(); this.doc = doc; this.net = buildNetlist(doc); this.trackCaps(); this.solutions.clear(); this.found.clear(); }
  /** Keeps the charge of capacitors that are still here. New ones start empty. */
  private trackCaps() { this.caps = Object.fromEntries(this.doc.parts.filter((p) => p.type === "capacitor").map((p) => [p.id, this.caps[p.id] ?? 0])); this.stepS = MIN_STEP_S; }
  private get timed() { for (const _ in this.caps) return true; return false; }

  advance(ms: number) {
    if (this.halted) return;
    const end = this.clock + ms * 1000;
    while (this.clock < end && !this.halted) {
      const stop = Math.min(end, this.windowStart + WINDOW_US, this.toning?.until ?? Infinity);
      try { if (this.vm) this.vm.run(stop); else this.idleClock = stop; } catch (e) { this.fail(e); }
      this.settle();
      if (this.toning && this.clock >= this.toning.until) this.silence();
      if (this.clock >= this.windowStart + WINDOW_US || this.clock >= end || this.halted) this.closeWindow();
    }
  }

  snapshot(): Snapshot {
    return { timeMs: this.timeMs, pins: this.pins(), leds: this.leds, findings: [...this.found.values()], halted: this.halted, sounds: this.halted ? {} : this.sounds, caps: this.caps };
  }

  private fail(e: unknown) {
    if (!(e instanceof CodeError)) throw e;
    this.error = { message: e.message, line: e.line };
    this.halted = true;
  }
  private report(f: Finding) { const k = `${f.rule}:${f.parts}:${f.title}`; if (!this.found.has(k)) this.found.set(k, f); }

  private pinState(r: { mode: 0 | 1 | 2; duty?: number; hz?: number }, level: 0 | 1): PinState {
    return r.mode === 1 ? { mode: "output", level, ...(r.duty !== undefined && { duty: r.duty, ...(r.hz && { hz: r.hz }) }) } : { mode: r.mode === 2 || level ? "input_pullup" : "input", level: 0 };
  }

  private pins(): PinStates { return Object.fromEntries(Object.entries(this.regs).map(([k, r]) => [k, this.pinState(r, r.level)])); }
  private solveAt(pins: PinStates): Solution {
    let key = "";
    for (const name in pins) key += `${name}${pins[name].mode}${pins[name].level}`;
    let s = this.solutions.get(key);
    if (!s) {
      const act: Record<string, Interaction> = { ...this.act };
      for (const [id, a] of Object.entries(burnedAct(this.burned))) act[id] = { ...act[id], ...a };
      s = solveDoc(this.doc, { pins: this.board ? { [this.board]: pins } : {}, act }, this.net);
      this.solutions.set(key, s);
    }
    return s;
  }

  private hzOf(name: string, p: PinState) { return p.hz ?? this.spec?.pwm[name] ?? 490; }

  /** Accounts for the time since the last pin change, using the pin levels that held during it. */
  private settle() {
    const dt = this.clock - this.chargedAt;
    if (dt <= 0) return;
    const from = this.chargedAt, pins = this.pins();
    this.chargedAt = this.clock;
    if (this.timed) this.settleTimed(pins, from, this.clock);
    else pwmSlices(pins, (levels, share) => { const s = this.solveAt(levels); this.check(s); this.collect(s, dt * share); });
    this.listen(pins, from, dt);
  }
  /** Safety checks. Capacitors count as settled here: a brief rush of current while one fills isn't a fault. */
  private check(s: Solution) {
    for (const f of inspect(this.doc, s)) { this.report(f); if (HALTS.has(f.rule)) this.halted = true; }
    let blew = false;
    s.elements.forEach((e, k) => {
      if (e.el.kind !== "D" || e.el.silent || s.amps[k] <= LED_BURN_A || this.halted) return;
      this.burned.add(lightKey(e.part, e.el.name)); blew = true;
    });
    if (blew) this.solutions.clear();
  }
  /** Adds up the charge through every light and buzzer. */
  private collect(s: Solution, us: number) {
    s.elements.forEach((e, k) => {
      if (e.el.kind !== "D") return;
      const key = lightKey(e.part, e.el.name);
      this.charge[key] = (this.charge[key] ?? 0) + Math.max(0, s.amps[k]) * us;
    });
  }
  /** With capacitors, voltages depend on history: follow every PWM edge and take steps small enough to draw the curve. */
  private settleTimed(pins: PinStates, from: number, to: number) {
    const moving = Object.entries(pins).filter(([, p]) => p.duty !== undefined).map(([name, p]) => ({ name, duty: p.duty!, period: 1e6 / this.hzOf(name, p) }));
    for (let t = from; t < to && !this.halted;) {
      let next = to;
      const levels = { ...pins };
      for (const m of moving) {
        const n = Math.floor(t / m.period + 1e-9), fall = (n + m.duty) * m.period, high = t < fall - 1e-6;
        levels[m.name] = { mode: pins[m.name].mode, level: high ? 1 : 0 };
        next = Math.min(next, high ? fall : (n + 1) * m.period);
      }
      const base = this.solveAt(levels);
      this.check(base);
      if (moving.length) this.stepS = Math.min(this.stepS, 1e-4);
      for (let left = (next - t) / 1e6; left > 1e-12;) {
        let h = Math.min(this.stepS, left), s = base.after(h, this.caps), moved = this.furthest(s);
        while (moved > STEP_V && h > MIN_STEP_S) { h = Math.max(MIN_STEP_S, h / 2); s = base.after(h, this.caps); moved = this.furthest(s); }
        for (const id in this.caps) this.caps[id] = s.voltage(id, "P") - s.voltage(id, "N");
        this.collect(s, h * 1e6);
        left -= h;
        this.stepS = moved < STEP_V / 3 ? h * 2 : h;
      }
      t = next;
    }
    this.caps = { ...this.caps }; // snapshots already sent out must not change
  }
  private furthest(s: Solution) { let most = 0; for (const id in this.caps) most = Math.max(most, Math.abs(s.voltage(id, "P") - s.voltage(id, "N") - this.caps[id])); return most; }

  /** Works out what each passive buzzer is doing. It makes a sound only while its voltage keeps swinging. */
  private listen(pins: PinStates, from: number, dt: number) {
    for (const p of this.doc.parts) {
      if (p.type !== "buzzer-passive") continue;
      let low = Infinity, high = -Infinity;
      pwmSlices(pins, (levels) => { const s = this.solveAt(levels), v = s.voltage(p.id, "P") - s.voltage(p.id, "N"); low = Math.min(low, v); high = Math.max(high, v); });
      if (high - low > 1) {
        const movers = Object.entries(pins).filter(([name, x]) => x.duty !== undefined && this.reaches(name, p.id));
        const hz = Math.max(0, ...movers.map(([name, x]) => this.hzOf(name, x)));
        this.cycles[p.id] = (this.cycles[p.id] ?? 0) + (hz * dt) / 1e6;
        this.swings.delete(p.id);
        continue;
      }
      const up = high > 1 || high < -1, was = this.swings.get(p.id);
      if (!was) this.swings.set(p.id, { high: up, at: -Infinity, period: Infinity, since: from });
      else if (up !== was.high) { if (up) { was.period = from - was.at; was.at = from; } was.high = up; was.since = from; }
      if (up && this.clock - (was?.since ?? from) > STEADY_US) this.report({
        rule: "buzzer-steady", severity: "warning", parts: [p.id], wires: [], title: "This buzzer needs tone(), not HIGH",
        message: "A passive buzzer is a tiny speaker. A steady HIGH pushes its disc once and leaves it there, so you hear nothing. Use tone(pin, 440) to make it vibrate and noTone(pin) to stop. An active buzzer is the kind that beeps from HIGH alone.",
      });
    }
  }
  private reaches(pin: string, part: string) {
    const start = this.net.netOf(this.board!, pin), ends = [this.net.netOf(part, "P"), this.net.netOf(part, "N")];
    if (ends.includes(start)) return true;
    return this.solveAt(this.pins()).elements.some((e) => e.el.kind !== "V" && !(e.el.kind === "R" && e.el.leak) && ((e.i === start && ends.includes(e.j)) || (e.j === start && ends.includes(e.i))));
  }
  private closeWindow() {
    const span = this.clock - this.windowStart;
    if (span <= 0) return;
    this.leds = {};
    this.sounds = {};
    for (const p of this.doc.parts) for (const el of findDef(p.type)?.elements(p, {}, {}) ?? []) {
      if (p.type === "buzzer-passive") {
        const w = this.swings.get(p.id), swung = w && this.clock - w.at < QUIET_US;
        const hz = this.cycles[p.id] ? (this.cycles[p.id] * 1e6) / span : swung ? 1e6 / w.period : 0;
        if (hz >= HEARD.min && hz <= HEARD.max) this.sounds[p.id] = Math.round(hz);
        continue;
      }
      if (el.kind !== "D") continue;
      const key = lightKey(p.id, el.name), burned = this.burned.has(key), current = burned ? 0 : (this.charge[key] ?? 0) / span;
      if (el.silent) { if (current > 0.003) this.sounds[p.id] = ACTIVE_HZ; continue; }
      // The eye responds roughly to the square root of light, so dim LEDs still look lit.
      this.leds[key] = { current, brightness: current < 1e-5 ? 0 : Math.min(1, Math.sqrt(current / 0.015)), burned };
    }
    this.charge = {};
    this.cycles = {};
    this.windowStart = this.clock;
  }

  private silence() { const pin = this.toning?.pin; this.toning = null; if (pin && this.regs[pin]?.hz) this.set(pin, { level: 0 }); }

  private pinName(n: number): string {
    const name = n > 13 ? `A${n - 14}` : `D${n}`, { io, short } = this.spec!;
    if (io.includes(name)) return name;
    throw new CodeError(`${/^[AEIOU]/.test(short) ? "An" : "A"} ${short} has no pin ${n > 13 && n < 22 ? name : n}. Use 0 to 13, or A0 to ${io.at(-1)}.`, 0);
  }
  /** True, with a note for the student, when this pin has no digital side. */
  private analogOnly(name: string): boolean {
    if (!this.spec!.analogOnly.includes(name)) return false;
    this.report({
      rule: "analog-only", severity: "warning", parts: [this.board!], wires: [], title: `${name} only works with analogRead()`,
      message: `A6 and A7 on a Nano go straight to the part of the chip that measures voltage, so digitalRead() and digitalWrite() do nothing there. Use D2 to D13, or A0 to A5, for this job.`,
    });
    return true;
  }
  private reg(name: string) { return (this.regs[name] ??= { mode: 0, level: 0 }); }
  private set(name: string, next: { mode?: 0 | 1 | 2; level?: 0 | 1; duty?: number; hz?: number }) {
    const r = this.reg(name);
    const to = { mode: next.mode ?? r.mode, level: next.level ?? r.level, duty: next.duty, hz: next.hz };
    if (to.mode === r.mode && to.level === r.level && to.duty === r.duty && to.hz === r.hz) return;
    this.settle();
    Object.assign(r, to);
    this.stepS = MIN_STEP_S;
  }
  private now(): Solution {
    const t = this.vm!.time / 1e6, pins = this.pins();
    for (const p in pins) { const { duty, mode } = pins[p]; if (duty !== undefined) pins[p] = { mode, level: (t * this.hzOf(p, pins[p])) % 1 < duty ? 1 : 0 }; }
    if (!this.timed) return this.solveAt(pins);
    this.settle();
    return this.solveAt(pins).instant(this.caps);
  }
  private noise() { // mulberry32: repeatable from run to run
    let t = (this.seed = (this.seed + 0x6d2b79f5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  private reportFloating(name: string) {
    const analog = name.startsWith("A");
    this.report({
      rule: "floating-input", severity: "warning", parts: [this.board!], wires: [], title: `${analog ? name : pinLabel(name)} is floating`.replace(/^p/, "P"),
      message: `Your code reads this pin while nothing holds it HIGH or LOW, so it picks up electrical noise and returns random values. ${analog ? "Connect it to a sensor or a voltage divider." : `Use pinMode(${name.slice(1)}, INPUT_PULLUP) and wire the button to GND, or add a 10 kΩ resistor from the pin to GND.`}`,
    });
  }

  private hardware(): Hardware {
    return {
      pinMode: (p, m) => {
        const mode = (m === 1 || m === 2 ? m : 0) as 0 | 1 | 2;
        const name = this.pinName(p);
        if (mode === 1 && this.analogOnly(name)) return;
        this.set(name, { mode, level: mode === 2 ? 1 : mode === 0 ? 0 : this.reg(name).level });
      },
      digitalWrite: (p, v) => { const name = this.pinName(p); if (!this.analogOnly(name)) this.set(name, { level: v ? 1 : 0 }); },
      analogWrite: (p, v) => {
        const name = this.pinName(p);
        if (this.analogOnly(name)) return;
        const pwm = name in this.spec!.pwm;
        if (v <= 0 || v >= 255 || !pwm) this.set(name, { mode: 1, level: v >= (pwm ? 1 : 128) ? 1 : 0 });
        else this.set(name, { mode: 1, level: 1, duty: v / 255 });
      },
      digitalRead: (p) => {
        const name = this.pinName(p);
        if (this.analogOnly(name)) return 0;
        this.reg(name);
        const s = this.now(), { vcc } = this.spec!;
        if (s.isFloating(this.board!, name)) { this.reportFloating(name); return this.noise() < 0.5 ? 0 : 1; }
        const v = s.voltage(this.board!, name);
        return v >= 0.6 * vcc ? 1 : v <= 0.3 * vcc ? 0 : this.noise() < 0.5 ? 0 : 1;
      },
      analogRead: (p) => {
        const name = this.pinName(p < this.spec!.io.length - 14 ? p + 14 : p);
        if (!name.startsWith("A")) throw new CodeError(`analogRead() only works on A0 to ${this.spec!.io.at(-1)}, not pin ${p}`, 0);
        this.reg(name);
        const s = this.now();
        if (s.isFloating(this.board!, name)) { this.reportFloating(name); return 200 + Math.floor(this.noise() * 400); }
        return Math.min(1023, Math.max(0, Math.floor((s.voltage(this.board!, name) / this.spec!.vcc) * 1024)));
      },
      tone: (p, hz, ms) => {
        const name = this.pinName(p);
        if (this.analogOnly(name)) return;
        // There is one timer for this, so a second pin has to wait for noTone() on the first.
        if (this.toning && this.regs[this.toning.pin]?.hz && this.toning.pin !== name) return;
        if (hz < 31) throw new CodeError("tone() can't play notes below 31 Hz. Use noTone() to stop the sound.", 0);
        this.set(name, { mode: 1, level: 1, duty: 0.5, hz });
        this.toning = { pin: name, until: ms ? this.clock + ms * 1000 : Infinity };
      },
      noTone: (p) => { if (this.toning?.pin === this.pinName(p)) this.silence(); },
      serialBegin: (baud) => { if (baud < 300) throw new CodeError("Use a standard speed such as Serial.begin(9600)", 0); this.byteUs = 10e6 / baud; },
      serialWrite: (text) => {
        if (!this.byteUs) {
          this.report({
            rule: "serial-not-started", severity: "warning", parts: [this.board!], wires: [], title: "Serial was never started",
            message: "The sketch prints text but never calls Serial.begin(9600), so nothing is sent. Add it inside setup().",
          });
          return;
        }
        const t = this.vm!.time;
        this.txEnd = Math.max(this.txEnd, t) + new TextEncoder().encode(text).length * this.byteUs;
        if (this.txEnd - t > TX_BUFFER * this.byteUs) this.vm!.wakeAt = this.txEnd - TX_BUFFER * this.byteUs;
        this.out += text;
      },
      serialAvailable: () => this.rx.length,
      serialRead: () => this.rx.shift() ?? -1,
      random: () => this.noise(),
      seed: (n) => { this.seed = n | 0; },
      now: () => this.vm!.time,
      sleep: (us) => { this.vm!.wakeAt = this.vm!.time + us; },
    };
  }
}
