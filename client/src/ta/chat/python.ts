import type { Lamp, Rig, ScreenRig } from "../../circuit/hardware";
import { DIGITS } from "../../parts/lights";
import { SERVO_MAX_US, SERVO_MIN_US } from "../../parts/motors";
import { PIR_WARM_S } from "../../parts/sensors";
import { COPIED } from "../../runtime/python/modules";
import { DIAL_EVENTS, lampsOf, runsOnce, type Action, type Job, type Plan, type Show, type Task } from "./plan";
import { extraPython } from "./extras";
import { layout } from "./layout";
import { roughly } from "./gadgets";
import { BETWEEN, goesUp, TOUCH_LIMIT, TOUCH_TIP } from "./motion";
import { DRY_WET } from "./screens";
import { andList, pinText, VIA_NPN, type Sketch } from "./write";

const FULL = 65535, STEP = 1285, BEEP_MS = 150, NOTE = 880;
export const sec = (ms: number) => String(+(ms / 1000).toFixed(4));
export const wait = (ms: number) => `time.sleep(${sec(ms)})`;
export const text = (t: string) => JSON.stringify(t);
const pad = (l: string[]) => l.map((x) => (x ? `    ${x}` : x)), hex = (n: number) => `0x${n.toString(16)}`;
export const block = (head: string, body: string[]) => [`${head}:`, ...pad(body.length ? body : ["pass"])];

