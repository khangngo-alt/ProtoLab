import type { Rig, ScreenRig } from "../../circuit/hardware";
import { DIGITS } from "../../parts/lights";
import { SERVO_MAX_US, SERVO_MIN_US } from "../../parts/motors";
import { PIR_WARM_S } from "../../parts/sensors";
import { INSTALL, SPI } from "../../runtime/python/pi";
import { extraPython } from "./extras";
import { layout } from "./layout";
import { BETWEEN, goesUp } from "./motion";
import { DRY_WET } from "./screens";
import { DIAL_EVENTS, type Job, type Plan, type Show, type Task } from "./plan";
import { block, Program, sec, tasks, text, wait, writePython } from "./python";
import { andList, VIA_NPN, type Sketch } from "./write";

const BEEP_MS = 150, NOTE = "A5";
/** A number from 0 to 1, short enough to read. */
const part = (x: number) => String(+x.toFixed(2));
const LIMIT_NOTE = "Change LIMIT to make it react sooner or later.", F_NOTE = "The f before the quotes lets you put values inside curly brackets, in the middle of the text.";

/** A program for a Raspberry Pi, in gpiozero. Devices there know how they are wired, blink by themselves and can call a function. */
export class PiProgram extends Program {
  private readonly zero = new Set<string>();
  private readonly told = new Set<string>();
  private bus = false;
  /** The program has nothing left to do, but its devices should carry on. */
  stay = false;
  zeroOf(...names: string[]) { for (const n of names) this.zero.add(n); }
  override library(module: string, name: string) {
    this.from.push(`from ${module} import ${name}`); this.install(module);
  }
  install(module: string) { const top = module.split(".")[0]; if (this.told.has(top)) return; this.told.add(top); this.explain.push(`${top} isn't on a new Raspberry Pi. It works here straight away, but on a real one you first type pip install ${INSTALL[top]} in the Terminal.`); }
  override i2c() { if (this.bus) return; this.bus = true; this.tell("The part talks over I2C, on GPIO2 and GPIO3. On a real Pi, I2C starts switched off. Turn it on in Raspberry Pi Configuration, under Interfaces."); }
  wait() { this.stay = true; this.tell("pause() keeps the program running. Without it the program would end, and gpiozero would switch its pins off."); }

  override lamps(ids: string[], fading: string[] = []) {
    for (const id of new Set(ids)) { const l = this.lamp(id), n = this.name(id, `${l.color}_led`), kind = fading.includes(id) ? "PWMLED" : "LED"; this.zeroOf(kind); this.top.push(`${n} = ${kind}(${l.pin}${l.on ? "" : ", active_high=False"})`); }
    if (ids.length) this.tell(`The lines at the top give each LED a name. ${this.of(ids[0])} is on ${this.pin(this.lamp(ids[0]).pin)}. The number in the brackets is the one after GPIO, not the position on the header.`);
    const flipped = ids.filter((id) => !this.lamp(id).on);
    if (flipped.length) this.tell(`${andList(flipped.map((id) => this.of(id)))} is wired from the + side, so a LOW pin lights it. active_high=False tells gpiozero that, and on() still means lit.`);
  }
  override set(id: string, on: boolean) { return `${this.of(id)}.${on ? "on" : "off"}()`; }
  override setIf(id: string, cond: string) { return `${this.of(id)}.value = ${cond}`; }
  override level(id: string, v: string) { return `${this.of(id)}.value = ${v}`; }
  override clock() {
    if (this.top.includes("start = time.monotonic()")) return;
    this.top.push("start = time.monotonic()"); this.helper("clock", ["# Milliseconds since the program began.", ...block("def clock()", ["return int((time.monotonic() - start) * 1000)"])]);
  }
  override fadeLevel() { this.helper("fade_level", ["# Climbs from 0 to 1 in ms milliseconds, then back down.", ...block("def fade_level(ms)", ["t = clock() % (2 * ms)", "if t > ms:", "    t = 2 * ms - t", "return t / ms"])]); }
  override every(last: string, ms: number, lines: string[]) { this.top.push(`${last} = time.monotonic()`); this.loop.push(...block(`if time.monotonic() - ${last} >= ${sec(ms)}`, [`${last} += ${sec(ms)}`, ...lines])); }

