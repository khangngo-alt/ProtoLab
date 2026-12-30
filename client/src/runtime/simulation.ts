import type { ProjectDoc } from "@protolab/shared";
import { pwmSlices } from "../circuit/meter";
import { buildNetlist } from "../circuit/netlist";
import { analogRange, noPin, pinLabel, specOf } from "../circuit/board";
import { inspect, type Finding } from "../circuit/rules";
import { tooHigh } from "../circuit/voltChecks";
import { solveDoc, type Solution } from "../circuit/solveDoc";
import { ACTIVE_HZ } from "../parts/buzzers";
import { COIL_A, MOTOR_DRAG_V, MOTOR_FULL_V, MOTOR_START_V, STEPPER_FASTEST, STEPS_PER_TURN, SERVO_MAX_US, SERVO_MIN_US, SERVO_SPEED } from "../parts/motors";
import { Devices, type Bench, type ScreenView } from "./devices";
import { CLIMATE, DHT_LIMITS, dhtKind, PIR_HOLD_S, PIR_WARM_S, RANGE, US_PER_CM } from "../parts/sensors";
import { boardPart, defOf, findDef } from "../parts/registry";
import { LED_BURN_A } from "../parts/led";
import type { Board, Interaction, PinState, PinStates } from "../parts/types";
import { compile } from "./cpp/compile";
import { targetOf } from "./cpp/target";
import { CodeError } from "./errors";
import type { Esp32, Hardware } from "./natives";
import { Recorder, restsAt, type Level } from "./signals";
import { compilePython } from "./python/compile";
import { digits } from "./python/objects";
import { exportsOf, onBoard, type BoardHardware } from "./python/modules";
import type { SpiPins } from "./python/pi";
import { NEC_EVERY_US, necPulses, NecReader, type NecMessage } from "./nec";
import { VM, type Runner } from "./vm";

export interface LedState { current: number; brightness: number; burned: boolean }
export interface Snapshot {
  timeMs: number; pins: Record<string, PinState>; leds: Record<string, LedState>; findings: Finding[]; halted: boolean;
  /** The note each sounding buzzer is making, in hertz. */
  sounds: Record<string, number>;
  /** Volts stored in each capacitor. */
  caps: Record<string, number>;
  /** What moving parts and sensors are doing, as the circuit sees it. */
  state: Record<string, Interaction>;
  /** The same, for drawing: a servo's angle, a motor's speed from -1 to 1. */
  live: Record<string, Record<string, number>>;
  /** Times the board has lost power and started over, and whether it is doing so now. */
  restarts: number; starting: boolean;
  /** What every powered screen shows. */
  screens: Record<string, ScreenView>;
  /** Pins ruined by too much voltage. They stay that way until the next run. */
  dead: string[];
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
/** How often a servo needs its pulse. The library uses 50, and Python code chooses for itself. */
const SERVO_HZ = { min: 40, max: 100 };
/** Rules that stop the simulation. */
const HALTS = new Set(["short-circuit", "knob-short"]);
const upperPin = (name: string) => pinLabel(name).replace(/^p/, "P");
/** Brightness is averaged over this window, like an eye would. */
const WINDOW_US = 10_000;
const TX_BUFFER = 64;
/** How long a restarting board takes to reach setup(). */
const BOOT_US = 1_000_000;
/** The supply has to sag for this many windows in a row before the board gives out. */
const SAG_WINDOWS = 2;
/** From the end of the trigger to the start of the echo, and how long it waits when nothing answers. */
const PING_US = 460, NO_ECHO_US = 38_000;
/** The DHT library gives the same answer again if asked sooner than this. */
const DHT_EVERY_US = 2_000_000;
/** What a Pico's PWM runs at when the code never says, and how long one letter takes to print over USB. */
const PWM_START_HZ = 1907, USB_US = 20;
/** What gpiozero gives a Raspberry Pi's pins. */
const PI_START_HZ = 100;
/** The same for an ESP32. A new PWM pin starts half on, and printing goes at 115200. */
const ESP_START_HZ = 5000, ESP_PRINT_US = 87;
/** The most volts an ESP32 pin can measure at each setting, from ATTN_0DB to ATTN_11DB. The last really reads a little past 3.3. */
const ATTEN_V = [1, 1.34, 2, 3.3];
/** How long gpiozero takes over one MCP3008 reading. */
const MCP_US = 150;
/** An ESP32's PWM clock. The frequency times the number of steps can't pass it. */
const LEDC_CLOCK = 80e6;
/** What touchRead() gives for an empty pin, a pin with a pad, and a pad with a finger on it. */
const TOUCHED = { bare: 78, pad: 62, finger: 12 };
/** A motor gets most of the way to a new speed in this time. */
const MOTOR_LAG_US = 80_000;
/** Enough for every PWM and sensor combination in use at once. */
const MAX_SOLUTIONS = 600;

/** The pins the Stepper library switches, in the order it is given them, for each of its four steps. */
const FULL_STEPS = [[1, 0, 1, 0], [0, 1, 1, 0], [0, 1, 0, 1], [1, 0, 0, 1]], HALF_BRIDGE = [[0, 1], [1, 1], [1, 0], [0, 0]];
/** A coil pattern shorter than this only happens while the code is still switching the other pins. */
const PASSING_US = 100;
/** Coil patterns that go wrong before the student hears about it. */
const COIL_SLIPS = 12;
/** The shortest way from one place on an eight-point circle to another. */
const around = (d: number) => ((((d + 4) % 8) + 8) % 8) - 4;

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
  private vm: Runner | null = null;
  private readonly devices: Devices;
  private bench(): Bench { const sim = this; return {
    parts: () => sim.doc.parts,
    bus: specOf(sim.doc).i2c[0].map(specOf(sim.doc).numberOf) as [number, number], high: specOf(sim.doc).vcc * 0.48, nameOf: (pin) => sim.pinName(pin),
    get board() { return sim.board ?? ""; },
    powered: (id) => sim.powered(id, sim.here()),
    joined: (part, leg, to) => sim.net.netOf(part, leg) === ("pin" in to ? sim.net.netOf(sim.board!, sim.pinName(to.pin)) : sim.net.netOf(part, to.leg)),
    volts: (part, leg, gnd) => { const s = sim.here(); return s.voltage(part, leg) - s.voltage(part, gnd); },
    pinVolts: (pin) => sim.here().voltage(sim.board!, sim.pinName(pin)),
    glow: (id) => sim.leds[lightKey(id, "backlight")]?.brightness ?? 0,
    act: (id) => sim.act[id],
    python: specOf(sim.doc).language === "python", dead: (pin) => sim.dead.has(sim.pinName(pin)),
    wait: (us) => { const vm = sim.vm!; vm.wakeAt = Math.max(vm.wakeAt, vm.time) + us; },
    now: () => sim.clock,
    bits: (pin, make) => {
      const rec = sim.recorder, vm = sim.vm!, name = sim.pinName(pin);
      if (!rec) return;
      sim.mark();
      make(rec, name, Math.max(vm.wakeAt, vm.time));
    },
    output: (pin) => { const name = sim.pinName(pin); if (!sim.undrivable(name)) sim.set(name, { mode: 1, level: 0 }); },
    release: (pin) => sim.set(sim.pinName(pin), { mode: 2, level: 1 }),
    report: (f) => sim.report({ parts: [], wires: [], ...f }),
  }; }
  /** Switches the board on: its code from the first line, with the clock at `at`. */
  private boot: ((at: number) => Runner) | null = null;
  /** When the board last switched on. millis() counts from here. */
  private bootAt = 0;
  private restarts = 0;
  private sagging = false;
  private sagged = 0;
  private state: Record<string, Interaction> = {};
  private stateKey = "";
  private live: Record<string, Record<string, number>> = {};
  /** Things that will happen at an exact time, soonest first. */
  private readonly events: { at: number; run(): void }[] = [];
  private servos: { pin: string | null; us: number; min: number; max: number }[] = [];
  private dhts: { pin: string; type: number; at: number; temp: number; humid: number; asked: Record<"temp" | "humid", number> }[] = [];
  /** For each distance sensor: its trigger's level, since when, and when it will listen again. */
  private readonly pings = new Map<string, { high: boolean; since: number; busy: number }>();
  /** Pins the code wants to hear about, and what each was last. */
  private readonly watches = new Map<string, { level: Level | null; changed(level: 0 | 1): void }>();
  /** A Pico's pins share eight PWM timers, two neighbours to each. */
  private slices: { hz: number; duty: [number, number]; on: Set<number>; set: Set<number> }[] = [];
  /** Pins an ESP32 sketch gave their own PWM. */
  private readonly ledcs = new Map<number, { hz: number; bits: number; duty: number }>();
  /** How far each ESP32 pin can measure, with null for all the others, and the bits in each reading. */
  private readonly atten = new Map<number | null, number>();
  private bits = 12;
  private readonly pirs = new Map<string, { on: number; until: number }>();
  private readonly spin = new Map<string, number>();
  /** For each remote: the button held down now, or -1, whether it is in the middle of a message, and the buttons pressed since that began. */
  private readonly remotes = new Map<string, { key: number; busy: boolean; next: number[] }>();
  /** What the sketch's own receiver heard last, and whether it is listening for more. */
  private ir: { message: NecMessage | null; full: boolean } | null = null;
  private steppers: { pins: string[]; steps: number; us: number; at: number; step: number }[] = [];
  /** For each stepper motor: where its magnet is, in half steps, and where its coils pull it: 0 to 7, or null when they don't pull. */
  private readonly rotors = new Map<string, { at: number; pull: number | null; held: number | null; since: number; wrong: number; late: number }>();
  /** Volts times microseconds across each motor in this window. */
  private drive: Record<string, number> = {};
  /** Virtual microseconds, used when there is no board to keep time. */
  private idleClock = 0;
  private readonly regs: Record<string, { mode: 0 | 1 | 2 | 3; level: 0 | 1; duty?: number; hz?: number }> = {};
  private readonly act: Record<string, Interaction> = {};
  private readonly burned = new Set<string>();
  private readonly dead = new Set<string>();
  private solutions = new Map<string, Solution>();
  private readonly found = new Map<string, Finding>();
  private charge: Record<string, number> = {};
  private chargedAt = 0;
  private windowStart = 0;
  private leds: Record<string, LedState> = {};
  private seed = 1;
  /** Set while someone wants to see the signals. It only watches, so a sketch runs the same with or without it. */
  recorder: Recorder | null = null;
  /** The board's pins that lead somewhere. */
  private wired: string[] = [];
  private unmarked = true;
  private readonly inputs = new WeakMap<Solution, Map<string, Level>>();
  private out = "";
  private readonly rx: number[] = [];
  private byteUs = 0;
  private txEnd = 0;

