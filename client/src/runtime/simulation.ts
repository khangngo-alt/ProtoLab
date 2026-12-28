import type { ProjectDoc } from "@protolab/shared";
import { buildNetlist } from "../circuit/netlist";
import { inspect, pinLabel, type Finding } from "../circuit/rules";
import { solveDoc, type Solution } from "../circuit/solveDoc";
import { LED_BURN_A } from "../parts/led";
import type { Interaction, PinState, PinStates } from "../parts/types";
import { VCC } from "../parts/uno";
import { compile } from "./cpp/compile";
import { CodeError } from "./errors";
import type { Hardware } from "./natives";
import { VM } from "./vm";

export interface LedState { current: number; brightness: number; burned: boolean }
export interface Snapshot { timeMs: number; pins: Record<string, PinState>; leds: Record<string, LedState>; findings: Finding[]; halted: boolean }

const PWM_HZ: Record<string, number> = { D3: 490, D5: 980, D6: 980, D9: 490, D10: 490, D11: 490 };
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
  private vm: VM | null = null;
  private readonly regs: Record<string, { mode: 0 | 1 | 2; level: 0 | 1; duty?: number }> = {};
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
    this.board = doc.parts.find((p) => p.type === "arduino-uno")?.id;
    if (!this.board) { this.error = { message: "Add an Arduino Uno to the workbench first. The code needs a board to run on.", line: 1 }; this.halted = true; return; }
    try { this.vm = new VM(compile(doc.files[0].content), this.hardware()); } catch (e) { this.fail(e); }
  }

  get timeMs() { return (this.vm?.time ?? 0) / 1000; }
  takeSerial() { const s = this.out; this.out = ""; return s; }
  sendSerial(text: string) { this.rx.push(...new TextEncoder().encode(text)); }
  interact(part: string, state: Interaction) { this.settle(); this.act[part] = { ...this.act[part], ...state }; this.solutions.clear(); }
  updateDoc(doc: ProjectDoc) { this.settle(); this.doc = doc; this.net = buildNetlist(doc); this.solutions.clear(); this.found.clear(); }

  advance(ms: number) {
    const vm = this.vm;
    if (!vm || this.halted) return;
    const end = vm.time + ms * 1000;
    while (vm.time < end && !this.halted) {
      const stop = Math.min(end, this.windowStart + WINDOW_US);
      try { vm.run(stop); } catch (e) { this.fail(e); }
      this.settle();
      if (vm.time >= this.windowStart + WINDOW_US || vm.time >= end || this.halted) this.closeWindow();
    }
  }

  snapshot(): Snapshot {
    const pins: Snapshot["pins"] = {};
    for (const [k, r] of Object.entries(this.regs)) pins[k] = this.pinState(r, r.level);
    return { timeMs: this.timeMs, pins, leds: this.leds, findings: [...this.found.values()], halted: this.halted };
  }

  private fail(e: unknown) {
    if (!(e instanceof CodeError)) throw e;
    this.error = { message: e.message, line: e.line };
    this.halted = true;
  }
  private report(f: Finding) { const k = `${f.rule}:${f.parts}:${f.title}`; if (!this.found.has(k)) this.found.set(k, f); }

  private pinState(r: { mode: 0 | 1 | 2; duty?: number }, level: 0 | 1): PinState {
    return r.mode === 1 ? { mode: "output", level, ...(r.duty !== undefined && { duty: r.duty }) } : { mode: r.mode === 2 || level ? "input_pullup" : "input", level: 0 };
  }

  private solveWith(high: (pin: string, duty: number) => boolean): Solution {
    const pins: PinStates = {};
    let key = "";
    for (const [name, r] of Object.entries(this.regs)) {
      const level = r.duty === undefined ? r.level : high(name, r.duty) ? 1 : 0;
      pins[name] = this.pinState({ mode: r.mode }, level);
      key += `${name}${r.mode}${level}`;
    }
    let s = this.solutions.get(key);
    if (!s) {
      const act: Record<string, Interaction> = { ...this.act };
      for (const id of this.burned) act[id] = { ...act[id], burned: true };
      s = solveDoc(this.doc, { pins: { [this.board!]: pins }, act }, this.net);
      this.solutions.set(key, s);
    }
    return s;
  }

  /** Accounts for the time since the last pin change, using the pin levels that held during it. */
  private settle() {
    if (!this.vm || !this.board) return;
    const dt = this.vm.time - this.chargedAt;
    if (dt <= 0) return;
    this.chargedAt = this.vm.time;
    // PWM pins switch on together, so sorting their duties splits a cycle into a few constant slices.
    const duties = [...new Set([0, 1, ...Object.values(this.regs).flatMap((r) => (r.duty === undefined ? [] : [r.duty]))])].sort((a, b) => a - b);
    for (let i = 1; i < duties.length; i++) {
      const s = this.solveWith((_p, d) => d >= duties[i]);
      for (const f of inspect(this.doc, s)) { this.report(f); if (f.rule === "short-circuit") this.halted = true; }
      let blew = false;
      s.elements.forEach((e, k) => {
        if (e.el.kind !== "D") return;
        this.charge[e.part] = (this.charge[e.part] ?? 0) + Math.max(0, s.amps[k]) * dt * (duties[i] - duties[i - 1]);
        if (s.amps[k] > LED_BURN_A && !this.halted) { this.burned.add(e.part); blew = true; }
      });
      if (blew) this.solutions.clear();
    }
  }
  private closeWindow() {
    const span = this.vm!.time - this.windowStart;
    if (span <= 0) return;
    this.leds = {};
    for (const p of this.doc.parts) {
      if (p.type !== "led") continue;
      const burned = this.burned.has(p.id);
      const current = burned ? 0 : (this.charge[p.id] ?? 0) / span;
      // The eye responds roughly to the square root of light, so dim LEDs still look lit.
      this.leds[p.id] = { current, brightness: current < 1e-5 ? 0 : Math.min(1, Math.sqrt(current / 0.015)), burned };
    }
    this.charge = {};
    this.windowStart = this.vm!.time;
  }

  private pinName(n: number): string {
    if (n >= 0 && n <= 13) return `D${n}`;
    if (n >= 14 && n <= 19) return `A${n - 14}`;
    throw new CodeError(`An Uno has no pin ${n}. Use 0 to 13, or A0 to A5.`, 0);
  }
  private reg(name: string) { return (this.regs[name] ??= { mode: 0, level: 0 }); }
  private set(name: string, next: { mode?: 0 | 1 | 2; level?: 0 | 1; duty?: number }) {
    const r = this.reg(name);
    const to = { mode: next.mode ?? r.mode, level: next.level ?? r.level, duty: next.duty };
    if (to.mode === r.mode && to.level === r.level && to.duty === r.duty) return;
    this.settle();
    Object.assign(r, to);
  }
  private now(): Solution {
    const t = this.vm!.time / 1e6;
    return this.solveWith((p, duty) => (t * (PWM_HZ[p] ?? 490)) % 1 < duty);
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
        this.set(name, { mode, level: mode === 2 ? 1 : mode === 0 ? 0 : this.reg(name).level });
      },
      digitalWrite: (p, v) => this.set(this.pinName(p), { level: v ? 1 : 0 }),
      analogWrite: (p, v) => {
        const name = this.pinName(p);
        if (v <= 0 || v >= 255 || !(name in PWM_HZ)) this.set(name, { mode: 1, level: v >= (name in PWM_HZ ? 1 : 128) ? 1 : 0 });
        else this.set(name, { mode: 1, level: 1, duty: v / 255 });
      },
      digitalRead: (p) => {
        const name = this.pinName(p);
        this.reg(name);
        const s = this.now();
        if (s.isFloating(this.board!, name)) { this.reportFloating(name); return this.noise() < 0.5 ? 0 : 1; }
        const v = s.voltage(this.board!, name);
        return v >= 0.6 * VCC ? 1 : v <= 0.3 * VCC ? 0 : this.noise() < 0.5 ? 0 : 1;
      },
      analogRead: (p) => {
        const name = this.pinName(p < 6 ? p + 14 : p);
        if (!name.startsWith("A")) throw new CodeError(`analogRead() only works on A0 to A5, not pin ${p}`, 0);
        this.reg(name);
        const s = this.now();
        if (s.isFloating(this.board!, name)) { this.reportFloating(name); return 200 + Math.floor(this.noise() * 400); }
        return Math.min(1023, Math.max(0, Math.floor((s.voltage(this.board!, name) / VCC) * 1024)));
      },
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