  override hold(id: string, name = "button"): string {
    const b = [...this.rig.buttons, ...this.rig.switches].find((x) => x.id === id)!, n = this.name(id, name); this.zeroOf("Button");
    // A pushbutton that makes its pin HIGH is wired to 3.3V. A switch may only let go of GND, so the pull-up has to stay.
    const up = !b.pressed || (name === "switch" && b.mode === "input_pullup"), doing = name === "switch" ? "the switch is slid to the right" : "you press the button";
    this.top.push(`${n} = Button(${b.pin}${up ? "" : ", pull_up=False"})`);
    this.tell(up ? `Button() holds the pin at 3.3V by itself until the ${name} joins it to GND.${b.pressed ? ` Yours does that on the left side, so "not" turns it round.` : ""}` : `Your ${name} joins the pin to 3.3V, so pull_up=False holds it at GND until ${doing}.`);
    return `${up && b.pressed ? "not " : ""}${n}.is_pressed`;
  }
  /** `read` goes from 0 to 1, and up with more light or a turn to the right. */
  measure(id: string) {
    const d = this.rig.dials.find((x) => x.id === id)!, n = this.name(id, d.kind === "knob" ? "knob" : "sensor"), spi = this.rig.spi!; this.zeroOf("MCP3008");
    const own = (["clock", "mosi", "miso", "select"] as const).some((k) => spi[k] !== SPI[k]);
    this.top.push(`${n} = MCP3008(${d.pin}${own ? `, clock_pin=${spi.clock}, mosi_pin=${spi.mosi}, miso_pin=${spi.miso}, select_pin=${spi.select}` : ""})`);
    this.tell(`A Raspberry Pi can't measure voltage, so the MCP3008 chip does it. MCP3008(${d.pin}) reads its CH${d.pin} leg, and .value goes from 0 (0 V) to 1 (3.3 V).`);
    return { ...d, name: n, read: d.rising ? `${n}.value` : `1 - ${n}.value` };
  }
  override buzzer(id: string): { on: string; off: string } {
    const b = this.rig.buzzers.find((x) => x.id === id)!;
    if (b.active) { this.zeroOf("Buzzer"); this.top.push(`buzzer = Buzzer(${b.pin}${b.on ? "" : ", active_high=False"})`); this.tell("Your buzzer is the active kind, so it makes its own note whenever its pin gives it power."); return { on: "buzzer.on()", off: "buzzer.off()" }; }
    this.zeroOf("TonalBuzzer"); this.top.push(`buzzer = TonalBuzzer(${b.pin})`); this.tell(`Your buzzer is the passive kind, so the pin has to make the note. play() takes any note from A3 to A5.`);
    return { on: `buzzer.play("${NOTE}")`, off: "buzzer.stop()" };
  }
  override sonar(id: string) {
    const x = this.rig.sonars.find((y) => y.id === id)!; this.zeroOf("DistanceSensor"); this.top.push(`eye = DistanceSensor(echo=${x.echo}, trigger=${x.trig}, max_distance=4)`);
    this.tell("DistanceSensor sends pings in the background and takes the middle one of the last nine, so one bad echo doesn't matter. .distance is in metres, and times 100 makes centimetres.");
  }
  override climate(id: string) { const x = this.rig.climates.find((y) => y.id === id)!; this.import("board"); this.import("adafruit_dht"); this.install("adafruit_dht"); this.top.push(`sensor = adafruit_dht.${x.kind}(board.D${x.pin})`); this.tell("The sensor needs 2 seconds between readings. Now and then it doesn't answer, which gives a RuntimeError, and the except part deals with that."); }
  override tilt(id: string) { const { address } = this.rig.tilts.find((t) => t.id === id)!; this.library("mpu6050", "mpu6050"); this.i2c(); this.top.push(`tilt = mpu6050(0x${address.toString(16)})`); this.tell("The sensor feels gravity. Flat, all of it is on z. As it tilts, some of that moves to x or y."); }
  override angles() { this.import("math"); return ["a = tilt.get_accel_data()", `right = math.degrees(math.atan2(a["x"], a["z"]))`, `back = math.degrees(math.atan2(a["y"], a["z"]))`]; }
  override screen(x: ScreenRig) {
    const hex = `0x${(x.address ?? 0).toString(16).toUpperCase()}`;
    if (x.kind === "oled") {
      this.library("luma.core.interface.serial", "i2c"); this.library("luma.core.render", "canvas"); this.library("luma.oled.device", "ssd1306"); this.i2c(); this.top.push(`device = ssd1306(i2c(port=1, address=${hex}))`);
      this.tell("Everything drawn under with canvas(device) goes to the screen in one go when that part ends. Positions count from the top left."); return;
    }
    if (x.kind === "lcd-i2c") { this.library("RPLCD.i2c", "CharLCD"); this.i2c(); this.top.push(`lcd = CharLCD("PCF8574", ${hex}, cols=16, rows=2)`); }
    else {
      const p = x.pins!, [rs, e, ...d] = p.length === 7 ? [p[0], p[2], ...p.slice(3)] : p; this.library("RPLCD.gpio", "CharLCD"); this.from.push("from RPi import GPIO");
      this.top.push(`lcd = CharLCD(numbering_mode=GPIO.BCM, cols=16, rows=2, pin_rs=${rs},`, `              ${p.length === 7 ? `pin_rw=${p[1]}, ` : ""}pin_e=${e}, pins_data=[${d.join(", ")}])`);
    }
    this.tell("cursor_pos takes the row first, then the column, both counted from 0.");
  }