  constructor(doc: ProjectDoc) {
    this.doc = doc;
    this.net = buildNetlist(doc);
    const board = boardPart(doc);
    this.board = board?.id;
    this.spec = board && specOf(doc);
    this.devices = new Devices(this.bench());
    this.trackCaps();
    this.trackParts();
    this.trackWires();
    if (!this.board) {
      if (!doc.parts.some((p) => findDef(p.type)?.category === "Power")) this.fail(new CodeError("Nothing here has power. Add an Arduino board to run code, or a battery to power a circuit by itself.", 1));
      return;
    }
    try { this.boot = this.load(doc.files[0].content); this.vm = this.boot(0); } catch (e) { this.fail(e); }
  }

  private load(code: string): (at: number) => Runner {
    if (this.spec!.language === "cpp") { const program = compile(code, targetOf(this.spec!.chip)); return (at) => new VM(program, this.hardware(), at); }
    digits.single = this.spec!.chip !== "bcm2711";
    const program = compilePython(code, { exports: (m) => exportsOf(m, this.spec!.chip) });
    return (at) => onBoard(program, this.forPython(), at);
  }
  private get clock() { return this.vm?.time ?? this.idleClock; }
  get timeMs() { return this.clock / 1000; }
  takeSerial() { const s = this.out; this.out = ""; return s; }
  sendSerial(text: string) {
    const bytes = [...new TextEncoder().encode(text)];
    this.rx.push(...bytes);
    if (this.byteUs && bytes.length && this.spec?.serial) this.recorder?.put(this.spec.serial.rx, { t: this.clock, k: "serial", end: this.clock + bytes.length * this.byteUs, bit: this.byteUs / 10, bytes });
  }
  interact(part: string, state: Interaction) { this.settle(); this.act[part] = { ...this.act[part], ...state }; this.solutions.clear(); this.unmarked = true; this.stepS = MIN_STEP_S; this.look();
    if (state.key !== undefined) this.press(part, Number(state.key));
    const eye = state.wave ? this.pirs.get(part) : undefined;
    if (eye && this.clock - eye.on > PIR_WARM_S * 1e6) eye.until = this.clock + PIR_HOLD_S * 1e6;
  }
  updateDoc(doc: ProjectDoc) { this.settle(); this.doc = doc; this.net = buildNetlist(doc); this.trackCaps(); this.solutions.clear(); this.found.clear(); this.trackParts(); this.trackWires(); this.look(); }
  /** Starts keeping the history of every pin. */
  record() { this.recorder ??= new Recorder(); this.unmarked = true; return this.recorder; }
  /** Forgets the history so far. */
  forget() {
    if (!this.recorder) return;
    const was = this.recorder;
    this.recorder = null;
    const now = this.record();
    for (const pin in was.pins) if (was.owns(pin)) now.own(pin, this.clock, restsAt(was.pins[pin].at(-1)!));
  }
  private trackWires() {
    this.unmarked = true;
    if (!this.spec) return;
    const holes = new Set(this.doc.parts.filter((p) => findDef(p.type)?.isBreadboard).map((p) => p.id));
    const busy = new Set(this.net.pins.filter((p) => p.ref.part !== this.board && !holes.has(p.ref.part)).map((p) => p.net));
    for (const w of this.doc.wires) if (w.from.part === this.board && w.to.part === this.board) busy.add(this.net.netOf(this.board, w.from.pin));
    this.wired = this.spec.io.filter((name) => busy.has(this.net.netOf(this.board!, name)));
  }
  /** How the board reads a pin that isn't an output. */
  private levelOf(name: string, s: Solution, v = this.inner(name) ? 0 : s.voltage(this.board!, name)): Level {
    if (this.inner(name)) return this.regs[name]?.level ?? 0;
    const { vcc } = this.spec!;
    return s.isFloating(this.board!, name) ? -1 : v >= 0.6 * vcc ? 1 : v <= 0.3 * vcc ? 0 : 0.5;
  }
  private listening(pins: PinStates) { return [...new Set([...this.wired, ...Object.keys(pins)])].filter((name) => pins[name]?.mode !== "output"); }
  /** Writes down what every pin has done since its last change, if there was one. */
  private mark() {
    const rec = this.recorder, at = this.chargedAt;
    if (!rec || !this.unmarked || !this.board) return;
    this.unmarked = false;
    const pins = this.pins(), movers = Object.keys(pins).filter((n) => pins[n].duty !== undefined);
    for (const name in pins) {
      const p = pins[name];
      if (p.mode === "output") { if (p.duty === undefined) rec.level(name, at, p.level); else rec.pwm(name, at, this.hzOf(name, p), p.duty); }
    }
    // With capacitors, inputs follow a curve. settleTimed() writes those down as it goes.
    if (this.timed) return;
    const still = (up?: string) => { const l = { ...pins }; for (const m of movers) l[m] = { mode: l[m].mode, level: m === up ? 1 : 0 }; return this.solveAt(l); };
    const read = (s: Solution, name: string) => {
      const seen = this.inputs.get(s) ?? this.inputs.set(s, new Map()).get(s)!;
      let v = seen.get(name);
      if (v === undefined) seen.set(name, (v = this.levelOf(name, s)));
      return v;
    };
    const base = still();
    for (const name of this.listening(pins)) {
      const v = read(base, name), by = movers.find((m) => read(still(m), name) !== v);
      if (by === undefined || v === -1) rec.level(name, at, v);
      else rec.pwm(name, at, this.hzOf(by, pins[by]), pins[by].duty!, v === 1);
    }
  }
  /** Keeps the charge of capacitors that are still here. New ones start empty. */
  private trackCaps() { this.caps = Object.fromEntries(this.doc.parts.filter((p) => p.type === "capacitor").map((p) => [p.id, this.caps[p.id] ?? 0])); this.stepS = MIN_STEP_S; }
  /** Gives new moving parts and sensors a starting state, and forgets the ones that are gone. */
  private trackParts() {
    const fresh: Record<string, Interaction> = { servo: { moving: false }, "dc-motor": { emf: 0 }, "hc-sr04": { echo: false, off: true }, pir: { out: false, off: true }, "ir-receiver": { low: false, off: true }, ...(this.spec && this.spec.vcc < 5 && { dht: { high: true }, mcp3008: { high: true } }) };
    this.state = Object.fromEntries(this.doc.parts.filter((p) => fresh[p.type]).map((p) => [p.id, this.state[p.id] ?? fresh[p.type]]));
    this.stateKey = JSON.stringify(this.state);
    for (const id of this.rotors.keys()) if (!this.doc.parts.some((p) => p.id === id)) this.rotors.delete(id);
    for (const m of [this.pings, this.pirs, this.spin, this.remotes]) for (const id of m.keys()) if (!this.state[id]) m.delete(id);
    for (const p of this.doc.parts) {
      if (p.type === "hc-sr04" && !this.pings.has(p.id)) this.pings.set(p.id, { high: false, since: 0, busy: 0 });
      if (p.type === "servo") this.live[p.id] ??= { angle: 90 };
      if (p.type === "stepper" && !this.rotors.has(p.id)) { this.rotors.set(p.id, { at: 0, pull: null, held: null, since: this.clock, wrong: 0, late: 0 }); this.live[p.id] = { angle: 0 }; }
      // Known from the first moment, so a sketch that reads straight away doesn't find a loose wire.
      if (["hc-sr04", "pir", "ir-receiver"].includes(p.type)) this.change(p.id, { off: !this.powered(p.id, this.solveAt(this.pins())) });
    }
  }
  private change(part: string, next: Interaction) {
    const was = this.state[part];
    if (!was || Object.keys(next).every((k) => was[k] === next[k])) return;
    this.settle();
    this.state = { ...this.state, [part]: { ...was, ...next } };
    this.stateKey = JSON.stringify(this.state);
    this.stepS = MIN_STEP_S;
    this.unmarked = true;
    this.look();
  }
  private at(time: number, run: () => void) { let k = this.events.length; while (k && this.events[k - 1].at > time) k--; this.events.splice(k, 0, { at: time, run }); if (this.vm) this.vm.stop = Math.min(this.vm.stop, time); }
  private due() { while (this.events.length && this.events[0].at <= this.clock) this.events.shift()!.run(); }
  /** True when a part has the voltage it needs and shares the board's GND. */
  private powered(part: string, s: Solution): boolean {
    const { plus, minus, min, max } = defOf(this.doc.parts.find((p) => p.id === part)!.type).power!, v = s.voltage(part, plus) - s.voltage(part, minus);
    return v >= min - 0.3 && v <= max && (!this.board || s.island(this.net.netOf(part, minus)).has(this.net.netOf(this.board, "GND1")));
  }