/** Collects the pieces of one program and puts them in the order a beginner would write them. */
export class Program {
  readonly explain: string[] = [];
  private readonly machine = new Set<string>(["Pin"]);
  protected readonly plain = new Set<string>();
  protected readonly from: string[] = [];
  readonly top: string[] = []; readonly begin: string[] = []; readonly loop: string[] = [];
  protected readonly helpers = new Map<string, string[]>();
  private readonly names = new Map<string, string>();
  readonly esp: boolean;
  constructor(readonly rig: Rig) { this.esp = rig.board.chip === "esp32"; }
  pin(n: number) { return pinText(n, this.rig.board); }
  use(...names: string[]) { for (const n of names) this.machine.add(n); }
  import(m: string) { this.plain.add(m); }
  library(module: string, name: string) { this.from.push(`from ${module} import ${name}`); this.copied(module); }
  private copied(module: string) { if (COPIED[module]) this.explain.push(`${module} isn't built into ${this.rig.board.chip === "esp32" ? "an" : "a"} ${this.rig.board.short}. It works here straight away, but on a real one you first save ${COPIED[module]} onto the board.`); }
  tell(...t: string[]) { for (const x of t) if (!this.explain.includes(x)) this.explain.push(x); }
  helper(name: string, lines: string[]) { this.helpers.set(name, lines); }
  name(id: string, base: string) { let n = base; for (let i = 2; [...this.names.values()].includes(n); i++) n = `${base}_${i}`; this.names.set(id, n); return n; }
  of(id: string) { return this.names.get(id)!; }
  /** Milliseconds since the program began. */
  clock() {
    if (!this.top.includes("start = time.ticks_ms()")) { this.top.push("start = time.ticks_ms()"); this.helper("clock", ["# Milliseconds since the program began.", ...block("def clock()", ["return time.ticks_diff(time.ticks_ms(), start)"])]); }
  }
  /** Defines fade_level(ms), which gives a brightness. */
  fadeLevel() { this.helper("fade_level", ["# Climbs from 0 to 65535 in ms milliseconds, then back down.", ...block("def fade_level(ms)", ["t = clock() % (2 * ms)", "if t > ms:", "    t = 2 * ms - t", `return t * ${FULL} // ms`])]); }
  /** Runs these lines in the loop, once every so often. */
  every(last: string, ms: number, lines: string[]) { this.top.push(`${last} = time.ticks_ms()`); this.loop.push(...block(`if time.ticks_diff(time.ticks_ms(), ${last}) >= ${ms}`, [`${last} = time.ticks_add(${last}, ${ms})`, ...lines])); }
  /** Whether the whole job could be written without a loop of its own. Only some libraries can. */
  simple(_list: Task[], _down: Map<string, string>): boolean { return false; }
  // ---- LEDs ----
  private readonly fading = new Set<string>();
  lamps(ids: string[], fading: string[] = []) {
    for (const id of new Set(ids)) {
      const l = this.lamp(id), n = this.name(id, `${l.color}_led`), slow = fading.includes(id);
      if (slow) { this.fading.add(id); this.use("PWM"); }
      this.top.push(slow ? `${n} = PWM(Pin(${l.pin}), freq=1000${l.on ? "" : `, duty_u16=${FULL}`})` : `${n} = Pin(${l.pin}, Pin.OUT${l.on ? "" : ", value=1"})${l.on ? "" : "  # HIGH keeps it dark"}`);
    }
    if (ids.length) this.tell(`The lines at the top give each pin a name. ${this.of(ids[0])} is ${this.pin(this.lamp(ids[0]).pin)}, and the number in the brackets is the one after ${this.esp ? "GPIO" : "GP"}.`);
    const flipped = ids.filter((id) => !this.lamp(id).on);
    if (flipped.length) this.tell(`${andList(flipped.map((id) => this.of(id)))} is wired from the + side, so a LOW pin lights it and a HIGH pin turns it off.`);
  }
  lamp(id: string): Lamp { return this.rig.lamps.find((l) => l.id === id)!; }
  set(id: string, on: boolean) { const high = on === !!this.lamp(id).on; return this.fading.has(id) ? `${this.of(id)}.duty_u16(${high ? FULL : 0})` : `${this.of(id)}.${high ? "on" : "off"}()`; }
  setIf(id: string, cond: string) { const { on } = this.lamp(id); return this.fading.has(id) ? `${this.of(id)}.duty_u16(${on ? `${FULL} if ${cond} else 0` : `0 if ${cond} else ${FULL}`})` : `${this.of(id)}.value(${on ? cond : / (?:and|<|<=|>=) /.test(cond) ? `not (${cond})` : `not ${cond}`})`; }
  level(id: string, v: string) { return `${this.of(id)}.duty_u16(${this.lamp(id).on ? v : `${FULL} - ${v}`})`; }
  // ---- inputs ----
  hold(id: string, name = "button"): string {
    const b = [...this.rig.buttons, ...this.rig.switches].find((x) => x.id === id)!, up = b.mode === "input_pullup", n = this.name(id, name);
    this.top.push(`${n} = Pin(${b.pin}, Pin.IN${up ? ", Pin.PULL_UP" : ""})${up ? `  # reads ${b.pressed ? 0 : 1} until ${name === "switch" ? "it's slid over" : "pressed"}` : ""}`);
    this.tell(`${b.pressed} means the ${name === "switch" ? "switch is slid to the right" : "button is pressed"}${up ? `, because PULL_UP holds the pin at 1 until the ${name} joins it to GND` : ""}.`);
    return `${n}.value() == ${b.pressed}`;
  }
  dial(id: string) {
    const d = this.rig.dials.find((x) => x.id === id)!, n = this.name(id, d.kind === "knob" ? "knob" : "sensor");
    this.use("ADC"); this.top.push(`${n} = ADC(Pin(${d.pin})${this.esp ? ", atten=ADC.ATTN_11DB" : ""})`); this.tell(`${n}.read_u16() measures the voltage on ${this.pin(d.pin)} as a number from 0 (0 V) to 65535 (3.3 V).`, ...(this.esp ? ["Without ATTN_11DB, an ESP32 can only measure up to about 1 V."] : []), ...roughly(this.rig.board));
    return { ...d, read: `${n}.read_u16()` };
  }
  buzzer(id: string): { on: string; off: string } {
    const b = this.rig.buzzers.find((x) => x.id === id)!;
    if (b.active) { this.top.push(`buzzer = Pin(${b.pin}, Pin.OUT${b.on ? "" : ", value=1"})`); this.tell("Your buzzer is the active kind, so it makes its own note whenever its pin gives it power."); return { on: `buzzer.${b.on ? "on" : "off"}()`, off: `buzzer.${b.on ? "off" : "on"}()` }; }
    this.use("PWM"); this.top.push(`buzzer = PWM(Pin(${b.pin}), freq=${NOTE}, duty_u16=0)`); this.tell(`Your buzzer is the passive kind. The pin switches ${NOTE} times a second, and you hear that as a note. A duty of 32768 is half on and half off, and 0 is silence.`);
    return { on: "buzzer.duty_u16(32768)", off: "buzzer.duty_u16(0)" };
  }
  sonar(id: string) {
    const x = this.rig.sonars.find((y) => y.id === id)!; this.use("time_pulse_us");
    this.top.push(`trig = Pin(${x.trig}, Pin.OUT)`, `echo = Pin(${x.echo}, Pin.IN)`);
    this.helper("read_distance", ["# Sends a ping and turns the echo's time into centimetres.", ...block("def read_distance()", ["trig.off()", "time.sleep_us(2)", "trig.on()", "time.sleep_us(10)", "trig.off()", "us = time_pulse_us(echo, 1, 30000)  # gives up after 30 ms", "if us < 0:", "    return 400  # nothing in range", "return us // 58"])]);
    this.tell("read_distance() sends a ping and times the echo. Sound takes about 58 microseconds to travel 1 cm and back.");
  }
  pad(id: string, limit: boolean) { this.use("TouchPad"); this.top.push(`pad = TouchPad(Pin(${this.rig.pads.find((x) => x.id === id)!.pin}))`, ...(limit ? [`LIMIT = ${TOUCH_LIMIT.python}  # a touch reads lower than this`] : [])); this.tell(TOUCH_TIP("pad.read()", limit)); return "pad.read()"; }
  climate(id: string) { const x = this.rig.climates.find((y) => y.id === id)!; this.import("dht"); this.top.push(`sensor = dht.${x.kind}(Pin(${x.pin}))`); this.tell("The sensor needs 2 seconds between readings. When it doesn't answer, measure() stops with an OSError, and the except part deals with that."); }
  i2c() { if (this.machine.has("I2C")) return; const { board, bus } = this.rig, [sda, scl] = bus.map(board.numberOf); this.use("I2C"); this.top.push(`i2c = I2C(${this.esp ? 0 : (sda >> 1) & 1}, sda=Pin(${sda}), scl=Pin(${scl}))`); if (this.esp) this.tell("The ESP32 has two I2C blocks, 0 and 1. Either one works with almost any two pins, as long as the code names the ones you wired."); else this.tell(`The Pico has two I2C blocks, 0 and 1. GP${sda} and GP${scl} belong to block ${(sda >> 1) & 1}.`); }
  tilt(id: string) { const { address } = this.rig.tilts.find((t) => t.id === id)!; this.i2c(); this.library("imu", "MPU6050"); this.top.push(`tilt = MPU6050(i2c${address === 0x68 ? "" : ", 1"})${address === 0x68 ? "" : "  # 1 picks address 0x69"}`); this.tell("The sensor feels gravity, in g. Flat, all of it is on z. As it tilts, some of that moves to x or y."); }
  /** Reads the tilt in degrees. */
  angles() { this.import("math"); return ["a = tilt.accel", "right = math.degrees(math.atan2(a.x, a.z))", "back = math.degrees(math.atan2(a.y, a.z))"]; }
  screen(x: ScreenRig) {
    if (x.kind === "oled") { this.i2c(); this.library("ssd1306", "SSD1306_I2C"); this.top.push(`oled = SSD1306_I2C(128, 64, i2c, addr=${hex(x.address!)})`); this.tell("Drawing happens in the board's memory. oled.show() sends the finished picture to the screen. Each letter is 8 dots wide, and positions count from the top left."); return; }
    if (x.kind === "lcd-i2c") { this.i2c(); this.library("pico_i2c_lcd", "I2cLcd"); this.top.push(`lcd = I2cLcd(i2c, ${hex(x.address!)}, 2, 16)  # address, rows, columns`); }
    else {
      const p = x.pins!, [rs, e, ...d] = p.length === 7 ? [p[0], p[2], ...p.slice(3)] : p;
      this.library("gpio_lcd", "GpioLcd"); if (p.length === 7) this.top.push(`rw = Pin(${p[1]}, Pin.OUT, value=0)  # 0 means write`);
      this.top.push(`lcd = GpioLcd(rs_pin=Pin(${rs}), enable_pin=Pin(${e}),`, `              ${d.map((n, i) => `d${i + 4}_pin=Pin(${n})`).join(", ")})`);
    }
    this.tell("move_to() takes the column first, then the row, both counted from 0.");
  }
  sketch(): Sketch {
    const body = [...this.top, ...this.begin, ...this.loop, ...[...this.helpers.values()].flat()].join("\n");
    if (/\btime\./.test(body)) this.import("time");
    const parts = [...this.machine].filter((n) => new RegExp(`\\b${n}\\b`).test(body)).sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
    const end = this.loop.length ? ["", ...block("while True", this.loop)] : ["", `# The program ends here${parts.length ? ", and the pins stay the way they are" : ""}.`];
    return { explain: this.explain, code: ["# Written by the Lab TA.", ...(parts.length ? [`from machine import ${parts.join(", ")}`] : []), ...[...this.plain].sort().map((m) => `import ${m}`), ...this.from, ...(this.top.length ? ["", ...this.top] : []), ...[...this.helpers.values()].flatMap((h) => ["", ...h]), ...(this.begin.length ? ["", ...this.begin] : []), ...end, ""].join("\n") };
  }
}

/** Writes the plan in MicroPython. */
export function writePython(plan: Plan, rig: Rig): Sketch {
  const p = new Program(rig);
  if (plan.gadget) job(plan.gadget, p); else tasks(plan.tasks, p);
  return p.sketch();
}

// ---- LEDs, buttons and printing ----

export function tasks(list: Task[], p: Program) {
  const acts = list.flatMap((t) => [t.act, ...(t.otherwise ? [t.otherwise] : [])]);
  p.lamps(acts.flatMap(lampsOf), acts.flatMap((a) => (a.do === "fade" ? a.lamps : [])));
  const buttons = [...new Set(list.flatMap((t) => [t.button, t.act.do === "report" ? t.act.button : undefined]).filter((b) => b !== undefined))], down = new Map(buttons.map((b) => [b, p.hold(b)]));
  if (acts.some((a) => a.do === "print" || a.do === "report")) p.tell("print() sends text to the Serial monitor. In Thonny it shows up in the Shell.");
  const blinks = (a: Extract<Action, { do: "blink" }>): string[] => {
    const once = [...a.lamps.map((id) => p.set(id, true)), wait(a.on), ...a.lamps.map((id) => p.set(id, false)), wait(a.off)];
    if (a.times && a.times > 1) p.tell(`The for line repeats the lines indented under it ${a.times} times.`);
    return [...(a.times && a.times > 1 ? block(`for i in range(${a.times})`, once) : once), ...(a.rest ? [wait(a.rest)] : [])];
  };
  if (p.simple(list, down)) return;
  const [only] = list;
  if (list.length === 1 && only.when === "always" && only.act.do !== "report") {
    const a = only.act;
    switch (a.do) {
      case "on": case "off": p.begin.push(...a.lamps.map((id) => p.set(id, a.do === "on"))); p.tell("There is no loop, because the pins stay how the program leaves them."); return;
      case "print": if (a.every) { p.loop.push(`print(${text(a.text)})`, wait(a.every)); p.tell("while True repeats the indented lines forever: print the text, then wait."); } else p.begin.push(`print(${text(a.text)})`); return;
      case "blink":
        if (runsOnce(a)) { p.begin.push(...blinks(a)); p.tell("There is no while True, so it happens once and stops."); }
        else { p.loop.push(...blinks(a)); p.tell("while True repeats the indented lines forever: LED on, wait, LED off, wait. time.sleep() counts in seconds."); }
        return;
      case "fade": {
        const pause = Math.max(1, Math.round(a.ms / 52)), body = [...a.lamps.map((id) => p.level(id, "level")), wait(pause)];
        p.loop.push(...block(`for level in range(0, ${FULL + 1}, ${STEP})`, body), ...block(`for level in range(${FULL}, -1, -${STEP})`, body)); p.tell("duty_u16() sets the brightness from 0 (dark) to 65535 (full). The first loop counts up and the second counts back down."); return;
      }
      case "chase": {
        const all = lampsOf(a);
        a.steps.forEach((s, i) => p.loop.push(...(i ? [""] : []), ...all.filter((id) => !s.lamps.includes(id)).map((id) => p.set(id, false)), ...s.lamps.map((id) => p.set(id, true)), wait(s.ms)));
        if (a.rest) p.loop.push("", ...all.map((id) => p.set(id, false)), wait(a.rest));
        p.tell("Each block turns one light on and the others off, then waits. After the last block it starts over."); return;
      }
    }
  }
  if (list.length === 1 && only.when === "hold" && runsOnce(only.act)) { p.loop.push(...block(`if ${down.get(only.button!)}`, blinks(only.act as Extract<Action, { do: "blink" }>)), wait(10)); p.tell("Each press runs the blinks once."); return; }

  // Several things at once share the clock instead of sleeping.
  const act = (a: Action, i: number): string[] => {
    if (!["print", "report", "on", "off"].includes(a.do)) { p.clock(); p.tell("clock() is a stopwatch. Checking it instead of sleeping lets everything keep running at once."); }
    switch (a.do) {
      case "on": case "off": return a.lamps.map((id) => p.set(id, a.do === "on"));
      case "blink": {
        const burst = (a.on + a.off) * (a.times ?? 1);
        p.helper("blink_on", ["# True during the \"on\" part of each blink.", ...block("def blink_on(on_ms, off_ms)", ["return clock() % (on_ms + off_ms) < on_ms"])]);
        if (a.times && a.rest) { p.helper("burst_on", ["# Blinks for burst_ms, then stays dark for rest_ms.", ...block("def burst_on(on_ms, off_ms, burst_ms, rest_ms)", ["t = clock() % (burst_ms + rest_ms)", "return t < burst_ms and t % (on_ms + off_ms) < on_ms"])]); return a.lamps.map((id) => p.setIf(id, `burst_on(${a.on}, ${a.off}, ${burst}, ${a.rest})`)); }
        return a.lamps.map((id) => p.setIf(id, a.times ? `clock() < ${burst} and blink_on(${a.on}, ${a.off})` : `blink_on(${a.on}, ${a.off})`));
      }
      case "fade": p.fadeLevel(); return a.lamps.map((id) => p.level(id, `fade_level(${a.ms})`));
      case "chase": {
        const t = `t${i || ""}`, total = a.steps.reduce((n, s) => n + s.ms, a.rest ?? 0); let from = 0;
        return [`${t} = clock() % ${total}`, ...a.steps.flatMap((s) => { const lo = from, hi = (from += s.ms); return s.lamps.map((id) => p.setIf(id, lo ? (hi === total ? `${t} >= ${lo}` : `${lo} <= ${t} < ${hi}`) : `${t} < ${hi}`)); })];
      }
      case "print": case "report": return [];
    }
  };
  const vars = new Map(buttons.map((b, i) => [b, i ? `pressed_${i + 1}` : "pressed"])), edge = new Set(list.flatMap((t) => (t.act.do === "report" ? [t.act.button] : t.when === "toggle" || (t.when === "hold" && t.act.do === "print") ? [t.button!] : [])));
  for (const b of buttons) { p.loop.push(`${vars.get(b)} = ${down.get(b)}`); if (edge.has(b)) p.top.push(`was_${vars.get(b)} = False`); }
  list.forEach((t, i) => {
    const v = t.button && vars.get(t.button), a = t.act, fresh = `${v} and not was_${v}`;
    if (a.do === "report") {
      const w = vars.get(a.button)!; p.loop.push(...block(`if ${w} and not was_${w}`, [`print("pressed")`]), ...block(`if was_${w} and not ${w}`, [`print("released")`]));
      p.tell("Comparing the button with how it was last time finds the moment it changes, so each press prints one line.");
    } else if (a.do === "print") {
      const line = `print(${text(a.text)})`;
      if (t.when !== "always") { p.loop.push(...block(`if ${fresh}`, [line])); p.tell("Checking that the button wasn't pressed last time makes it print once per press, not over and over."); }
      else if (a.every) { const last = `last_print${i ? `_${i}` : ""}`; p.begin.push(line); p.every(last, a.every, [line]); }
      else p.begin.push(line);
    } else if (t.when === "always") p.loop.push(...act(a, i));
    else {
      const mine = lampsOf(a), theirs = lampsOf(t.otherwise), dark = (ids: string[], keep: string[]) => ids.filter((id) => !keep.includes(id)).map((id) => p.set(id, false));
      let cond = v!;
      if (t.when === "toggle") { cond = `running${i ? `_${i}` : ""}`; p.top.push(`${cond} = False`); p.loop.push(...block(`if ${fresh}`, [`${cond} = not ${cond}  # each press flips it`])); p.tell(`${cond} remembers whether it's switched on. Each new press flips it.`); }
      else p.tell("The if part runs while you hold the button, and the else part runs when you don't.");
      p.loop.push(...block(`if ${cond}`, [...act(a, i), ...dark(theirs, mine)]), ...block("else", [...(t.otherwise ? act(t.otherwise, i + 20) : []), ...dark(mine, theirs)]));
    }
  });
  for (const b of edge) p.loop.push(`was_${vars.get(b)} = ${vars.get(b)}`);
  p.loop.push(`${wait(10)}  # 100 checks a second is plenty${buttons.length ? ", and it hides button bounce" : ""}`);
}

// ---- one job for one part ----

function job(g: Job, p: Program) {
  const { rig } = p, either = (cond: string, yes: string[], no: string[]) => p.loop.push(...block(`if ${cond}`, yes), ...block("else", no));
  const lit = (ids: string[], on: boolean) => ids.map((id) => p.set(id, on));
  switch (g.do) {
    case "dim": {
      const d = p.dial(g.dial); p.lamps(g.lamps, g.lamps);
      p.loop.push(`level = ${d.rising ? d.read : `${FULL} - ${d.read}`}`, ...g.lamps.map((id) => p.level(id, "level")), wait(10)); p.tell("duty_u16() sets the brightness from 0 (dark) to 65535 (full). That is the same range the reading has, so it can go straight in."); return;
    }
    case "readout": p.loop.push(`print(${p.dial(g.dial).read})`, wait(g.every)); p.tell("print() sends each reading to the computer. The Serial monitor lists them and the Plotter draws them."); return;
    case "sense": {
      const d = p.dial(g.dial); p.lamps(g.lamps); p.top.push(`LIMIT = ${Math.round(d.limit / 100) * 100}  # where dark ends and bright begins`);
      either(`${d.read} ${(g.on === "dark") === d.rising ? "<" : ">"} LIMIT`, lit(g.lamps, true), lit(g.lamps, false)); p.loop.push(wait(20));
      p.tell(`With your wiring, a ${d.rising ? "higher" : "lower"} number means more light. LIMIT is halfway between a dim room and a normal one. Change it to make the LED switch sooner or later.`); return;
    }
    case "follow": case "beep": {
      const held = g.button && p.hold(g.button, rig.switches.some((s) => s.id === g.button) ? "switch" : "button");
      if (g.do === "follow") { p.lamps(g.lamps); either(held!, lit(g.lamps, true), lit(g.lamps, false)); p.loop.push(wait(10)); return; }
      const { on, off } = p.buzzer(g.buzzer);
      if (held) { either(held, [on], [off]); p.loop.push(wait(10)); }
      else if (g.every) p.loop.push(on, wait(BEEP_MS), off, wait(g.every - BEEP_MS));
      else { const one = [on, wait(BEEP_MS), off]; p.begin.push(...(g.times === 1 ? one : block(`for i in range(${g.times})`, [...one, wait(BEEP_MS)]))); p.tell("There is no while True, so it stops when it's finished."); }
      return;
    }
    case "color": {
      const r = rig.rgbs.find((x) => x.id === g.rgb)!; p.use("PWM");
      (["red", "green", "blue"] as const).forEach((c, i) => { p.top.push(`${c} = PWM(Pin(${r.pins[c]}), freq=1000)`); p.begin.push(`${c}.duty_u16(${(r.on ? g.mix[i] : 255 - g.mix[i]) * 257})`); });
      p.tell(`Each duty_u16() sets how much of one colour goes in, from 0 to 65535. ${r.on ? "" : "Yours is a common anode LED, so the numbers are upside down: 0 is full and 65535 is off. "}Try other numbers to mix your own.`); return;
    }
    case "count": case "digit": {
      const d = rig.digits.find((x) => x.id === g.digit)!, segs = [..."abcdefg"], rows = (g.do === "digit" ? [g.n] : Array.from({ length: 10 }, (_, i) => i)).map((n) => `    "${segs.map((s) => (DIGITS[n].includes(s) ? 1 : 0)).join("")}",  # ${n}`);
      p.top.push(`PINS = [Pin(n, Pin.OUT) for n in (${segs.map((s) => d.pins[s]).join(", ")})]  # segments a to g`, "", "# One row per digit. 1 lights that segment.", "DIGITS = [", ...rows, "]");
      p.helper("show", block("def show(digit)", block("for pin, bar in zip(PINS, DIGITS[digit])", [`pin.value(bar == "${d.on ? 1 : 0}")`])));
      if (g.do === "digit") p.begin.push("show(0)  # the only row in the table");
      else { const up = g.to > g.from; p.loop.push(...block(`for digit in range(${g.from}, ${g.to + (up ? 1 : -1)}${up ? "" : ", -1"})`, ["show(digit)", wait(g.ms)])); }
      p.tell("The table says which of the seven bars to light for each digit. zip() walks along the pins and one row of the table together.", ...(d.on ? [] : ["Yours is a common anode display, so a pin goes LOW to light its bar. That is why show() looks for the zeros."])); return;
    }
    // ---- movement and sensors ----
    case "sweep": case "angle": case "steer": {
      servo(g.servo, p);
      if (g.do === "angle") { p.begin.push(`turn_to(${g.angle})`); return; }
      if (g.do === "steer") { const d = p.dial(g.dial); p.loop.push(`angle = ${d.read} * 180 // ${FULL}`, `turn_to(${d.rising ? "angle" : "180 - angle"})`, wait(15)); p.tell("Multiplying by 180 and dividing by 65535 turns the reading into an angle."); return; }
      const step = wait(Math.max(2, Math.round(g.ms / (g.to - g.from)))); p.loop.push(...block(`for angle in range(${g.from}, ${g.to + 1})`, ["turn_to(angle)", step]), ...block(`for angle in range(${g.to}, ${g.from - 1}, -1)`, ["turn_to(angle)", step])); p.tell("Each loop moves one degree at a time. A longer sleep makes a slower sweep."); return;
    }
    case "feel": p.loop.push(`print(${p.pad(g.pad, false)})`, wait(g.every)); return;
    case "tap": {
      const read = p.pad(g.pad, true); p.lamps(g.lamps); p.top.push("lit = False", "was_touched = False");
      p.loop.push(`touched = ${read} < LIMIT`, ...block("if touched and not was_touched", ["lit = not lit  # each new touch flips it"]), ...g.lamps.map((id) => p.setIf(id, "lit")), "was_touched = touched", wait(20)); p.tell("was_touched remembers the last look. That way one long touch counts once."); return;
    }
    case "measure": p.sonar(g.sonar); p.loop.push("print(read_distance())", wait(g.every)); return;
    case "weather": {
      p.climate(g.climate);
      p.loop.push(...block("try", ["sensor.measure()", g.what === "both" ? `print(f"temperature:{sensor.temperature()},humidity:{sensor.humidity()}")` : `print(sensor.${g.what}())`]), ...block("except OSError", [`print("Can't read the sensor")`]), wait(g.every)); return;
    }
    case "spin": case "throttle": {
      const m = motor(g.motor, p, g.do === "spin" && g.speed < 0, true), single = rig.motors.find((x) => x.id === g.motor)!.b === undefined, on = single ? [] : ["in1.on()", "in2.off()"];
      if (g.do === "throttle") { const d = p.dial(g.dial); p.begin.push(...on); p.loop.push(`speed.duty_u16(${d.rising ? d.read : `${FULL} - ${d.read}`})`, wait(10)); p.tell("duty_u16() sets the speed from 0 to 65535. At the lowest speeds a motor hums but can't start."); return; }
      if (g.speed === 0) { p.begin.push(...(single ? ["speed.duty_u16(0)"] : ["in1.off()", "in2.off()"])); return; }
      p.begin.push(...on, ...(m ? [`speed.duty_u16(${Math.round((Math.abs(g.speed) * FULL) / 100)})${Math.abs(g.speed) < 100 ? `  # ${Math.abs(g.speed)}% of 65535` : ""}`] : [])); if (m) p.tell("duty_u16() sets the speed: 0 is stopped and 65535 is full speed."); return;
    }
    case "react": {
      const start: string[] = [], stop: string[] = [];
      let cond = "", pause = 20; const climate = g.on === "hot" || g.on === "cold", level = DIAL_EVENTS[g.on];
      if (g.on === "near") { p.sonar(g.sensor); p.top.push(`LIMIT = ${g.limit}  # cm`); cond = "read_distance() < LIMIT"; pause = 60; }
      else if (climate) { p.climate(g.sensor); p.top.push(`LIMIT = ${g.limit}  # degrees C`); cond = `sensor.temperature() ${g.on === "hot" ? ">=" : "<="} LIMIT`; pause = 2000; }
      else if (g.on === "moved") { p.top.push(`sensor = Pin(${rig.motions.find((x) => x.id === g.sensor)!.pin}, Pin.IN)`); cond = "sensor.value() == 1"; p.tell("The sensor's pin reads 1 when something moves, and stays at 1 for a few seconds."); }
      else if (g.on === "touched") cond = `${p.pad(g.sensor, true)} < LIMIT`;
      else if (level) { const d = p.dial(g.sensor); p.top.push(`LIMIT = ${Math.round(d.limit / 100) * 100}  # ${BETWEEN[level.kind]}`); cond = `${d.read} ${level.low === d.rising ? "<" : ">"} LIMIT`; p.tell(goesUp(d.rising, level.kind)); }
      else if (g.on === "tilted") { p.tilt(g.sensor); p.top.push("LIMIT = 0.4  # about 25 degrees"); p.loop.push("a = tilt.accel"); cond = "abs(a.x) > LIMIT or abs(a.y) > LIMIT"; pause = 50; p.tell("abs() ignores the sign, so it works whichever way you tilt it."); }
      else cond = p.hold(g.sensor);
      p.lamps(g.lamps); start.push(...lit(g.lamps, true)); stop.push(...lit(g.lamps, false));
      if (g.buzzer) { const b = p.buzzer(g.buzzer); start.push(b.on); stop.push(b.off); }
      if (g.motor) { motor(g.motor, p, false, false); const m = rig.motors.find((x) => x.id === g.motor)!.b === undefined ? "motor" : "in1"; start.push(`${m}.on()`); stop.push(`${m}.off()`); }
      if (g.servo) { servo(g.servo, p); start.push("turn_to(90)"); stop.push("turn_to(0)"); }
      const [yes, no] = g.off ? [stop, start] : [start, stop];
      if (g.on === "moved") p.begin.push(...no, `${wait(PIR_WARM_S * 1000)}  # lets the sensor warm up`);
      if (climate) { const was = p.loop.length; either(cond, yes, no); const body = p.loop.splice(was); p.loop.push(...block("try", ["sensor.measure()", ...body]), ...block("except OSError", ["pass  # no answer from the sensor, so change nothing"])); } else either(cond, yes, no);
      p.loop.push(wait(pause)); if (!["moved", "pressed", "touched"].includes(g.on)) p.tell("Change LIMIT to make it react sooner or later."); return;
    }
    // ---- screens and tilt ----
    case "tilts": p.tilt(g.tilt); p.loop.push(...p.angles(), `print(f"right:{right:.1f},back:{back:.1f}")`, wait(100)); return;
    case "scan": p.i2c(); p.begin.push(...block("for address in i2c.scan()", [`print("Found", hex(address))`]), `print("Done")`); p.tell("Every I2C part answers to its own number, its address. scan() calls them all and gives back the ones that answer. LCDs are usually 0x27 or 0x3F, OLEDs 0x3C or 0x3D, and this tilt sensor 0x68 or 0x69."); return;
    case "turn": case "remote": case "keys": extraPython(g, p); return;
    default: screen(g, p);
  }
}
/** Sets a servo up, and defines turn_to(angle). */
function servo(id: string, p: Program) {
  p.use("PWM"); p.top.push(`servo = PWM(Pin(${p.rig.servos.find((x) => x.id === id)!.pin}), freq=50)`);
  p.helper("turn_to", ["# The length of each pulse tells the servo where to point.", ...block("def turn_to(angle)", [`us = ${SERVO_MIN_US} + angle * ${SERVO_MAX_US - SERVO_MIN_US} // 180`, "servo.duty_ns(us * 1000)"])]);
  p.tell(`A servo wants a pulse 50 times a second. ${SERVO_MIN_US} microseconds means 0 degrees and ${SERVO_MAX_US} means 180. If a real servo buzzes at the ends, bring those two numbers a little closer together.`);
}
/** Sets a motor's pins up. True when a pin sets its speed. */
function motor(id: string, p: Program, back: boolean, pwm: boolean): boolean {
  const m = p.rig.motors.find((x) => x.id === id)!, paced = m.speed !== undefined && !m.jumper;
  if (m.b === undefined) {
    if (pwm) { p.use("PWM"); p.top.push(`speed = PWM(Pin(${m.a}), freq=1000)  # to the transistor`); } else p.top.push(`motor = Pin(${m.a}, Pin.OUT)  # to the transistor`);
    p.tell(VIA_NPN); return pwm;
  }
  p.top.push(`in1 = Pin(${back ? m.b : m.a}, Pin.OUT)`, `in2 = Pin(${back ? m.a : m.b}, Pin.OUT)`);
  if (paced && pwm) { p.use("PWM"); p.top.push(`speed = PWM(Pin(${m.speed}), freq=1000)  # ${m.side} on the driver`); } else if (paced) p.top.push(`speed = Pin(${m.speed}, Pin.OUT, value=1)  # ${m.side} on the driver`);
  p.tell("One of the driver's IN pins HIGH and the other LOW makes the motor turn. Swap them to go the other way.");
  return paced;
}

function screen(g: Extract<Show, { screen: string }>, p: Program) {
  const x = p.rig.screens.find((s) => s.id === g.screen)!, lcd = x.kind !== "oled";
  if (g.do === "words") {
    p.screen(x);
    if (g.scroll && lcd) {
      p.top.push(`message = ${text(g.text)} + " " * 16`);
      p.loop.push(...block("for i in range(len(message))", ["lcd.move_to(0, 0)", "lcd.putstr((message[i:] + message[:i])[:16])", wait(300)])); p.tell("message[i:] + message[:i] is the message with its first i letters moved to the end. The screen shows 16 of them, one step further each time."); return;
    }
    if (g.scroll) { p.top.push(`message = ${text(g.text)}`); p.loop.push(...block("for x in range(128, -8 * len(message), -4)", ["oled.fill(0)", "oled.text(message, x, 28)", "oled.show()"])); p.tell("Each time around, the message is drawn a little farther left."); return; }
    const { rows } = layout(g.text, lcd, true)!;
    if (lcd) rows.forEach((r, i) => p.begin.push(...(i ? [`lcd.move_to(0, ${i})  # column 0, row ${i}`] : []), `lcd.putstr(${text(r)})`));
    else p.begin.push("oled.fill(0)", ...rows.map((r, i) => `oled.text(${text(r)}, 0, ${i * 10})`), "oled.show()");
    return;
  }
  if (g.do === "smile") {
    p.screen(x);
    if (lcd) { p.top.push("", "# A 5 by 8 picture. Each 1 is a dot.", "SMILE = bytearray([", ...["00000", "01010", "01010", "00000", "10001", "01110", "00000", "00000"].map((r) => `    0b${r},`), "])"); p.begin.push("lcd.custom_char(1, SMILE)", "lcd.move_to(7, 0)", "lcd.putchar(chr(1))"); p.tell("custom_char() stores your own character in one of eight slots, and chr(1) is the one in slot 1."); }
    else { p.begin.push("oled.fill(0)", "oled.ellipse(64, 32, 28, 28, 1)", "oled.ellipse(64, 36, 15, 15, 1, True)", "oled.ellipse(64, 32, 16, 16, 0, True)", "oled.ellipse(54, 24, 3, 3, 1, True)", "oled.ellipse(74, 24, 3, 3, 1, True)", "oled.show()"); p.tell("The mouth is a white circle with a black one on top, a little higher. Only a thin curve stays. True fills a circle in."); }
    return;
  }
  // ---- a reading that stays up to date ----
  let read: string[] = [], pause = 100, climate = false, rows: { label: string; short: string; show: string }[];
  const deg = lcd ? "{chr(223)}C" : " C", t = { label: "Temperature", short: "Temp", show: `{temperature:.1f}${deg}` }, h = { label: "Humidity", short: "Humidity", show: "{humidity:.0f}%" };
  switch (g.what) {
    case "temperature": case "humidity": case "weather": {
      p.climate(g.part!); climate = true; pause = 2000; rows = g.what === "weather" ? [t, h] : g.what === "humidity" ? [h] : [t]; if (lcd && g.what !== "humidity") p.tell("chr(223) is the ° sign on this screen.");
      read = ["sensor.measure()", ...(g.what === "humidity" ? [] : ["temperature = sensor.temperature()"]), ...(g.what === "temperature" ? [] : ["humidity = sensor.humidity()"])]; break;
    }
    case "distance": p.sonar(g.part!); read = ["cm = read_distance()"]; pause = 200; rows = [{ label: "Distance", short: "", show: "{cm} cm" }]; break;
    case "knob": case "light": read = [`reading = ${p.dial(g.part!).read}  # 0 to 65535`]; rows = [{ label: g.what === "knob" ? "Knob" : "Light", short: "", show: "{reading}" }]; break;
    case "soil": {
      const d = p.dial(g.part!); p.top.push(`DRY = ${d.ends[0]}  # the reading in dry soil`, `WET = ${d.ends[1]}  # and in water`); p.tell(DRY_WET);
      read = [`percent = (${d.read} - DRY) * 100 // (WET - DRY)`]; pause = 200; rows = [{ label: "Soil moisture", short: "", show: "{percent}%" }]; break;
    }
    case "seconds": p.clock(); read = ["seconds = clock() // 1000"]; rows = [{ label: "Seconds", short: "", show: "{seconds}" }]; break;
    case "tilt": p.tilt(g.part!); read = p.angles(); rows = [{ label: "Tilt right", short: "Right", show: "{right:.0f}" }, { label: "Tilt back", short: "Back", show: "{back:.0f}" }];
  }
  p.screen(x);
  const show = lcd ? rows.length === 1 ? ["lcd.move_to(0, 0)", `lcd.putstr(${text(rows[0].label)})`, "lcd.move_to(0, 1)", `lcd.putstr(f"${rows[0].show}    ")  # the spaces wipe what is left of a longer number`] : rows.flatMap((r, i) => [`lcd.move_to(0, ${i})`, `lcd.putstr(f"${r.short}: ${r.show}  ")`])
    : ["oled.fill(0)", ...rows.flatMap((r, i) => [`oled.text(${text(r.label)}, 0, ${i * 32})`, `oled.text(f"${r.show}", 0, ${i * 32 + 12})`]), "oled.show()"];
  p.tell("The f before the quotes lets you put values inside curly brackets, in the middle of the text.");
  if (climate) p.loop.push(...block("try", [...read, ...show]), ...block("except OSError", lcd ? ["lcd.move_to(0, 0)", `lcd.putstr("No reading      ")`] : ["oled.fill(0)", `oled.text("No reading", 0, 0)`, "oled.show()"]));
  else p.loop.push(...read, ...show);
  p.loop.push(wait(pause));
}