  /** The jobs gpiozero does by itself, with no loop. */
  override simple([only, ...more]: Task[], down: Map<string, string>): boolean {
    const a = only.act, blinks = (n?: number) => { if (a.do === "blink") a.lamps.forEach((id, i) => this.begin.push(`${this.of(id)}.blink(on_time=${sec(a.on)}, off_time=${sec(a.off)}${n ? `, n=${n}${i === a.lamps.length - 1 ? ", background=False" : ""}` : ""})`)); };
    if (more.length || only.otherwise) return false;
    if (only.when === "always") switch (a.do) {
      case "on": case "off": this.begin.push(...a.lamps.map((id) => this.set(id, a.do === "on"))); this.wait(); return true;
      case "blink":
        if (a.rest !== undefined) return false;
        blinks(a.times);
        if (a.times) this.tell(`n=${a.times} is how many times it blinks. background=False makes the program wait until it's done. Then the program ends.`); else { this.wait(); this.tell("blink() runs in the background, and its times are in seconds. The program could do something else meanwhile."); }
        return true;
      case "fade": this.begin.push(...a.lamps.map((id) => `${this.of(id)}.pulse(fade_in_time=${sec(a.ms)}, fade_out_time=${sec(a.ms)})`)); this.wait(); this.tell("PWMLED can be partly on. pulse() fades it up and down in the background."); return true;
      default: return false;
    }
    const pressed = down.get(only.button!)!;
    if (a.do !== "on" || a.lamps.length > 1) return false;
    const led = this.of(a.lamps[0]), button = pressed.split(".")[0];
    if (only.when === "hold") { this.begin.push(`${button}.when_pressed = ${led}.on`, `${button}.when_released = ${led}.off`); this.wait(); this.tell(`when_pressed remembers what to do each time the button goes down. There are no brackets after ${led}.on, because it shouldn't run yet.`); return true; }
    const at = this.top.findIndex((l) => l.startsWith(`${button} = Button(`)); this.top[at] = this.top[at].replace(/\)$/, ", bounce_time=0.05)");
    this.begin.push(`${button}.when_pressed = ${led}.toggle`); this.wait(); this.tell(`when_pressed remembers what to do each time the button goes down. There are no brackets after ${led}.toggle, because it shouldn't run yet.`, "Real buttons bounce, so one press can look like several. bounce_time ignores changes for the next 0.05 seconds.");
    return true;
  }
  override sketch(): Sketch {
    const body = [...this.top, ...this.begin, ...this.loop, ...[...this.helpers.values()].flat()].join("\n");
    if (/\btime\./.test(body)) this.import("time");
    const zero = [...this.zero].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase())), stay = this.stay && !this.loop.length;
    const heads = [...(zero.length ? [`from gpiozero import ${zero.join(", ")}`] : []), ...this.from, ...(stay ? ["from signal import pause"] : []), ...[...this.plain].sort().map((m) => `import ${m}`)];
    const end = this.loop.length ? ["", ...block("while True", this.loop)] : stay ? ["", "pause()"] : ["", "# The program ends here."];
    return { explain: this.explain, code: ["# Written by the Lab TA.", ...heads, ...(this.top.length ? ["", ...this.top] : []), ...[...this.helpers.values()].flatMap((h) => ["", ...h]), ...(this.begin.length ? ["", ...this.begin] : []), ...end, ""].join("\n") };
  }
}