  /** Sends a ping when a distance sensor's trigger drops after at least 10 microseconds. */
  private triggers() {
    if (!this.pings.size) return;
    const s = this.solveAt(this.pins());
    for (const [id, p] of this.pings) {
      const high = s.voltage(id, "TRIG") - s.voltage(id, "GND") > 2.4;
      if (high === p.high) continue;
      const held = this.clock - p.since;
      Object.assign(p, { high, since: this.clock });
      if (high || held < 9.5 || this.clock < p.busy || !this.powered(id, s)) continue;
      const cm = Number(this.act[id]?.cm ?? RANGE.start), start = this.clock + PING_US;
      p.busy = start + (cm > RANGE.max ? NO_ECHO_US : Math.max(RANGE.min, cm) * US_PER_CM);
      this.live[id] = { cm, pinged: this.clock / 1000 };
      this.at(start, () => this.change(id, { echo: true, off: false }));
      this.at(p.busy, () => this.change(id, { echo: false }));
    }
  }
  /** Holds a button of a remote down, or lets go of it with -1. Even a short tap sends one whole message. */
  private press(id: string, key: number) {
    if (!this.state[id]) return;
    const r = this.remotes.get(id) ?? this.remotes.set(id, { key: -1, busy: false, next: [] }).get(id)!;
    r.key = key; this.live[id] = { key };
    if (key < 0) return;
    if (r.busy) r.next.push(key); else this.flash(id, r, key, false);
  }
  private flash(id: string, r: { key: number; busy: boolean; next: number[] }, key: number, again: boolean) {
    r.busy = true;
    const start = this.clock; let at = start, low = true;
    for (const us of necPulses(key, again)) { const now = low; this.at(at, () => this.change(id, { low: now })); at += us; low = !low; }
    this.at(at, () => this.change(id, { low: false }));
    this.at(start + NEC_EVERY_US, () => { if (r.next.length) this.flash(id, r, r.next.shift()!, false); else if (r.key >= 0) this.flash(id, r, r.key, true); else r.busy = false; });
  }
  /** Follows the coils of every stepper motor. They can change many times in one window, so this runs whenever a pin does. */
  private coils() {
    if (!this.rotors.size) return;
    const s = this.solveAt(this.pins());
    for (const [id, r] of this.rotors) {
      const held = this.clock - r.since;
      if (r.pull !== null) { const gap = around(r.pull - r.at), most = (STEPPER_FASTEST * held) / 1e6; if (Math.abs(gap) < 3.999) r.at += Math.abs(gap) <= most ? gap : Math.sign(gap) * most; }
      const amps = [0, 0, 0, 0];
      s.elements.forEach((e, k) => { if (e.part === id && e.el.kind === "R") amps[Number(e.el.a) - 1] = Math.abs(s.amps[k]); });
      // Coils 1 and 3 pull in opposite directions, and so do 2 and 4.
      const on = amps.map((a) => a > COIL_A), x = Number(on[0]) - Number(on[2]), y = Number(on[1]) - Number(on[3]), pull = x || y ? (Math.round((Math.atan2(y, x) * 4) / Math.PI) + 8) % 8 : null;
      if (held > PASSING_US && r.pull !== r.held) {
        const turned = r.pull === null || r.held === null ? 0 : Math.abs(around(r.pull - r.held)), gap = r.pull === null ? 0 : Math.abs(around(r.pull - r.at));
        // Coils that cancel out, or a jump of more than one step, can't pull the magnet along.
        if (turned > 2) r.wrong++; else if (gap > 2.5) r.late++; else if (turned && gap < 0.1) { r.wrong = Math.max(0, r.wrong - 1); r.late = Math.max(0, r.late - 0.5); }
        if (r.pull !== null) r.held = r.pull;
      }
      r.pull = pull; r.since = this.clock;
      this.live[id] = { angle: (r.at * 360) / (STEPS_PER_TURN * 2) };
      if (r.wrong >= COIL_SLIPS) this.report({
        rule: "stepper-order", severity: "warning", parts: [id], wires: [], title: "The stepper motor hums but doesn't turn",
        message: `Its coils switch on in the wrong order, so they pull it back and forth. ${this.python ? "Go through the driver's pins in the order IN1, IN2, IN3, IN4, one after another." : "The Stepper library wants the driver's pins in the order IN1, IN3, IN2, IN4, with the middle two swapped."} If the code is right, check that OUT1 to OUT4 go to blue, pink, yellow and orange.`,
      });
      if (r.late >= COIL_SLIPS) this.tooFast(id);
    }
  }
  private tooFast(id: string) {
    this.report({
        rule: "stepper-fast", severity: "warning", parts: [id], wires: [], title: "The stepper motor can't keep up",
        message: `This motor manages about 15 turns a minute. Asked to go faster, it loses steps or just hums. ${this.python ? "Wait at least 2 thousandths of a second after each full step." : "Use setSpeed(15) or less."}`,
    });
  }
  /** Moves everything mechanical on by one window. */
  private move(span: number) {
    this.coils();
    if (!Object.keys(this.state).length && !this.doc.parts.some((p) => ["l298n", "uln2003"].includes(p.type))) return;
    const pins = this.pins(), s = this.solveAt(pins);
    for (const p of this.doc.parts) switch (p.type) {
      case "servo": {
        const sig = this.net.netOf(p.id, "SIG"), pin = Object.keys(pins).find((n) => pins[n].duty !== undefined && SERVO_HZ.min <= (pins[n].hz ?? 0) && (pins[n].hz ?? 0) <= SERVO_HZ.max && this.net.netOf(this.board!, n) === sig);
        const now = this.live[p.id].angle, us = pin && this.powered(p.id, s) ? (pins[pin].duty! * 1e6) / pins[pin].hz! : null;
        const goal = us === null ? now : Math.min(180, Math.max(0, ((us - SERVO_MIN_US) / (SERVO_MAX_US - SERVO_MIN_US)) * 180)), step = (SERVO_SPEED * span) / 1e6;
        const angle = Math.abs(goal - now) <= step ? goal : now + Math.sign(goal - now) * step;
        this.live[p.id] = { angle };
        this.change(p.id, { moving: Math.abs(goal - angle) > 0.01 });
        break;
      }
      case "dc-motor": {
        const v = (this.drive[p.id] ?? 0) / span, now = this.spin.get(p.id) ?? 0;
        const goal = Math.abs(v) > (now ? MOTOR_DRAG_V : MOTOR_START_V) ? v - Math.sign(v) * MOTOR_DRAG_V : 0;
        let emf = now + (goal - now) * (1 - Math.exp(-span / MOTOR_LAG_US));
        if (Math.abs(goal - emf) < 0.03) emf = goal;
        this.spin.set(p.id, emf);
        const speed = Math.max(-1.5, Math.min(1.5, emf / MOTOR_FULL_V));
        // Drawn at two turns a second at most. Any faster and the eye sees it going backwards.
        this.live[p.id] = { speed, turn: ((this.live[p.id]?.turn ?? 0) + (speed * 720 * span) / 1e6) % 360 };
        // Coarse steps, so that a motor at a steady speed keeps using the same solution.
        if (Math.abs(emf - Number(this.state[p.id].emf)) >= 0.05 || (!emf && this.state[p.id].emf)) this.change(p.id, { emf: Math.round(emf * 20) / 20 });
        break;
      }
      case "l298n": this.live[p.id] = { a: Math.sign(Math.round(s.voltage(p.id, "OUT1") - s.voltage(p.id, "OUT2"))), b: Math.sign(Math.round(s.voltage(p.id, "OUT3") - s.voltage(p.id, "OUT4"))), on: s.voltage(p.id, "12V") - s.voltage(p.id, "GND") > 4 ? 1 : 0 }; break;
      case "ir-receiver": this.change(p.id, { off: !this.powered(p.id, s) }); break;
      case "uln2003": this.live[p.id] = Object.fromEntries([1, 2, 3, 4].map((n) => [n, s.voltage(p.id, "+") - s.voltage(p.id, "-") > 2.5 && s.elements.some((e) => e.part === p.id && e.el.kind === "D" && e.el.a === `OUT${n}`) ? 1 : 0])); break;
      case "hc-sr04": this.change(p.id, { off: !this.powered(p.id, s) }); break;
      case "pir": {
        if (!this.powered(p.id, s)) { this.pirs.delete(p.id); this.live[p.id] = { warm: 0, out: 0 }; this.change(p.id, { off: true, out: false }); break; }
        let eye = this.pirs.get(p.id);
        if (!eye) this.pirs.set(p.id, (eye = { on: this.windowStart, until: 0 }));
        const age = (this.clock - eye.on) / 1e6;
        // Like the real thing, it can go off by itself while it settles.
        const out = age < PIR_WARM_S ? age > 1 && age < 2 : this.clock < eye.until;
        this.live[p.id] = { warm: Math.max(0, PIR_WARM_S - age), out: out ? 1 : 0 };
        this.change(p.id, { off: false, out });
        break;
      }
    }
  }
  /** The board's supply gave out: everything the sketch knew is gone, and it begins again. */
  private restart() {
    this.settle();
    for (const name in this.regs) delete this.regs[name];
    this.toning = null; this.watches.clear(); this.slices = []; this.ledcs.clear(); this.atten.clear(); this.bits = 12; this.servos = []; this.steppers = []; this.ir = null; this.dhts = []; this.rx.length = 0; this.byteUs = 0; this.txEnd = 0; this.sagged = 0;
    this.devices.restart();
    this.bootAt = this.clock + BOOT_US;
    this.vm = this.boot!(this.clock);
    this.vm.wakeAt = this.bootAt;
    this.restarts++;
    this.unmarked = true;
    this.recorder?.restart(this.clock);
    this.stepS = MIN_STEP_S;
  }
  private get timed() { for (const _ in this.caps) return true; return false; }

  advance(ms: number) {
    if (this.halted) return;
    const end = this.clock + ms * 1000;
    while (this.clock < end && !this.halted) {
      const stop = Math.min(end, this.windowStart + WINDOW_US, this.toning?.until ?? Infinity, this.events[0]?.at ?? Infinity);
      try { if (this.vm) this.vm.run(stop); else this.idleClock = Math.max(this.idleClock, stop); } catch (e) { this.fail(e); }
      this.settle();
      this.due();
      if (this.toning && this.clock >= this.toning.until) this.silence();
      if (this.clock >= this.windowStart + WINDOW_US || this.clock >= end || this.halted) this.closeWindow();
    }
  }

  snapshot(): Snapshot {
    return { timeMs: this.timeMs, pins: this.pins(), leds: this.leds, findings: [...this.found.values()], halted: this.halted, sounds: this.halted ? {} : this.sounds, caps: this.caps, state: this.state, live: { ...this.live }, screens: this.devices.views(), dead: [...this.dead], restarts: this.restarts, starting: this.clock < this.bootAt };
  }

  private fail(e: unknown) {
    if (!(e instanceof CodeError)) throw e;
    this.error = { message: e.message, line: e.line };
    this.halted = true;
  }
  private report(f: Finding) { const k = `${f.rule}:${f.parts}:${f.title}`; if (!this.found.has(k)) this.found.set(k, f); }

  private pinState(r: { mode: 0 | 1 | 2 | 3; duty?: number; hz?: number }, level: 0 | 1): PinState {
    return r.mode === 1 ? { mode: "output", level, ...(r.duty !== undefined && { duty: r.duty, ...(r.hz && { hz: r.hz }) }) } : { mode: r.mode === 3 ? "input_pulldown" : r.mode === 2 || (level && this.spec!.chip === "avr") ? "input_pullup" : "input", level: 0 };
  }