/** Writes the plan in the Python its board speaks: gpiozero on a Raspberry Pi, or else MicroPython. */
export function writeProgram(plan: Plan, rig: Rig): Sketch {
  if (rig.board.chip !== "bcm2711") return writePython(plan, rig);
  const p = new PiProgram(rig);
  if (plan.gadget) job(plan.gadget, p); else tasks(plan.tasks, p);
  return p.sketch();
}

function job(g: Job, p: PiProgram) {
  const { rig } = p, either = (cond: string, yes: string[], no: string[]) => p.loop.push(...block(`if ${cond}`, yes), ...block("else", no)), lit = (ids: string[], on: boolean) => ids.map((id) => p.set(id, on));
  switch (g.do) {
    case "dim": {
      const d = p.measure(g.dial); p.lamps(g.lamps, g.lamps);
      if (d.rising) { p.begin.push(...g.lamps.map((id) => `${p.of(id)}.source = ${d.name}`)); p.wait(); p.tell(`source makes the LED copy ${d.name}'s value all the time. Both go from 0 to 1, so they fit together. Notice there is no loop.`); return; }
      p.loop.push(`level = ${d.read}  # your wiring counts down, so turn it round`, ...g.lamps.map((id) => p.level(id, "level")), wait(10)); return;
    }
    case "readout": { const d = p.measure(g.dial); p.loop.push(`print(${d.name}.raw_value)`, wait(g.every)); p.tell("raw_value is the chip's own number, from 0 to 1023. The Serial monitor lists them and the Plotter draws them."); return; }
    case "sense": {
      const d = p.measure(g.dial); p.lamps(g.lamps); p.top.push(`LIMIT = ${part(d.limit / rig.board.reading)}  # where dark ends and bright begins`);
      either(`${d.name}.value ${(g.on === "dark") === d.rising ? "<" : ">"} LIMIT`, lit(g.lamps, true), lit(g.lamps, false)); p.loop.push(wait(20)); p.tell(`With your wiring, a ${d.rising ? "higher" : "lower"} number means more light. ${LIMIT_NOTE}`); return;
    }
    case "follow": case "beep": {
      const held = g.button && p.hold(g.button, rig.switches.some((s) => s.id === g.button) ? "switch" : "button");
      if (g.do === "follow") { p.lamps(g.lamps); p.loop.push(...g.lamps.map((id) => p.setIf(id, held!)), wait(10)); p.tell("is_pressed is True or False, and an LED's value takes either: True is lit."); return; }
      const { on, off } = p.buzzer(g.buzzer);
      if (held) { either(held, [on], [off]); p.loop.push(wait(10)); }
      else if (g.every) p.loop.push(on, wait(BEEP_MS), off, wait(g.every - BEEP_MS));
      else { const one = [on, wait(BEEP_MS), off]; p.begin.push(...(g.times === 1 ? one : block(`for i in range(${g.times})`, [...one, wait(BEEP_MS)]))); p.tell("There is no while True, so it stops when it's finished."); }
      return;
    }
    case "color": {
      const r = rig.rgbs.find((x) => x.id === g.rgb)!; p.zeroOf("RGBLED"); p.top.push(`rgb = RGBLED(red=${r.pins.red}, green=${r.pins.green}, blue=${r.pins.blue}${r.on ? "" : ", active_high=False"})`); p.begin.push(`rgb.color = (${g.mix.map((n) => part(n / 255)).join(", ")})`); p.wait();
      p.tell(`The three numbers are how much red, green and blue go in, from 0 to 1. ${r.on ? "" : "Yours is a common anode LED, and active_high=False tells gpiozero so. "}Try other numbers to mix your own.`); return;
    }
    case "count": case "digit": {
      const d = rig.digits.find((x) => x.id === g.digit)!, segs = [..."abcdefg"], rows = (g.do === "digit" ? [g.n] : Array.from({ length: 10 }, (_, i) => i)).map((n) => `    "${segs.map((s) => (DIGITS[n].includes(s) ? 1 : 0)).join("")}",  # ${n}`); p.zeroOf("LED");
      p.top.push(`BARS = [LED(n${d.on ? "" : ", active_high=False"}) for n in (${segs.map((s) => d.pins[s]).join(", ")})]  # segments a to g`, "", "# One row per digit. 1 lights that segment.", "DIGITS = [", ...rows, "]");
      p.helper("show", block("def show(digit)", block("for bar, wanted in zip(BARS, DIGITS[digit])", [`bar.value = wanted == "1"`])));
      if (g.do === "digit") { p.begin.push("show(0)  # the only row in the table"); p.wait(); }
      else { const up = g.to > g.from; p.loop.push(...block(`for digit in range(${g.from}, ${g.to + (up ? 1 : -1)}${up ? "" : ", -1"})`, ["show(digit)", wait(g.ms)])); }
      p.tell("Each bar of the display is an LED. The table says which of the seven to light for each digit, and zip() walks along the bars and one row together.", ...(d.on ? [] : ["Yours is a common anode display, so a pin goes LOW to light its bar. active_high=False takes care of that."])); return;
    }
    // ---- movement and sensors ----
    case "sweep": case "angle": case "steer": {
      servo(g.servo, p);
      if (g.do === "angle") { p.begin.push(`servo.angle = ${g.angle}`); p.wait(); return; }
      if (g.do === "steer") { const d = p.measure(g.dial); p.loop.push(`servo.angle = ${d.rising ? d.read : `(${d.read})`} * 180`, wait(20)); return; }
      const step = wait(Math.max(2, Math.round(g.ms / (g.to - g.from)))); p.loop.push(...block(`for angle in range(${g.from}, ${g.to + 1})`, ["servo.angle = angle", step]), ...block(`for angle in range(${g.to}, ${g.from - 1}, -1)`, ["servo.angle = angle", step])); p.tell("Each loop moves one degree at a time. A longer sleep makes a slower sweep."); return;
    }
    case "measure": p.sonar(g.sonar); p.loop.push("print(round(eye.distance * 100))", wait(g.every)); return;
    case "weather": p.climate(g.climate); p.loop.push(...block("try", [g.what === "both" ? `print(f"temperature:{sensor.temperature},humidity:{sensor.humidity}")` : `print(sensor.${g.what})`]), ...block("except RuntimeError", [`print("Can't read the sensor")`]), wait(g.every)); return;
    case "spin": case "throttle": {
      const single = motor(g.motor, p);
      if (g.do === "throttle") { const d = p.measure(g.dial); p.loop.push(single ? `motor.value = ${d.read}` : `motor.forward(${d.read})`, wait(20)); p.tell(`${single ? "value" : "forward()"} takes a speed from 0 to 1. At the lowest speeds a motor hums but can't start.`); return; }
      const pace = Math.abs(g.speed) / 100; p.begin.push(single ? (g.speed === 0 ? "motor.off()" : pace < 1 ? `motor.value = ${part(pace)}` : "motor.on()") : g.speed === 0 ? "motor.stop()" : `motor.${g.speed < 0 ? "backward" : "forward"}(${pace < 1 ? part(pace) : ""})`); p.wait(); if (pace && pace < 1) p.tell(single ? "value is the speed, from 0 to 1." : "The number in the brackets is the speed, from 0 to 1."); return;
    }
    case "react": {
      const start: string[] = [], stop: string[] = [], climate = g.on === "hot" || g.on === "cold", level = DIAL_EVENTS[g.on]; let cond = "", pause = 20;
      if (g.on === "near") { p.sonar(g.sensor); p.top.push(`LIMIT = ${g.limit}  # cm`); cond = "eye.distance * 100 < LIMIT"; pause = 60; }
      else if (climate) { p.climate(g.sensor); p.top.push(`LIMIT = ${g.limit}  # degrees C`); cond = `sensor.temperature ${g.on === "hot" ? ">=" : "<="} LIMIT`; pause = 2000; }
      else if (g.on === "moved") { p.zeroOf("MotionSensor"); p.top.push(`sensor = MotionSensor(${rig.motions.find((x) => x.id === g.sensor)!.pin})`); cond = "sensor.motion_detected"; p.tell("motion_detected turns True when something moves, and stays True for a few seconds."); }
      else if (level) { const d = p.measure(g.sensor); p.top.push(`LIMIT = ${part(d.limit / rig.board.reading)}  # ${BETWEEN[level.kind]}`); cond = `${d.name}.value ${level.low === d.rising ? "<" : ">"} LIMIT`; p.tell(goesUp(d.rising, level.kind)); }
      else if (g.on === "tilted") { p.tilt(g.sensor); p.top.push("LIMIT = 0.4  # about 25 degrees"); p.loop.push("a = tilt.get_accel_data(True)  # True means in g"); cond = `abs(a["x"]) > LIMIT or abs(a["y"]) > LIMIT`; pause = 50; p.tell("abs() ignores the sign, so it works whichever way you tilt it."); }
      else cond = p.hold(g.sensor);
      p.lamps(g.lamps); start.push(...lit(g.lamps, true)); stop.push(...lit(g.lamps, false));
      if (g.buzzer) { const b = p.buzzer(g.buzzer); start.push(b.on); stop.push(b.off); }
      if (g.motor) { const single = motor(g.motor, p); start.push(single ? "motor.on()" : "motor.forward()"); stop.push(single ? "motor.off()" : "motor.stop()"); }
      if (g.servo) { servo(g.servo, p); start.push("servo.angle = 90"); stop.push("servo.angle = 0"); }
      const [yes, no] = g.off ? [stop, start] : [start, stop];
      if (g.on === "moved") p.begin.push(...no, `${wait(PIR_WARM_S * 1000)}  # lets the sensor warm up`);
      if (climate) { const was = p.loop.length; either(cond, yes, no); const body = p.loop.splice(was); p.loop.push(...block("try", body), ...block("except RuntimeError", ["pass  # no answer from the sensor, so change nothing"])); } else either(cond, yes, no);
      p.loop.push(wait(pause)); if (!["moved", "pressed"].includes(g.on)) p.tell(LIMIT_NOTE); return;
    }
    case "tap": case "feel": throw new Error("a Raspberry Pi can't feel a touch");
    // ---- screens and tilt ----
    case "tilts": p.tilt(g.tilt); p.loop.push(...p.angles(), `print(f"right:{right:.1f},back:{back:.1f}")`, wait(100)); p.tell(F_NOTE); return;
    case "scan":
      p.library("smbus2", "SMBus"); p.i2c(); p.begin.push(...block("with SMBus(1) as bus", block("for address in range(8, 120)", [...block("try", ["bus.read_byte(address)", `print("Found", hex(address))`]), ...block("except OSError", ["pass  # nobody at this address"])])), `print("Done")`);
      p.tell("Every I2C part answers to its own number, its address. The loop calls each one, and a number nobody answers gives an OSError. LCDs are usually 0x27 or 0x3F, OLEDs 0x3C or 0x3D, and this tilt sensor 0x68 or 0x69."); return;
    case "turn": case "remote": case "keys": extraPython(g, p, p); return;
    default: screen(g, p);
  }
}
function servo(id: string, p: PiProgram) {
  const { pin } = p.rig.servos.find((x) => x.id === id)!; p.zeroOf("AngularServo");
  p.top.push(`servo = AngularServo(${pin}, min_angle=0, max_angle=180,`, `                     min_pulse_width=${SERVO_MIN_US / 1e6}, max_pulse_width=${SERVO_MAX_US / 1e6})`);
  p.tell(`The length of each pulse tells the servo where to point: ${SERVO_MIN_US} millionths of a second for 0 degrees, and ${SERVO_MAX_US} for 180. If a real servo buzzes at the ends, bring those two a little closer together.`, "A real Raspberry Pi does other work at the same time, so its servos can twitch now and then. They don't here.");
}
/** Sets a motor up. True when a transistor switches it, so it only turns one way. */
function motor(id: string, p: PiProgram): boolean {
  const m = p.rig.motors.find((x) => x.id === id)!;
  if (m.b === undefined) { p.zeroOf("PWMOutputDevice"); p.top.push(`motor = PWMOutputDevice(${m.a})  # to the transistor`); p.tell(VIA_NPN); return true; }
  p.zeroOf("Motor");
  p.top.push(`motor = Motor(forward=${m.a}, backward=${m.b}${m.speed !== undefined && !m.jumper ? `, enable=${m.speed}` : ""})`);
  p.tell(`Motor() looks after the driver's two IN pins. One HIGH and the other LOW makes the motor turn, and swapping them turns it the other way.${m.speed !== undefined && !m.jumper ? ` enable is the pin on ${m.side}, which switches that half of the driver on.` : ""}`);
  return false;
}