  private pins(): PinStates { return Object.fromEntries(Object.entries(this.regs).map(([k, r]) => [k, this.dead.has(k) ? { mode: "input", level: 0 } : this.pinState(r, r.level)])); }
  private solveAt(pins: PinStates): Solution {
    let key = this.stateKey;
    for (const name in pins) key += `${name}${pins[name].mode}${pins[name].level}`;
    let s = this.solutions.get(key);
    if (!s) {
      const act: Record<string, Interaction> = { ...this.act };
      for (const id in this.state) act[id] = { ...act[id], ...this.state[id] };
      for (const [id, a] of Object.entries(burnedAct(this.burned))) act[id] = { ...act[id], ...a };
      s = solveDoc(this.doc, { pins: this.board ? { [this.board]: pins } : {}, act }, this.net);
      if (this.solutions.size > MAX_SOLUTIONS) this.solutions.clear();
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
    this.mark();
    this.chargedAt = this.clock;
    if (this.timed) this.settleTimed(pins, from, this.clock);
    else pwmSlices(pins, (levels, share) => { const s = this.solveAt(levels); this.check(s); this.collect(s, dt * share); });
    this.listen(pins, from, dt);
  }
  /** Safety checks. Capacitors count as settled here: a brief rush of current while one fills isn't a fault. */
  private check(s: Solution) {
    for (const f of inspect(this.doc, s)) { this.report(f); if (HALTS.has(f.rule)) this.halted = true; if (f.rule === "supply-overload") this.sagging = true; }
    let blew = false;
    if (this.spec && this.spec.vcc < 5) for (const { pin, volts } of tooHigh(this.doc, s)) if (!this.dead.has(pin) && !this.halted) {
      this.dead.add(pin); blew = true;
      this.report({ rule: "pin-damaged", severity: "danger", parts: [this.board!], wires: [], title: `${pin} is damaged`, message: `It got ${volts.toFixed(1)} V, and this board's pins only take ${this.spec!.vcc} V. On a real board that pin may never work again, and sometimes the whole chip goes with it. Here it stays dead until you press Run again. Fix the wiring first.`, measured: `${volts.toFixed(1)} V on ${pin}; ${(this.spec!.vcc + 0.5).toFixed(1)} V is the most it can take.` });
    }
    s.elements.forEach((e, k) => {
      if (e.el.kind !== "D" || e.el.silent || e.el.junction || s.amps[k] <= LED_BURN_A || this.halted) return;
      this.burned.add(lightKey(e.part, e.el.name)); blew = true;
    });
    if (blew) { this.solutions.clear(); this.unmarked = true; }
  }
  /** Adds up the charge through every light and buzzer. */
  private collect(s: Solution, us: number) {
    s.elements.forEach((e, k) => {
      // While its driver is off, a motor coasts and nothing pushes it.
      if (e.el.kind === "M" && Math.abs(s.amps[k]) > 1e-4) this.drive[e.part] = (this.drive[e.part] ?? 0) + (s.voltage(e.part, e.el.a) - s.voltage(e.part, e.el.b)) * us;
      if (e.el.kind !== "D") return;
      const key = lightKey(e.part, e.el.name);
      this.charge[key] = (this.charge[key] ?? 0) + Math.max(0, s.amps[k]) * us;
    });
  }
  /** With capacitors, voltages depend on history: follow every PWM edge and take steps small enough to draw the curve. */
  private settleTimed(pins: PinStates, from: number, to: number) {
    const moving = Object.entries(pins).filter(([, p]) => p.duty !== undefined).map(([name, p]) => ({ name, duty: p.duty!, period: 1e6 / this.hzOf(name, p) }));
    const watch = this.recorder && this.board ? this.listening(pins) : [];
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
      const loose = new Set(watch.filter((name) => this.levelOf(name, base) === -1));
      for (let left = (next - t) / 1e6; left > 1e-12;) {
        let h = Math.min(this.stepS, left), s = base.after(h, this.caps), moved = this.furthest(s);
        while (moved > STEP_V && h > MIN_STEP_S) { h = Math.max(MIN_STEP_S, h / 2); s = base.after(h, this.caps); moved = this.furthest(s); }
        for (const id in this.caps) this.caps[id] = s.voltage(id, "P") - s.voltage(id, "N");
        this.collect(s, h * 1e6);
        for (const name of watch) this.recorder!.level(name, next - left * 1e6, loose.has(name) ? -1 : this.levelOf(name, s));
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
        rule: "buzzer-steady", severity: "warning", parts: [p.id], wires: [], title: this.python ? "This buzzer needs PWM, not a steady 1" : "This buzzer needs tone(), not HIGH",
        message: this.python ? "A passive buzzer is a tiny speaker. A steady 1 pushes its disc once and leaves it there, so you hear nothing. Use PWM(Pin(15), freq=440, duty_u16=32768) to make it vibrate and duty_u16(0) to stop. An active buzzer is the kind that beeps from a 1 alone." : "A passive buzzer is a tiny speaker. A steady HIGH pushes its disc once and leaves it there, so you hear nothing. Use tone(pin, 440) to make it vibrate and noTone(pin) to stop. An active buzzer is the kind that beeps from HIGH alone.",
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
      if (el.kind !== "D" || el.junction) continue;
      const key = lightKey(p.id, el.name), burned = this.burned.has(key), current = burned ? 0 : (this.charge[key] ?? 0) / span;
      if (el.silent) { if (current > 0.003) this.sounds[p.id] = ACTIVE_HZ; continue; }
      // The eye responds roughly to the square root of light, so dim LEDs still look lit.
      this.leds[key] = { current, brightness: current < 1e-5 ? 0 : Math.min(1, Math.sqrt(current / 0.015)), burned };
    }
    this.move(span);
    if (!this.halted) this.devices.tick(span);
    if (this.timed) this.look();
    this.charge = {};
    this.cycles = {};
    this.drive = {};
    this.windowStart = this.clock;
    this.sagged = this.sagging && this.clock > this.bootAt ? this.sagged + 1 : 0;
    this.sagging = false;
    if (this.vm && !this.halted && this.sagged >= SAG_WINDOWS) this.restart();
  }

  private silence() { const pin = this.toning?.pin; this.toning = null; if (pin && this.regs[pin]?.hz) this.set(pin, { level: 0 }); }

  private pinName(n: number): string {
    const { io, inner, nameOf } = this.spec!, name = nameOf(n);
    if (io.includes(name) || inner.includes(name)) return name;
    throw new CodeError(noPin(this.spec!, n), 0);
  }
  /** A pin that only reaches something on the board, so the circuit has nothing to say about it. */
  private inner(name: string) { return this.spec!.inner.includes(name); }
  /** True, with a note for the student, when this pin has no digital side. */
  private analogOnly(name: string): boolean {
    if (!this.spec!.analogOnly.includes(name)) return false;
    this.report({
      rule: "analog-only", severity: "warning", parts: [this.board!], wires: [], title: `${name} only works with analogRead()`,
      message: `A6 and A7 on a Nano go straight to the part of the chip that measures voltage, so digitalRead() and digitalWrite() do nothing there. Use D2 to D13, or A0 to A5, for this job.`,
    });
    return true;
  }
  private get esp() { return this.spec?.chip === "esp32"; }
  /** True, with a note for the student, when this pin can't switch anything. */
  private undrivable(name: string): boolean {
    if (!this.spec!.inputOnly?.includes(name)) return this.analogOnly(name);
    this.report({
      rule: "input-only", severity: "warning", parts: [this.board!], wires: [], title: `${name} can only read`,
      message: `GPIO34, 35, 36 and 39 have nothing inside to switch a pin on or off, so your code's request does nothing. Move the wire to another pin, such as GPIO23, and change the number in your code to match.`,
    });
    return true;
  }
  private reg(name: string) { return (this.regs[name] ??= { mode: 0, level: 0 }); }
  private set(name: string, next: { mode?: 0 | 1 | 2 | 3; level?: 0 | 1; duty?: number; hz?: number }) {
    const r = this.reg(name);
    const to = { mode: next.mode ?? r.mode, level: next.level ?? r.level, duty: next.duty, hz: next.hz };
    if (to.mode === r.mode && to.level === r.level && to.duty === r.duty && to.hz === r.hz) return;
    this.settle();
    Object.assign(r, to);
    this.unmarked = true;
    this.stepS = MIN_STEP_S;
    this.triggers();
    this.coils();
    this.look();
  }
  /** Tells the code about pins it asked to watch. */
  private look() {
    if (!this.watches.size) return;
    const s = this.solveAt(this.pins());
    for (const [name, w] of this.watches) {
      if (this.dead.has(name)) continue;
      const now = this.levelOf(name, this.timed ? s.instant(this.caps) : s);
      if (now === -1) { this.reportFloating(name); continue; }
      if (now === 0.5 || now === w.level) continue;
      const first = w.level === null;
      w.level = now;
      if (!first) w.changed(now);
    }
  }
  /** The next moment a pin could change without the sketch doing anything. */
  private nextEdge(t: number): number {
    let next = this.events[0]?.at ?? Infinity;
    const pins = this.pins();
    for (const name in pins) {
      const { duty } = pins[name];
      if (duty === undefined) continue;
      const period = 1e6 / this.hzOf(name, pins[name]), start = Math.floor(t / period) * period;
      for (const edge of [start + duty * period, start + period, start + (1 + duty) * period]) if (edge > t) { next = Math.min(next, edge + 0.01); break; }
    }
    return Math.max(next, t + 0.01);
  }
  /** The circuit at this moment, with or without a sketch running. */
  private here(): Solution { return this.vm ? this.now() : this.solveAt(this.pins()); }
  private now(): Solution {
    this.due();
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
  /** What the code sees. A Pico measures in 4096 steps and stretches them to fill 16 bits. */
  private reading(raw: number, steps: number) { if (this.spec!.reading < steps) return raw; const x = Math.round((raw * 4095) / (steps - 1)); return (x << 4) | (x >> 8); }
  /** analogRead() on an ESP32 sketch that asked for more or fewer bits. */
  private scaled(v: number) { return this.bits === 12 || this.python ? v : this.bits < 12 ? v >> (12 - this.bits) : v << (this.bits - 12); }
  private get python() { return this.spec?.language === "python"; }
  private reportFloating(name: string) {
    const analog = this.spec!.analog.includes(name);
    this.report({
      rule: "floating-input", severity: "warning", parts: [this.board!], wires: [], title: `${analog ? name : pinLabel(name)} is floating`.replace(/^p/, "P"),
      message: `Your code reads this pin while nothing holds it HIGH or LOW, so it picks up electrical noise and returns random values. ${analog ? "Connect it to a sensor or a voltage divider." : this.spec!.chip === "bcm2711" ? `Let the Pi hold it: Button(${this.spec!.numberOf(name)}) does that by itself with the button wired to GND, and in RPi.GPIO it is pull_up_down=GPIO.PUD_UP.` : this.python ? `Use Pin(${this.spec!.numberOf(name)}, Pin.IN, Pin.PULL_UP) and wire the button to GND, or Pin.PULL_DOWN with the button to 3.3V.` : `Use pinMode(${name.slice(1)}, INPUT_PULLUP) and wire the button to GND, or add a 10 kΩ resistor from the pin to GND.`}`,
    });
  }

  private pulse(v: (typeof this.servos)[number], us: number) {
    v.us = Math.min(v.max, Math.max(v.min, us));
    if (v.pin) this.set(v.pin, { mode: 1, level: 1, duty: v.us / 20_000, hz: 50 });
  }
  private dhtTooFast() {
    this.report({
      rule: "dht-fast", severity: "info", parts: [], wires: [], title: "The temperature sensor can't keep up",
      message: `It needs about 2 seconds between readings. Asked sooner, ${this.python ? "it" : "the library"} just repeats its last answer. Put ${this.python ? "time.sleep(2) in the loop" : "delay(2000); in loop()"} so every reading is a new one.`,
    });
  }
  /** One reading, by way of the four bytes a sensor really sends. The wrong type in the code reads them wrongly, as it does in life. */
  private readDht(d: (typeof this.dhts)[number], what: "temp" | "humid"): number {
    if (this.clock - d.at < DHT_EVERY_US) { if (++d.asked[what] === 6) this.dhtTooFast(); return d[what]; }
    Object.assign(d, { at: this.clock, temp: NaN, humid: NaN, asked: { temp: 0, humid: 0 } });
    d.asked[what] = 1;
    const bytes = this.askDht(d.pin, d.type === 11 || d.type === 12 ? "DHT11" : "DHT22", d.type);
    if (!bytes) return NaN;
    if (d.type === 11 || d.type === 12) { d.humid = bytes[0] + (bytes[1] & 15) * 0.1; d.temp = bytes[2] + (bytes[3] & 15) * 0.1; }
    else { d.humid = (bytes[0] * 256 + bytes[1]) * 0.1; d.temp = ((bytes[2] & 127) * 256 + bytes[3]) * 0.1 * (bytes[2] & 128 ? -1 : 1); }
    return d[what];
  }
  /** Asks the sensor on a pin for its four bytes. Null when nothing answers. */
  private askDht(name: string, expected: "DHT11" | "DHT22", type: number | string = expected.slice(3)): number[] | null {
    if (this.undrivable(name)) return null; // the board has to pull the wire LOW to ask
    const s = this.now(), pin = this.net.netOf(this.board!, name), feed = this.spec!.rails.signal === "3V3" ? "3V3" : "5V";
    const part = this.dead.has(name) ? undefined : this.doc.parts.find((p) => p.type === "dht" && this.net.netOf(p.id, "DATA") === pin && this.powered(p.id, s));
    const began = this.vm!.time, line = (v: 0 | 1, at: number) => this.recorder?.put(name, { t: began + at, k: "level", v });
    this.mark();
    // The board asks by holding the wire LOW. A sensor that hears it answers with 40 bits, and a longer HIGH is a 1.
    line(0, 0); line(1, 18_000);
    this.vm!.wakeAt = this.vm!.time + 23_000;
    if (!part) return null;
    const kind = dhtKind(part), { step, ...limits } = DHT_LIMITS[kind], act = this.act[part.id];
    const [temp, humid] = (["temp", "humid"] as const).map((k) => { const [lo, hi] = limits[k]; return Math.round(Math.min(hi, Math.max(lo, Number(act?.[k] ?? CLIMATE[k]))) / step); });
    const bytes = kind === "DHT11" ? [humid, 0, temp, 0] : [humid >> 8, humid & 255, (Math.abs(temp) >> 8) | (temp < 0 ? 128 : 0), Math.abs(temp) & 255];
    let at = 18_040, low = false;
    for (const us of [80, 80, ...[...bytes, bytes.reduce((a, b) => a + b, 0) & 255].flatMap((b) => [7, 6, 5, 4, 3, 2, 1, 0].flatMap((n) => [50, (b >> n) & 1 ? 70 : 26])), 50]) { line(low ? 1 : 0, at); low = !low; at += us; }
    line(1, at);
    if (expected !== kind) this.report({
      rule: "dht-type", severity: "warning", parts: [part.id], wires: [], title: `Your code expects a DHT${type}, but this is a ${kind}`,
      message: `The two send their numbers in different ways, so the readings come out as nonsense. Change DHT${type} to ${kind} in your ${this.python ? "code" : "sketch"}. If your kit has the other one, change the part's type instead. The blue one is a DHT11 and the white one a DHT22.`,
    });
    else if (!s.elements.some((e) => e.part !== this.board && e.part !== part.id && e.el.kind === "R" && !e.el.leak && e.el.ohms < 50_000 && [[e.i, e.j], [e.j, e.i]].some(([a, b]) => a === pin && b === this.net.netOf(part.id, "VCC")))) this.report({
      rule: "dht-pullup", severity: "info", parts: [part.id], wires: [], title: "Tip: give the data wire a pull-up resistor",
      message: `It works here, and often does on a real board with short wires. With longer ones the signal gets weak and readings ${this.python ? "fail" : 'turn into "nan"'}. A 10 kΩ resistor from Data to ${feed} prevents that. Sensors sold on a small board with three pins already have one.`,
    });
    return bytes;
  }

  /** Volts this pin can measure before the reading tops out. */
  private rangeOf(p: number) { return this.esp ? ATTEN_V[this.atten.get(p) ?? this.atten.get(null) ?? (this.python ? 0 : 3)] : this.spec!.vcc; }
  /** The voltage on a pin an ESP32 is measuring, no higher than its range. */
  private measured(p: number, name: string, s: Solution): number {
    const v = s.voltage(this.board!, name), range = this.rangeOf(p);
    if (this.esp && range < this.spec!.vcc && v > range * 1.03) this.report({
      rule: "adc-range", severity: "warning", parts: [this.board!], wires: [], title: `${name} is reading its maximum`,
      message: `This pin has ${v.toFixed(1)} V on it, but it is set to measure only up to about ${range} V, so everything above that gives the same number. ${this.python ? `Widen the range where you create it: ADC(Pin(${p}), atten=ADC.ATTN_11DB).` : "Use analogSetAttenuation(ADC_11db); to widen the range."}`,
    });
    if (this.esp && (p < 32 || p > 39)) this.report({
      rule: "adc-wifi", severity: "info", parts: [this.board!], wires: [], title: `Tip: ${name} can't measure while Wi-Fi is on`,
      message: "It works fine here. If you ever add Wi-Fi to this project, move the wire to GPIO32 to 36 or 39 first. The radio uses the measuring circuit behind all the others.",
    });
    return Math.max(0, Math.min(v, range));
  }
  private readonly espOnly: Esp32 = {
    ledcAttach: (p, hz, bits) => {
      const name = this.pinName(p);
      if (this.undrivable(name)) return false;
      if (bits < 1 || bits > 20 || hz < 1 || hz * 2 ** bits > LEDC_CLOCK) {
        this.report({ rule: "ledc-limit", severity: "warning", parts: [this.board!], wires: [], title: `${name} can't fade with those settings`, message: `The frequency times the number of steps can't go past 80 million, and ${hz} Hz with ${bits} bits does. Nothing was set up, so the pin stays off. ledcAttach(${p}, 5000, 8) is a good start for an LED.` });
        return false;
      }
      this.ledcs.set(p, { hz, bits, duty: 0 }); this.recorder?.free(name); this.set(name, { mode: 1, level: 0 });
      return true;
    },
    ledc: (p, duty) => {
      const c = this.ledcs.get(p);
      if (!c) { this.notAttached(p); return -1; }
      if (duty === undefined) return c.duty;
      const top = 2 ** c.bits - 1, name = this.pinName(p);
      c.duty = Math.min(top + 1, duty);
      this.set(name, duty <= 0 || duty >= top ? { mode: 1, level: duty > 0 ? 1 : 0 } : { mode: 1, level: 1, duty: duty / (top + 1), hz: c.hz });
      return c.duty;
    },
    ledcTone: (p, hz) => {
      const c = this.ledcs.get(p);
      if (!c) { this.notAttached(p); return 0; }
      Object.assign(c, { hz: hz || c.hz, bits: 10 });
      this.espOnly.ledc(p, hz ? 512 : 0);
      return hz;
    },
    ledcDetach: (p) => { if (!this.ledcs.delete(p)) return false; this.set(this.pinName(p), { mode: 0, level: 0 }); return true; },
    touch: (p) => {
      const name = this.pinName(p), { touch } = this.spec!;
      if (!touch!.includes(name)) throw new CodeError(`${name} can't feel a touch. These can: ${touch!.map(this.spec!.numberOf).sort((a, b) => a - b).join(", ")}.`, 0);
      if (this.dead.has(name)) return 0;
      const net = this.net.netOf(this.board!, name), pads = this.doc.parts.filter((x) => x.type === "touch-pad" && this.net.netOf(x.id, "PAD") === net);
      if (!this.now().isFloating(this.board!, name)) {
        this.report({ rule: "touch-loaded", severity: "warning", parts: [this.board!], wires: [], title: `Something else is on ${name}`, message: "A touch pin feels tiny changes on a bare piece of metal. A resistor, an LED or a power wire on the same pin drowns them out, so it always reads near 0. Give the pad a pin of its own." });
        return Math.floor(this.noise() * 2);
      }
      const at = pads.some((x) => this.act[x.id]?.pressed) ? TOUCHED.finger : pads.length ? TOUCHED.pad : TOUCHED.bare;
      return at + Math.floor(this.noise() * 5) - 2;
    },
    millivolts: (p) => {
      const name = this.pinName(p);
      if (!this.spec!.analog.includes(name)) throw new CodeError(`${name} can't measure voltage. Only ${analogRange(this.spec!)} can.`, 0);
      this.reg(name);
      if (this.dead.has(name)) return 0;
      const s = this.now();
      if (s.isFloating(this.board!, name)) { this.reportFloating(name); return Math.round(this.noise() * 1500); }
      return Math.round(this.measured(p, name, s) * 1000);
    },
    resolution: (bits) => { if (bits < 1 || bits > 16) throw new CodeError("analogReadResolution() takes 1 to 16 bits. The usual 12 gives 0 to 4095.", 0); this.bits = bits; },
    attenuate: (p, step) => { if (!(step in ATTEN_V)) throw new CodeError("Use ADC_0db, ADC_2_5db, ADC_6db or ADC_11db here", 0); if (p !== null) this.pinName(p); else this.atten.clear(); this.atten.set(p, step); },
  };
  private notAttached(p: number) {
    this.report({
      rule: "ledc-not-attached", severity: "warning", parts: [this.board!], wires: [], title: `Pin ${p} hasn't been set up for fading`,
      message: `Call ledcAttach(${p}, 5000, 8) in setup() first. ledcWrite() takes the pin number. Older examples give it a channel instead, which no longer works.`,
    });
  }

  /** What Python on this board can reach. */
  private forPython(): BoardHardware {
    const hw = this.hardware(), name = (p: number) => this.pinName(p), lastDht = new Map<number, { at: number; bytes: number[] | null; early: number }>();
    // Only a Pico's pins have to share.
    const own = this.spec!.chip !== "rp2040", slice = (p: number) => (this.slices[own ? p : (p >> 1) & 7] ??= { hz: this.esp ? ESP_START_HZ : own ? PI_START_HZ : PWM_START_HZ, duty: this.esp ? [0.5, 0.5] : [0, 0], on: new Set(), set: new Set() });
    const drive = (p: number) => { const s = slice(p), duty = s.duty[p & 1]; this.recorder?.free(name(p)); this.set(name(p), duty <= 0 || duty >= 1 ? { mode: 1, level: duty >= 1 ? 1 : 0 } : { mode: 1, level: 1, duty, hz: s.hz }); };
    return {
      ...hw, board: this.spec!,
      exists: (p) => [...this.spec!.io, ...this.spec!.inner].includes(this.spec!.nameOf(p)),
      digitalWrite: (p, v) => {
        for (const s of this.slices) if (s?.on.has(p)) return; // PWM holds the pin until deinit()
        const n = name(p), r = this.reg(n);
        if (r.mode !== 1 && !this.inner(n)) this.report({ rule: "not-output", severity: "warning", parts: [this.board!], wires: [], title: `${n} isn't an output`, message: `The code sets ${n} while it is still an input, so nothing happens on the pin. Create it with Pin(${p}, Pin.OUT).` });
        hw.digitalWrite(p, v);
      },
      level: (p) => this.reg(name(p)).level,
      temperature: () => this.reading(Math.round(((0.706 - (CLIMATE.temp + 3 - 27) * 0.001721) / this.spec!.vcc) * 4096), 4096),
      pwm: (p, next) => {
        const s = slice(p), others = [...s.on].filter((o) => o !== p);
        if (next.hz !== undefined) {
          if (others.some((o) => s.set.has(o)) && next.hz !== s.hz) this.report({
            rule: "pwm-shared", severity: "warning", parts: [this.board!], wires: [], title: `${name(p)} and ${name(others[0])} share one PWM timer`,
            message: `Both pins always run at the same frequency, so setting ${next.hz} Hz on ${name(p)} changed ${name(others[0])} too. ${(others[0] & 1) === (p & 1) ? "These two even share their duty." : "Each can still have its own duty."} Move one of the wires two pins along to get a different timer.`,
          });
          s.hz = next.hz; s.set.add(p);
        }
        if (next.duty !== undefined) s.duty[p & 1] = next.duty;
        s.on.add(p);
        for (const o of s.on) drive(o);
        return { hz: s.hz, duty: s.duty[p & 1] };
      },
      pwmOff: (p) => { const s = slice(p); if (s.on.delete(p)) { s.set.delete(p); s.duty[p & 1] = 0; if (own) delete this.slices[p]; this.set(name(p), { mode: 1, level: 0 }); } },
      pulse: (p, level, timeout) => {
        const n = name(p), vm = this.vm!;
        this.reg(n);
        let limit = vm.time + timeout, began: number | null = null;
        vm.waiting = (until) => {
          const s = this.now(), floating = s.isFloating(this.board!, n);
          if (floating) this.reportFloating(n);
          const on = !floating && !this.dead.has(n) && s.voltage(this.board!, n) >= 0.5 * this.spec!.vcc === !!level;
          if (began === null && on) { began = vm.time; limit = vm.time + timeout; }
          else if (began !== null && !on) return Math.max(1, Math.round(vm.time - began));
          if (vm.time >= limit) return began === null ? -2 : -1;
          vm.time = Math.min(until, limit, this.nextEdge(vm.time));
        };
      },
      watch: (p, changed) => { if (changed) { this.watches.set(name(p), { level: null, changed }); this.look(); } else this.watches.delete(name(p)); },
      print: (text) => { this.out += text; const vm = this.vm!; vm.wakeAt = Math.max(vm.wakeAt, vm.time) + text.length * (this.esp ? ESP_PRINT_US : USB_US); },
      typed: () => this.rx,
      dht: (p, kind) => {
        const was = lastDht.get(p);
        if (was?.bytes && this.clock - was.at < DHT_EVERY_US * (kind === "DHT11" ? 0.5 : 1) * 0.98) { if (++was.early === 6) this.dhtTooFast(); this.vm!.wakeAt = this.vm!.time + 23_000; return was.bytes; }
        const bytes = this.askDht(name(p), kind);
        lastDht.set(p, { at: this.clock, bytes, early: bytes ? 0 : was?.early ?? 0 });
        return bytes;
      },
      mcp: (pins, channel) => this.askMcp(pins, channel),
      report: (f) => this.report({ parts: [this.board!], wires: [], ...f }),
    };
  }
  /** One reading from an MCP3008. Like the real one, a chip that can't hear or answer comes out as 0. */
  private askMcp(pins: SpiPins, channel: number): number {
    const vm = this.vm!, s = this.now(), at = (p: number) => this.net.netOf(this.board!, this.pinName(p)), leg = { CLK: pins.clock, DIN: pins.mosi, DOUT: pins.miso, CS: pins.select };
    vm.wakeAt = Math.max(vm.wakeAt, vm.time) + MCP_US;
    const chips = this.doc.parts.filter((p) => p.type === "mcp3008"), chip = chips.find((p) => this.powered(p.id, s) && Object.entries(leg).every(([l, n]) => this.net.netOf(p.id, l) === at(n) && !this.dead.has(this.pinName(n))));
    if (!chip) {
      this.report({ rule: "mcp-silent", severity: "warning", parts: chips.map((p) => p.id), wires: [], title: chips.length ? "The analog chip isn't answering" : "There is no analog chip on the bench", message: `Your code reads an MCP3008, and gets 0 every time because nothing answers. ${chips.length ? `Check VDD on 3.3V and DGND on GND, then the four data wires: CLK to GPIO${pins.clock}, DOUT to GPIO${pins.miso}, DIN to GPIO${pins.mosi} and CS to GPIO${pins.select}.` : "Add an Analog chip (MCP3008) from the parts list."}` });
      return 0;
    }
    const v = (l: string) => s.voltage(chip.id, l) - s.voltage(chip.id, "AGND"), ref = v("VREF"), input = `CH${channel}`;
    if (s.isFloating(chip.id, input)) { this.report({ rule: "floating-input", severity: "warning", parts: [chip.id], wires: [], title: `${input} isn't connected to anything`, message: `Your code reads channel ${channel} of the analog chip, but nothing is wired to ${input}, so the numbers mean nothing. Wire a knob's middle leg there, or change the number in MCP3008(${channel}).` }); return 200 + Math.floor(this.noise() * 400); }
    return ref < 0.25 ? 0 : Math.min(1023, Math.max(0, Math.floor((v(input) / ref) * 1024)));
  }
  private hardware(): Hardware {
    return {
      pinMode: (p, m) => {
        const mode = (m === 1 || m === 2 || m === 3 ? m : 0) as 0 | 1 | 2 | 3;
        const name = this.pinName(p);
        if (mode === 1 && this.undrivable(name)) return;
        this.ledcs.delete(p);
        if (mode > 1 && this.spec!.inputOnly?.includes(name)) this.report({
          rule: "no-pull", severity: "warning", parts: [this.board!], wires: [], title: `${name} has no ${mode === 2 ? "pull-up" : "pull-down"} inside`,
          message: `GPIO34, 35, 36 and 39 ignore ${this.python ? `Pin.PULL_${mode === 2 ? "UP" : "DOWN"}` : `INPUT_PULL${mode === 2 ? "UP" : "DOWN"}`}, so nothing holds the pin steady while a button is open. Add a 10 kΩ resistor from the pin to ${mode === 2 ? "3.3V" : "GND"}, or move the wire to another pin.`,
        });
        this.set(name, { mode, level: mode === 2 ? 1 : mode === 0 || mode === 3 ? 0 : this.reg(name).level });
      },
      digitalWrite: (p, v) => {
        const name = this.pinName(p);
        if (this.undrivable(name)) return;
        if (this.esp && !this.python) {
          if (this.ledcs.has(p)) return; // the pin belongs to ledcAttach() until ledcDetach() or pinMode()
          if (this.reg(name).mode !== 1) this.report({ rule: "not-output", severity: "warning", parts: [this.board!], wires: [], title: `${name} isn't an output yet`, message: `digitalWrite() does nothing until the pin is an output. Add pinMode(${p}, OUTPUT); inside setup().` });
        }
        // Serial keeps its two pins, whatever the sketch writes to them.
        if (!(this.byteUs && Object.values(this.spec!.serial ?? {}).includes(name))) this.recorder?.free(name);
        this.set(name, { level: v ? 1 : 0 });
      },
      analogWrite: (p, v) => {
        const name = this.pinName(p);
        if (this.undrivable(name)) return;
        let pwm = name in this.spec!.pwm;
        if ((name === "D9" || name === "D10") && this.servos.some((x) => x.pin)) {
          pwm = false;
          if (v > 0 && v < 255) this.report({
            rule: "servo-pwm", severity: "warning", parts: [this.board!], wires: [], title: `${upperPin(name)} can't fade while a servo is in use`,
            message: "The Servo library takes over the timer that pins 9 and 10 use for analogWrite(), so they can only be fully on or off. Move this wire to pin 3, 5, 6 or 11. The servo itself can stay where it is.",
          });
        }
        if (v <= 0 || v >= 255 || !pwm) this.set(name, { mode: 1, level: v >= (pwm ? 1 : 128) ? 1 : 0 });
        else this.set(name, { mode: 1, level: 1, duty: v / 255 });
      },
      digitalRead: (p) => {
        const name = this.pinName(p);
        if (this.analogOnly(name)) return 0;
        this.reg(name);
        if (this.dead.has(name)) return 0;
        if (this.inner(name)) return this.reg(name).level;
        const s = this.now(), { vcc } = this.spec!;
        if (s.isFloating(this.board!, name)) { this.reportFloating(name); return this.noise() < 0.5 ? 0 : 1; }
        const v = s.voltage(this.board!, name);
        for (const [id, eye] of this.pirs) if (v > 2 && this.clock - eye.on < PIR_WARM_S * 1e6 && this.net.netOf(id, "OUT") === this.net.netOf(this.board!, name)) this.report({
          rule: "pir-warming", severity: "info", parts: [id], wires: [], title: "The motion sensor is still warming up",
          message: `For its first moments with power it can go off when nothing moved. Here that takes ${PIR_WARM_S} seconds; a real one needs up to a minute. ${this.python ? `Put time.sleep(${PIR_WARM_S}) above your loop so the program waits for it.` : `Add delay(${PIR_WARM_S * 1000}); at the end of setup() so your sketch waits for it.`}`,
        });
        return v >= 0.6 * vcc ? 1 : v <= 0.3 * vcc ? 0 : this.noise() < 0.5 ? 0 : 1;
      },
      analogRead: (p) => {
        const name = this.pinName(this.spec!.chip === "avr" && p < this.spec!.io.length - 14 ? p + 14 : p);
        if (!this.spec!.analog.includes(name)) throw new CodeError(`analogRead() only works on ${analogRange(this.spec!)}, not pin ${p}`, 0);
        this.reg(name);
        if (this.dead.has(name)) return 0;
        const s = this.now();
        if (s.isFloating(this.board!, name)) { this.reportFloating(name); const x = 200 + Math.floor(this.noise() * 400); return this.esp ? this.scaled(this.reading(x * 4, 4096)) : this.reading(x, 1024); }
        const steps = this.spec!.reading > 1023 ? 4096 : 1024;
        return this.scaled(this.reading(Math.min(steps - 1, Math.max(0, Math.floor((this.measured(p, name, s) / this.rangeOf(p)) * steps))), steps));
      },
      tone: (p, hz, ms) => {
        const name = this.pinName(p);
        if (this.undrivable(name)) return;
        // There is one timer for this, so a second pin has to wait for noTone() on the first.
        if (this.toning && this.regs[this.toning.pin]?.hz && this.toning.pin !== name) return;
        if (hz < 31) throw new CodeError("tone() can't play notes below 31 Hz. Use noTone() to stop the sound.", 0);
        this.set(name, { mode: 1, level: 1, duty: 0.5, hz });
        this.toning = { pin: name, until: ms ? this.clock + ms * 1000 : Infinity };
        this.vm!.stop = Math.min(this.vm!.stop, this.toning.until);
      },
      noTone: (p) => { if (this.toning?.pin === this.pinName(p)) this.silence(); },
      serialBegin: (baud) => { if (baud < 300) throw new CodeError("Use a standard speed such as Serial.begin(9600)", 0); this.byteUs = 10e6 / baud; this.mark(); for (const pin of Object.values(this.spec!.serial ?? {})) this.recorder?.own(pin, this.clock, 1); },
      serialWrite: (text) => {
        if (!this.byteUs) {
          this.report({
            rule: "serial-not-started", severity: "warning", parts: [this.board!], wires: [], title: "Serial was never started",
            message: "The sketch prints text but never calls Serial.begin(9600), so nothing is sent. Add it inside setup().",
          });
          return;
        }
        const t = this.vm!.time, bytes = [...new TextEncoder().encode(text)], start = Math.max(this.txEnd, t);
        this.txEnd = start + bytes.length * this.byteUs;
        if (bytes.length && this.spec!.serial) this.recorder?.put(this.spec!.serial.tx, { t: start, k: "serial", end: this.txEnd, bit: this.byteUs / 10, bytes });
        if (this.txEnd - t > TX_BUFFER * this.byteUs) this.vm!.wakeAt = this.txEnd - TX_BUFFER * this.byteUs;
        this.out += text;
      },
      serialAvailable: () => this.rx.length,
      serialRead: () => this.rx.shift() ?? -1,
      random: () => this.noise(),
      seed: (n) => { this.seed = n | 0; },
      pulseIn: (p, level, timeout) => {
        const name = this.pinName(p), vm = this.vm!;
        if (this.analogOnly(name)) return;
        this.reg(name);
        const giveUp = vm.time + timeout;
        let phase: "clear" | "wait" | "time" = "clear", began = 0;
        vm.waiting = (until) => {
          const s = this.now(), floating = s.isFloating(this.board!, name);
          if (floating) this.reportFloating(name);
          const on = !floating && s.voltage(this.board!, name) >= 0.5 * this.spec!.vcc === !!level;
          if (phase === "clear" && !on) phase = "wait";
          else if (phase === "wait" && on) { phase = "time"; began = vm.time; }
          else if (phase === "time" && !on) return Math.max(1, Math.round(vm.time - began));
          if (vm.time >= giveUp) return 0;
          vm.time = Math.min(until, giveUp, this.nextEdge(vm.time));
        };
      },
      servoNew: () => this.servos.push({ pin: null, us: 1500, min: SERVO_MIN_US, max: SERVO_MAX_US }) - 1,
      servoAttach: (id, p, min, max) => {
        const name = this.pinName(p), v = this.servos[id];
        if (this.undrivable(name)) return 0;
        if (v.pin && v.pin !== name) this.set(v.pin, { level: 0 });
        Object.assign(v, { pin: name, min, max });
        this.pulse(v, v.us);
        return 1;
      },
      // Like the library: small numbers are degrees, large ones are microseconds.
      servoWrite: (id, value) => { const v = this.servos[id]; this.pulse(v, value < SERVO_MIN_US ? v.min + (Math.min(180, Math.max(0, value)) / 180) * (v.max - v.min) : value); },
      servoPulse: (id, us) => this.pulse(this.servos[id], us),
      servoRead: (id) => { const v = this.servos[id]; return Math.round(((v.us - v.min) / (v.max - v.min)) * 180); },
      servoAttached: (id) => (this.servos[id].pin ? 1 : 0),
      servoDetach: (id) => { const v = this.servos[id]; if (v.pin) this.set(v.pin, { level: 0 }); v.pin = null; },
      dhtNew: (p, type) => this.dhts.push({ pin: this.pinName(p), type, at: -Infinity, temp: NaN, humid: NaN, asked: { temp: 0, humid: 0 } }) - 1,
      dhtBegin: (id) => { if (!this.undrivable(this.dhts[id].pin)) this.set(this.dhts[id].pin, { mode: 2, level: 1 }); },
      dhtRead: (id, what) => this.readDht(this.dhts[id], what),
      devices: this.devices, esp32: this.espOnly,
      now: () => this.vm!.time - this.bootAt,
      irBegin: (p) => {
        const name = this.pinName(p), reader = new NecReader(), ir: { message: NecMessage | null; full: boolean } = { message: null, full: false };
        this.ir = ir;
        if (this.reg(name).mode === 1) this.set(name, { mode: 0, level: 0 });
        this.watches.set(name, { level: null, changed: (level) => { const m = reader.edge(level, this.clock); if (m && !ir.full && this.ir === ir) { ir.message = m; ir.full = true; } } });
        this.look();
      },
      irDecode: () => !!this.ir?.full, irResume: () => { if (this.ir) this.ir.full = false; }, irData: () => this.ir?.message ?? null,
      stepperNew: (steps, pins) => {
        const names = pins.map((p) => this.pinName(p));
        for (const name of names) if (!this.undrivable(name)) this.set(name, { mode: 1, level: 0 });
        return this.steppers.push({ pins: names, steps: Math.abs(steps) || 1, us: 0, at: -Infinity, step: 0 }) - 1;
      },
      stepperSpeed: (id, rpm) => { const m = this.steppers[id]; if (rpm <= 0) throw new CodeError("setSpeed() needs a number above 0. To turn the other way, use a minus sign in step().", 0); m.us = Math.floor(60e6 / m.steps / rpm); },
      stepperStep: (id, count) => {
        const m = this.steppers[id], vm = this.vm!, way = Math.sign(count), rows = m.pins.length === 4 ? FULL_STEPS : HALF_BRIDGE; let left = Math.abs(count);
        // Without setSpeed() the real library doesn't wait at all.
        const every = Math.max(m.us, 40);
        if (every <= PASSING_US) for (const p of this.rotors.keys()) this.tooFast(p);
        const next = () => { m.step += way; m.at = this.clock; left--; const row = rows[((m.step % 4) + 4) % 4]; m.pins.forEach((name, i) => this.set(name, { level: row[i] as 0 | 1 })); if (left > 0) this.at(m.at + every, next); };
        if (!left) return;
        this.at(Math.max(vm.time, m.at + every), next);
        vm.waiting = (until) => { this.due(); if (!left) return 0; vm.time = Math.min(until, this.events[0]?.at ?? until); };
      },
      sleep: (us) => { this.vm!.wakeAt = this.vm!.time + us; },
    };
  }
}