function screen(g: Extract<Show, { screen: string }>, p: PiProgram) {
  const x = p.rig.screens.find((s) => s.id === g.screen)!, lcd = x.kind !== "oled", draw = (lines: string[]) => block("with canvas(device) as draw", lines), at = (y: number, what: string) => `draw.text((0, ${y}), ${what}, fill="white")`;
  if (g.do === "words") {
    p.screen(x);
    if (g.scroll && lcd) { p.top.push(`message = ${text(g.text)} + " " * 16`); p.loop.push(...block("for i in range(len(message))", ["lcd.cursor_pos = (0, 0)", "lcd.write_string((message[i:] + message[:i])[:16])", wait(300)])); p.tell("message[i:] + message[:i] is the message with its first i letters moved to the end. The screen shows 16 of them, one step further each time."); return; }
    if (g.scroll) { p.top.push(`message = ${text(g.text)}`); p.loop.push(...block("for x in range(128, -6 * len(message), -4)", draw([`draw.text((x, 28), message, fill="white")`]))); p.tell("Each time around, the message is drawn a little farther left. A letter is 6 dots wide."); return; }
    const { rows } = layout(g.text, lcd, true)!;
    if (lcd) rows.forEach((r, i) => p.begin.push(...(i ? [`lcd.cursor_pos = (${i}, 0)  # row ${i}, column 0`] : []), `lcd.write_string(${text(r)})`));
    else { p.begin.push(...draw(rows.map((r, i) => at(i * 10, text(r))))); p.wait(); }
    return;
  }
  if (g.do === "smile") {
    p.screen(x);
    if (lcd) { p.top.push("", "# A 5 by 8 picture. Each 1 is a dot.", "SMILE = (", ...["00000", "01010", "01010", "00000", "10001", "01110", "00000", "00000"].map((r) => `    0b${r},`), ")"); p.begin.push("lcd.create_char(1, SMILE)", "lcd.cursor_pos = (0, 7)", "lcd.write_string(chr(1))"); p.tell("create_char() stores your own character in one of eight slots, and chr(1) is the one in slot 1."); }
    else {
      const oval = (a: number, b: number, c: number, d: number, how: string) => `draw.ellipse((${a}, ${b}, ${c}, ${d}), ${how})`, white = `fill="white"`;
      p.begin.push(...draw([oval(36, 4, 92, 60, `outline="white"`), oval(49, 21, 79, 51, white), oval(48, 14, 80, 46, `fill="black"`), oval(51, 21, 57, 27, white), oval(71, 21, 77, 27, white)])); p.wait(); p.tell("The four numbers are the left, top, right and bottom of each circle. The mouth is a white circle with a black one on top, a little higher, so only a thin curve stays.");
    }
    return;
  }
  // ---- a reading that stays up to date ----
  let read: string[] = [], pause = 100, climate = false, rows: { label: string; short: string; show: string }[];
  const t = { label: "Temperature", short: "Temp", show: `{temperature:.1f}${lcd ? "°C" : " C"}` }, h = { label: "Humidity", short: "Humidity", show: "{humidity:.0f}%" };
  switch (g.what) {
    case "temperature": case "humidity": case "weather":
      p.climate(g.part!); climate = true; pause = 2000; rows = g.what === "weather" ? [t, h] : g.what === "humidity" ? [h] : [t];
      read = [...(g.what === "humidity" ? [] : ["temperature = sensor.temperature"]), ...(g.what === "temperature" ? [] : ["humidity = sensor.humidity"])]; break;
    case "distance": p.sonar(g.part!); read = ["cm = round(eye.distance * 100)"]; rows = [{ label: "Distance", short: "", show: "{cm} cm" }]; break;
    case "knob": case "light": read = [`reading = ${p.measure(g.part!).name}.raw_value  # 0 to 1023`]; rows = [{ label: g.what === "knob" ? "Knob" : "Light", short: "", show: "{reading}" }]; break;
    case "soil": {
      const d = p.measure(g.part!), of = (n: number) => part(n / p.rig.board.reading); p.top.push(`DRY = ${of(d.ends[0])}  # the reading in dry soil`, `WET = ${of(d.ends[1])}  # and in water`); p.tell(DRY_WET);
      read = [`percent = round((${d.name}.value - DRY) / (WET - DRY) * 100)`]; pause = 200; rows = [{ label: "Soil moisture", short: "", show: "{percent}%" }]; break;
    }
    case "seconds": p.clock(); read = ["seconds = clock() // 1000"]; rows = [{ label: "Seconds", short: "", show: "{seconds}" }]; break;
    case "tilt": p.tilt(g.part!); read = p.angles(); rows = [{ label: "Tilt right", short: "Right", show: "{right:.0f}" }, { label: "Tilt back", short: "Back", show: "{back:.0f}" }];
  }
  p.screen(x); p.tell(F_NOTE);
  const show = lcd ? rows.length === 1 ? ["lcd.cursor_pos = (0, 0)", `lcd.write_string(${text(rows[0].label)})`, "lcd.cursor_pos = (1, 0)", `lcd.write_string(f"${rows[0].show}    ")  # the spaces wipe what is left of a longer number`] : rows.flatMap((r, i) => [`lcd.cursor_pos = (${i}, 0)`, `lcd.write_string(f"${r.short}: ${r.show}  ")`])
    : draw(rows.flatMap((r, i) => [at(i * 32, text(r.label)), at(i * 32 + 12, `f"${r.show}"`)]));
  if (climate) p.loop.push(...block("try", [...read, ...show]), ...block("except RuntimeError", lcd ? ["lcd.cursor_pos = (0, 0)", `lcd.write_string("No reading      ")`] : draw([at(0, `"No reading"`)]))); else p.loop.push(...read, ...show);
  p.loop.push(wait(pause));
}
