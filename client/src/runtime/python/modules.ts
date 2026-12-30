import type { Finding } from "../../circuit/rules";
import { aBoard, analogRange, noPin } from "../../circuit/board";
import type { Board } from "../../parts/types";
import type { Hardware } from "../natives";
import type { OledDriver } from "../oled";
import { inputs, need } from "./builtins";
import type { Program } from "./compile";
import { NecReader } from "../nec";
import { petme } from "./font";
import { mathItems } from "./math";
import {
  aType, Bytes, bytesFrom, Class, flt, int, isInt, List, makeError, Module, Native, ERRORS, PyError, raise, real, size, getItem, str, Thing, truth, Tuple,
  type Caller, type Method, type Run, type V,
} from "./objects";
import { piPython, type SpiPins } from "./pi";
import { Machine } from "./vm";

/** The board, as seen by running Python. Pins go by the number after GP or GPIO, and times are microseconds. */
export interface BoardHardware extends Hardware {
  board: Board;
  exists(pin: number): boolean;
  /** What the code last set the pin to. */
  level(pin: number): 0 | 1;
  /** The chip's own temperature, as ADC(4) reads it. */
  temperature(): number;
  /** Changes a pin's PWM. The duty goes from 0 to 1. */
  pwm(pin: number, next: { hz?: number; duty?: number }): { hz: number; duty: number };
  pwmOff(pin: number): void;
  /** Times one pulse, beginning now if the pin is already there. -2 when it never starts and -1 when it never ends. */
  pulse(pin: number, level: number, timeout: number): void;
  watch(pin: number, changed: ((level: 0 | 1) => void) | null): void;
  print(text: string): void;
  /** Bytes typed into the Serial monitor that nobody has read. */
  typed(): number[];
  dht(pin: number, kind: "DHT11" | "DHT22"): number[] | null;
  /** What an MCP3008 on these pins says about one of its channels, from 0 to 1023. */
  mcp(pins: SpiPins, channel: number): number;
  report(f: Omit<Finding, "wires" | "parts">): void;
}

/** Libraries that aren't part of MicroPython, and the file each needs on a real board. */
export const COPIED: Record<string, string> = { ssd1306: "ssd1306.py", pico_i2c_lcd: "pico_i2c_lcd.py and lcd_api.py", gpio_lcd: "gpio_lcd.py and lcd_api.py", imu: "imu.py and vector3d.py", "ir_rx.nec": "__init__.py and nec.py, in a folder called ir_rx," };
const isEsp = (hw: BoardHardware) => hw.board.chip === "esp32";
/** For things only one of the boards has. */
function lacks(hw: BoardHardware, what: string, instead: string): never { return raise("AttributeError", `object has no attribute '${what}'`, `${aBoard(hw.board)} doesn't have .${what}(). ${instead}`); }
const fn = (name: string, run: Run, us = 0) => new Native(name, run, us);
const EIO = "[Errno 5] EIO", TIMEOUT = "[Errno 110] ETIMEDOUT";

// ---- Pin ----
const PIN: Class = new Class("Pin", [], new Map<string, V>(Object.entries({ IN: 0, OUT: 1, OPEN_DRAIN: 2, PULL_UP: 1, PULL_DOWN: 2, IRQ_FALLING: 4, IRQ_RISING: 8 })), {
  is: (v) => v instanceof PinThing,
  call: ((p: PinThing, args: V[], _n, vm) => p.value(args, vm)) as Method,
  methods: {
    value: (p: PinThing, args, _n, vm) => p.value(args, vm),
    on: (p: PinThing) => p.put(1), high: (p: PinThing) => p.put(1), off: (p: PinThing) => p.put(0), low: (p: PinThing) => p.put(0),
    toggle: (p: PinThing) => p.put(p.hw.level(p.n) ? 0 : 1),
    init: (p: PinThing, args, names, vm) => { p.setUp(...(inputs("Pin.init", args, names, ["mode", "pull", "value"]) as V[]).map((v) => v ?? null) as [V, V, V], vm); return null; },
    irq: (p: PinThing, args, names, vm) => {
      const [handler = null, trigger = 12] = inputs("Pin.irq", args, names, ["handler", "trigger", "hard"]), edges = int(trigger, "the trigger");
      if ((handler !== null || names.trigger !== undefined) && !(vm as Machine).callable(handler)) raise("TypeError", "handler must be callable", `handler needs a function's name without brackets: handler=pressed, not handler=pressed(). This is ${aType(handler)}.`);
      p.hw.watch(p.n, handler === null ? null : (level) => { if (edges & (level ? 8 : 4)) (vm as Machine).interrupt(handler, [p]); });
      return null;
    },
  },
});
class PinThing extends Thing {
  readonly cls = PIN;
  mode: number | null = null;
  constructor(readonly hw: BoardHardware, readonly n: number) { super(); }
  put(v: 0 | 1) { this.hw.digitalWrite(this.n, v); return null; }
  value(args: V[], vm: Caller): V { need("value", args, 0, 1); return args.length ? this.put(truth(args[0], vm) ? 1 : 0) : this.mode === 1 ? this.hw.level(this.n) : this.hw.digitalRead(this.n); }
  setUp(mode: V, pull: V, value: V, vm: Caller) {
    if (value !== null && value !== undefined) { if (mode === 1) this.hw.pinMode(this.n, 1); this.put(truth(value, vm) ? 1 : 0); }
    if (mode !== null && int(mode) >= 0) {
      if (int(mode) === 2) raise("ValueError", "open drain isn't available", "ProtoLab doesn't have Pin.OPEN_DRAIN. Use Pin.OUT.");
      this.mode = int(mode);
    }
    const up = pull === null || int(pull) < 0 ? 0 : int(pull), name = this.hw.board.nameOf(this.n);
    if (this.mode === 1 && this.hw.board.inputOnly?.includes(name)) raise("ValueError", "pin can only be input", `${name} can only read. GPIO34, 35, 36 and 39 can't switch anything, so use another pin, such as Pin(23, Pin.OUT).`);
    if (this.mode === 1) this.hw.pinMode(this.n, 1); else if (mode !== null || up) this.hw.pinMode(this.n, up === 1 ? 2 : up === 2 ? 3 : 0);
  }
  repr() { return `Pin(GPIO${this.n}, mode=${this.mode === 1 ? "OUT" : "IN"})`; }
}
function pinNumber(v: V, hw: BoardHardware): number {
  if (v instanceof PinThing) return v.n;
  if (typeof v === "string") {
    if (isEsp(hw)) return raise("ValueError", "invalid pin", v === "LED" ? "On an ESP32 the blue LED is an ordinary pin. Use Pin(2, Pin.OUT)." : `Use the pin's number, without quotes: Pin(${/\d+$/.exec(v)?.[0] ?? 4}).`);
    if (v === "LED") return 25;
    const m = /^(?:GP|GPIO)(\d+)$/.exec(v);
    if (m && hw.exists(Number(m[1]))) return Number(m[1]);
    return raise("ValueError", `unknown named pin "${v}"`, `There is no pin called "${v}". Use a number such as Pin(15) for GP15, or "LED" for the light on the board.`);
  }
  const n = int(v, "a pin");
  return hw.exists(n) ? n : raise("ValueError", "invalid pin", noPin(hw.board, n));
}

// ---- PWM ----
const PWM: Class = new Class("PWM", [], new Map(), {
  is: (v) => v instanceof PwmThing,
  methods: {
    freq: (p: PwmThing, args) => (args.length ? p.change({ freq: args[0] }) : Math.round(p.state().hz)),
    duty: (p: PwmThing, args) => (!isEsp(p.hw) ? lacks(p.hw, "duty", "Use duty_u16(), which goes from 0 to 65535.") : args.length ? p.change({ duty: args[0] }) : Math.round(p.state().duty * 1023)),
    duty_u16: (p: PwmThing, args) => (args.length ? p.change({ duty_u16: args[0] }) : Math.round(p.state().duty * 65535)),
    duty_ns: (p: PwmThing, args) => (args.length ? p.change({ duty_ns: args[0] }) : Math.round((p.state().duty * 1e9) / p.state().hz)),
    init: (p: PwmThing, _a, names) => p.change(names), deinit: (p: PwmThing) => { p.hw.pwmOff(p.n); return null; },
  },
});
class PwmThing extends Thing {
  readonly cls = PWM;
  private ns: number | null = null;
  constructor(readonly hw: BoardHardware, readonly n: number) { super(); }
  state() { return this.hw.pwm(this.n, {}); }
  change(o: Record<string, V>) {
    const next: { hz?: number; duty?: number } = {};
    for (const k in o) {
      if (k === "freq") {
        const esp = isEsp(this.hw), least = esp ? 1 : 8;
        next.hz = int(o[k], "a frequency");
        if (next.hz < least || next.hz > (esp ? 40_000_000 : 62_500_000)) raise("ValueError", next.hz < least ? "freq too small" : "freq too large", `${aBoard(this.hw.board)}'s PWM runs from ${least} Hz up, and this asks for ${next.hz}.${next.hz < least ? " To switch slower than that, use time.sleep()." : ""}${next.hz === 0 ? " To stop a sound, use duty_u16(0)." : ""}`);
      }
      else if (k === "duty" && isEsp(this.hw)) { const d = int(o[k], "the duty"); this.ns = null; if (d < 0 || d > 1023) raise("ValueError", "duty must be 0 to 1023", `duty() goes from 0 to 1023, and this gives ${d}. duty_u16() goes up to 65535.`); next.duty = d / 1023; }
      else if (k === "duty_u16") { const d = int(o[k], "the duty"); this.ns = null; if (d < 0) raise("ValueError", "duty_u16 must be 0 to 65535", `The duty goes from 0 to 65535, and this gives ${d}`); next.duty = Math.min(1, d / 65535); }
      else if (k === "duty_ns") this.ns = int(o[k], "the pulse length");
      else if (k !== "invert") raise("TypeError", "extra keyword arguments given", `PWM() has no input called "${k}". It has: freq, ${isEsp(this.hw) ? "duty, " : ""}duty_u16, duty_ns.`);
    }
    if (this.ns !== null) next.duty = Math.min(1, (this.ns * (next.hz ?? this.state().hz)) / 1e9);
    this.hw.pwm(this.n, next);
    return null;
  }
  repr() { return isEsp(this.hw) ? `PWM(Pin(${this.n}), freq=${Math.round(this.state().hz)}, duty=${Math.round(this.state().duty * 1023)})` : `<PWM slice=${(this.n >> 1) & 7} channel=${this.n & 1} invert=0>`; }
}

// ---- ADC ----
class AdcThing extends Thing {
  readonly cls = ADC; bits = 12;
  constructor(readonly hw: BoardHardware, /** Null is a Pico's own thermometer. */ readonly n: number | null) { super(); }
  atten(v: V) { const k = int(v, "the range"); if (k < 0 || k > 3) raise("ValueError", "invalid atten", "Use ADC.ATTN_0DB, ADC.ATTN_2_5DB, ADC.ATTN_6DB or ADC.ATTN_11DB"); this.hw.esp32.attenuate(this.n, k); return null; }
  width(v: V) { const k = int(v, "the width"); if (k < 9 || k > 12) raise("ValueError", "invalid bits", "Use ADC.WIDTH_9BIT, WIDTH_10BIT, WIDTH_11BIT or WIDTH_12BIT"); this.bits = k; return null; }
}
const esp32Only = (name: string, run: (a: AdcThing, v: V) => V): Method => (a: AdcThing, args) => (isEsp(a.hw) ? run(a, args[0] ?? null) : lacks(a.hw, name, "Use read_u16(), which goes from 0 to 65535."));
const ADC: Class = new Class("ADC", [], new Map<string, V>([["CORE_TEMP", 4]]), {
  is: (v) => v instanceof AdcThing,
  methods: {
    read_u16: (a: AdcThing) => (a.n === null ? a.hw.temperature() : a.hw.analogRead(a.n)),
    read: esp32Only("read", (a) => a.hw.analogRead(a.n!) >> (16 - a.bits)), read_uv: esp32Only("read_uv", (a) => a.hw.esp32.millivolts(a.n!) * 1000),
    atten: esp32Only("atten", (a, v) => a.atten(v)), width: esp32Only("width", (a, v) => a.width(v)),
  },
});
const ESP_ADC = new Map<string, V>([["ATTN_0DB", 0], ["ATTN_2_5DB", 1], ["ATTN_6DB", 2], ["ATTN_11DB", 3], ["WIDTH_9BIT", 9], ["WIDTH_10BIT", 10], ["WIDTH_11BIT", 11], ["WIDTH_12BIT", 12]]);

// ---- TouchPad ----
/** MicroPython counts a touch in bigger numbers than touchRead() does. */
const TOUCH_SCALE = 7;
class TouchThing extends Thing { readonly cls = TOUCH; constructor(readonly hw: BoardHardware, readonly n: number) { super(); } }
const TOUCH: Class = new Class("TouchPad", [], new Map(), { is: (v) => v instanceof TouchThing, methods: { read: (t: TouchThing) => { t.hw.sleep(500); return t.hw.esp32.touch(t.n) * TOUCH_SCALE; }, config: () => null } });

// ---- I2C ----
const SDA = [[0, 4, 8, 12, 16, 20], [2, 6, 10, 14, 18, 26]];
const buffer = (v: V, vm: Caller) => { if (!(v instanceof Bytes) && !(v instanceof List) && typeof v !== "string") raise("TypeError", "object with buffer protocol required", `I2C sends bytes, such as b"\\x01" or bytes([1, 2]), not ${aType(v)}`); return bytesFrom(v, vm); };
function lost(address: number, at: string): never { return raise("OSError", EIO, `Nothing answered at address ${at}${address === 0x3c || address === 0x27 || address === 0x68 ? "" : ". print(i2c.scan()) lists the addresses that do answer"}. Check the part's power, its SDA and SCL wires, and the address.`); }
const hex = (n: number) => `0x${n.toString(16).padStart(2, "0")}`;
const I2C_METHODS: Record<string, Method> = {
  scan: (b: BusThing) => new List(b.hw.devices.scan(b.bus, b.bit) ?? []),
  writeto: (b: BusThing, args, _n, vm) => { need("writeto", args, 2, 3); const d = buffer(args[1], vm); b.write(int(args[0], "the address"), d); return d.length; },
  readfrom: (b: BusThing, args) => { need("readfrom", args, 2, 3); return new Bytes(b.read(int(args[0], "the address"), int(args[1])), true); },
  readfrom_into: (b: BusThing, args) => { need("readfrom_into", args, 2, 3); const to = args[1] as Bytes; to.data = b.read(int(args[0]), to.data.length); return null; },
  writeto_mem: (b: BusThing, args, _n, vm) => { need("writeto_mem", args, 3); b.write(int(args[0], "the address"), [int(args[1], "the register") & 255, ...buffer(args[2], vm)]); return null; },
  readfrom_mem: (b: BusThing, args) => { need("readfrom_mem", args, 3); b.write(int(args[0], "the address"), [int(args[1], "the register") & 255]); return new Bytes(b.read(int(args[0]), int(args[2])), true); },
  readfrom_mem_into: (b: BusThing, args) => { need("readfrom_mem_into", args, 3); b.write(int(args[0]), [int(args[1]) & 255]); const to = args[2] as Bytes; to.data = b.read(int(args[0]), to.data.length); return null; },
};
const I2C: Class = new Class("I2C", [], new Map(), { is: (v) => v instanceof BusThing && v.cls === I2C, methods: I2C_METHODS }), SOFT: Class = new Class("SoftI2C", [], new Map(), { is: (v) => v instanceof BusThing && v.cls === SOFT, methods: I2C_METHODS });
export class BusThing extends Thing {
  constructor(readonly hw: BoardHardware, readonly cls: Class, readonly bus: [number, number], readonly hz: number, readonly n = 0) { super(); hw.devices.open(bus); }
  /** Microseconds for one bit. */
  get bit() { return 1e6 / this.hz; }
  write(address: number, bytes: number[]) { if (!this.hw.devices.put(this.bus, address & 127, bytes, this.bit)) lost(address, hex(address)); }
  read(address: number, count: number) { return this.hw.devices.get(this.bus, address & 127, count, this.bit) ?? lost(address, hex(address)); }
  repr() { return `${this.cls.name}(${this.n}, freq=${this.hz}, scl=${this.bus[1]}, sda=${this.bus[0]})`; }
}
const busOf = (v: V | undefined, who: string): BusThing => (v instanceof BusThing ? v : raise("TypeError", "expected an I2C object", `${who} needs the I2C object first, such as i2c = I2C(0, sda=Pin(4), scl=Pin(5)), not ${aType(v ?? null)}`));

// ---- Timer ----
class TimerThing extends Thing {
  readonly cls = TIMER;
  private alarm: { at: number; ring(): void } | null = null;
  stop(vm: Machine) { if (this.alarm) { vm.alarms.delete(this.alarm); this.alarm = null; vm.schedule(); } }
  start(names: Record<string, V>, vm: Machine) {
    this.stop(vm);
    const { mode = 1, callback = null, period, freq } = names, us = freq !== undefined ? 1e6 / real(freq, "freq") : period !== undefined ? int(period, "period") * 1000 : raise("ValueError", "period or freq needed", "A Timer needs period=milliseconds or freq=times a second");
    for (const k in names) if (!["mode", "callback", "period", "freq", "tick_hz", "hard"].includes(k)) raise("TypeError", "extra keyword arguments given", `Timer has no input called "${k}". It has: mode, period, freq, callback.`);
    if (!vm.callable(callback)) raise("TypeError", "callback must be callable", "callback needs a function's name without brackets: callback=tick, not callback=tick()");
    if (us < 50) raise("ValueError", "period too small", "A Timer's period has to be more than 0");
    const alarm = { at: vm.time + us, ring: () => { if (int(mode) === 1) alarm.at += us; else this.stop(vm); vm.interrupt(callback, [this]); } };
    this.alarm = alarm; vm.alarms.add(alarm); vm.schedule();
  }
}
const TIMER: Class = new Class("Timer", [], new Map<string, V>([["ONE_SHOT", 0], ["PERIODIC", 1]]), {
  is: (v) => v instanceof TimerThing,
  methods: { init: (t: TimerThing, _a, names, vm) => { t.start(names, vm as Machine); return null; }, deinit: (t: TimerThing, _a, _n, vm) => { t.stop(vm as Machine); return null; } },
});

// ---- dht ----
class DhtThing extends Thing { bytes = [0, 0, 0, 0]; constructor(readonly hw: BoardHardware, readonly cls: Class, readonly pin: number) { super(); } }
const dhtClass = (kind: "DHT11" | "DHT22"): Class => new Class(kind, [], new Map(), {
  methods: {
    measure: (d: DhtThing) => { d.bytes = d.hw.dht(d.pin, kind) ?? raise("OSError", TIMEOUT, `The ${kind} on ${d.hw.board.nameOf(d.pin)} didn't answer. Check its power, its GND and the data wire. On a real board this also happens now and then, so many programs put measure() inside try and except OSError.`); return null; },
    temperature: (d: DhtThing) => (kind === "DHT11" ? d.bytes[2] : flt(((d.bytes[2] & 127) * 256 + d.bytes[3]) * 0.1 * (d.bytes[2] & 128 ? -1 : 1))),
    humidity: (d: DhtThing) => (kind === "DHT11" ? d.bytes[0] : flt((d.bytes[0] * 256 + d.bytes[1]) * 0.1)),
  },
});

// ---- pictures: framebuf and ssd1306 ----
interface Picture { w: number; h: number; dot(x: number, y: number): number; set(x: number, y: number, c: number): void; /** Called before anything is drawn. */ touch(): void; fill(c: number): void }
abstract class Canvas extends Thing { abstract readonly pic: Picture; }
const N = (args: V[], name: string, least: number, most = least) => { need(name, args, least, most); return args.map((v) => int(v, "a position")); };
function box(p: Picture, x: number, y: number, w: number, h: number, c: number) { for (let b = Math.max(0, y); b < Math.min(p.h, y + h); b++) for (let a = Math.max(0, x); a < Math.min(p.w, x + w); a++) p.set(a, b, c); }
function line(p: Picture, x: number, y: number, x1: number, y1: number, c: number) {
  const dx = Math.abs(x1 - x), dy = -Math.abs(y1 - y), sx = x < x1 ? 1 : -1, sy = y < y1 ? 1 : -1;
  if (dx - dy > 4096) return;
  for (let e = dx + dy; ;) { if (x >= 0 && y >= 0 && x < p.w && y < p.h) p.set(x, y, c); if (x === x1 && y === y1) return; const e2 = 2 * e; if (e2 >= dy) { e += dy; x += sx; } if (e2 <= dx) { e += dx; y += sy; } }
}
const DRAW: Record<string, Method> = {
  fill: (s: Canvas, args) => { const [c] = N(args, "fill", 1); s.pic.touch(); s.pic.fill(c); return null; },
  pixel: (s: Canvas, args) => { const [x, y, c] = N(args, "pixel", 2, 3), { pic } = s, on = x >= 0 && y >= 0 && x < pic.w && y < pic.h; if (c === undefined) return on ? pic.dot(x, y) : 0; pic.touch(); if (on) pic.set(x, y, c); return null; },
  hline: (s: Canvas, args) => { const [x, y, w, c] = N(args, "hline", 4); s.pic.touch(); box(s.pic, x, y, w, 1, c); return null; },
  vline: (s: Canvas, args) => { const [x, y, h, c] = N(args, "vline", 4); s.pic.touch(); box(s.pic, x, y, 1, h, c); return null; },
  line: (s: Canvas, args) => { const [x, y, x1, y1, c] = N(args, "line", 5); s.pic.touch(); line(s.pic, x, y, x1, y1, c); return null; },
  rect: (s: Canvas, args, _n, vm) => {
    need("rect", args, 5, 6);
    const [x, y, w, h, c] = args.slice(0, 5).map((v) => int(v, "a position")); s.pic.touch();
    if (args[5] !== undefined && truth(args[5], vm)) box(s.pic, x, y, w, h, c); else { box(s.pic, x, y, w, 1, c); box(s.pic, x, y + h - 1, w, 1, c); box(s.pic, x, y, 1, h, c); box(s.pic, x + w - 1, y, 1, h, c); }
    return null;
  },
  fill_rect: (s: Canvas, args) => { const [x, y, w, h, c] = N(args, "fill_rect", 5); s.pic.touch(); box(s.pic, x, y, w, h, c); return null; },
  ellipse: (s: Canvas, args, _n, vm) => {
    need("ellipse", args, 5, 7);
    const [cx, cy, rx, ry, c] = args.slice(0, 5).map((v) => int(v, "a position")), { pic } = s, full = args[5] !== undefined && truth(args[5], vm), half = (d: number) => (ry ? Math.round(rx * Math.sqrt(Math.max(0, 1 - (d * d) / (ry * ry)))) : rx);
    pic.touch();
    if (rx < 0 || ry < 0 || rx > 512 || ry > 512) return null;
    for (let d = -ry; d <= ry; d++) { const w = half(d), edge = Math.abs(d) === ry ? -1 : half(Math.abs(d) + 1), n = full || Math.abs(d) === ry ? w + 1 : Math.max(1, w - edge); box(pic, cx - w, cy + d, n, 1, c); box(pic, cx + w - n + 1, cy + d, n, 1, c); }
    return null;
  },
  text: (s: Canvas, args) => {
    need("text", args, 3, 4);
    if (typeof args[0] !== "string") raise("TypeError", "can't convert object to str implicitly", `text() only draws text, and this is ${aType(args[0])}. Use str(...) or an f-string.`);
    let x = int(args[1], "a position"); const y = int(args[2], "a position"), c = args[3] === undefined ? 1 : int(args[3]), { pic } = s;
    pic.touch();
    for (const b of new TextEncoder().encode(args[0] as string)) { petme(b).forEach((col, k) => { for (let r = 0; r < 8; r++) if ((col >> r) & 1 && x + k >= 0 && x + k < pic.w && y + r >= 0 && y + r < pic.h) pic.set(x + k, y + r, c); }); x += 8; }
    return null;
  },
  scroll: (s: Canvas, args) => {
    const [dx, dy] = N(args, "scroll", 2), { pic } = s, was = Array.from({ length: pic.h }, (_, y) => Array.from({ length: pic.w }, (_x, x) => pic.dot(x, y)));
    pic.touch();
    for (let y = 0; y < pic.h; y++) for (let x = 0; x < pic.w; x++) { const v = was[y - dy]?.[x - dx]; if (v !== undefined) pic.set(x, y, v); }
    return null;
  },
  blit: (s: Canvas, args) => {
    need("blit", args, 3, 5);
    const from = args[0], [x, y] = [int(args[1]), int(args[2])], skip = args[3] === undefined ? -1 : int(args[3]);
    if (!(from instanceof Canvas)) return raise("TypeError", "expected a FrameBuffer", `blit() copies a FrameBuffer, not ${aType(from)}`);
    s.pic.touch();
    for (let b = 0; b < from.pic.h; b++) for (let a = 0; a < from.pic.w; a++) { const v = from.pic.dot(a, b); if (v !== skip && x + a >= 0 && y + b >= 0 && x + a < s.pic.w && y + b < s.pic.h) s.pic.set(x + a, y + b, v); }
    return null;
  },
};
const VLSB = 0, HLSB = 3, HMSB = 4;
class FrameThing extends Canvas {
  readonly cls = FRAME; readonly pic: Picture;
  constructor(b: Bytes, w: number, h: number, kind: number) {
    super();
    const wide = (w + 7) >> 3, at = (x: number, y: number): [number, number] => (kind === VLSB ? [x + (y >> 3) * w, 1 << (y & 7)] : [y * wide + (x >> 3), kind === HLSB ? 128 >> (x & 7) : 1 << (x & 7)]);
    if (b.data.length < (kind === VLSB ? w * ((h + 7) >> 3) : wide * h)) raise("ValueError", "buffer too small", `A picture of ${w} by ${h} dots needs ${kind === VLSB ? w * ((h + 7) >> 3) : wide * h} bytes, and this has ${b.data.length}`);
    this.pic = { w, h, touch() {}, dot: (x, y) => { const [i, m] = at(x, y); return b.data[i] & m ? 1 : 0; }, set: (x, y, c) => { const [i, m] = at(x, y); if (c) b.data[i] |= m; else b.data[i] &= ~m; }, fill: (c) => { b.data.fill(c ? 255 : 0); } };
  }
}
const FRAME: Class = new Class("FrameBuffer", [], new Map(), { is: (v) => v instanceof Canvas, methods: DRAW, make: (args, _n, _vm) => { need("FrameBuffer", args, 4, 5); if (!(args[0] instanceof Bytes)) raise("TypeError", "object with buffer protocol required", `FrameBuffer() draws into a bytearray, not ${aType(args[0])}`); return new FrameThing(args[0] as Bytes, int(args[1]), int(args[2]), int(args[3])); } });
class OledThing extends Canvas {
  readonly cls = OLED; readonly pic: Picture;
  constructor(readonly hw: BoardHardware, readonly id: number, readonly address: number) {
    super();
    const d: OledDriver = hw.devices.oledOf(id), { w, h } = d;
    this.pic = { w, h, touch: () => { hw.devices.oledDraw(id); }, dot: (x, y) => (d.bits![x + (y >> 3) * w] >> (y & 7)) & 1, set: (x, y, c) => d.pixel(x, y, c ? 1 : 0), fill: (c) => { d.bits!.fill(c ? 255 : 0); } };
  }
  need() { if (!this.hw.devices.answers(this.id)) lost(this.address, hex(this.address)); }
}
const OLED: Class = new Class("SSD1306_I2C", [], new Map(), {
  is: (v) => v instanceof OledThing,
  get: (s: OledThing, name) => (name === "width" ? s.pic.w : name === "height" ? s.pic.h : undefined),
  methods: {
    ...DRAW,
    show: (s: OledThing) => { if (!s.hw.devices.oledShow(s.id)) lost(s.address, hex(s.address)); return null; },
    invert: (s: OledThing, [on], _n, vm) => { s.need(); s.hw.devices.oledInvert(s.id, truth(on ?? null, vm)); return null; },
    contrast: (s: OledThing) => { s.need(); return null; }, poweroff: (s: OledThing) => { s.need(); s.hw.devices.oledLight(s.id, false); return null; }, poweron: (s: OledThing) => { s.need(); s.hw.devices.oledLight(s.id, true); return null; },
  },
});

// ---- character screens ----
class LcdThing extends Thing {
  x = 0; y = 0; private wrapped = false;
  constructor(readonly hw: BoardHardware, readonly cls: Class, readonly id: number, readonly rows: number, readonly cols: number, /** Its I2C address, or null when it's wired pin by pin. */ readonly address: number | null) { super(); }
  get lcd() { if (this.address !== null && !this.hw.devices.answers(this.id)) lost(this.address, hex(this.address)); return this.hw.devices.lcdOf(this.id); }
  go(x: number, y: number) { this.x = x; this.y = y; this.lcd.setCursor(x, y); }
  /** Prints like the real library: a new line starts at \n or at the right edge, and the last row is followed by the first. */
  print(text: string) {
    const { lcd } = this;
    for (const c of text) {
      if (c === "\n") { if (!this.wrapped) this.x = this.cols; } else { lcd.print(c); this.x++; }
      this.wrapped = false;
      if (this.x >= this.cols) { this.wrapped = c !== "\n"; this.x = 0; this.y = (this.y + 1) % this.rows; lcd.setCursor(0, this.y); }
    }
  }
}
const LCD_METHODS: Record<string, Method> = {
  clear: (l: LcdThing) => { l.lcd.clear(); l.x = l.y = 0; return null; },
  putstr: (l: LcdThing, [t]) => { if (typeof t !== "string") raise("TypeError", "object not iterable", `putstr() only shows text, and this is ${aType(t ?? null)}. Use str(...) or an f-string.`); l.print(t as string); return null; },
  putchar: (l: LcdThing, [t]) => { l.print(String(t)); return null; },
  move_to: (l: LcdThing, args) => { need("move_to", args, 2); l.go(int(args[0], "the column"), int(args[1], "the row")); return null; },
  backlight_on: (l: LcdThing) => { l.lcd.lamp?.(true); return null; }, backlight_off: (l: LcdThing) => { l.lcd.lamp?.(false); return null; },
  display_on: (l: LcdThing) => { l.lcd.show(4, true); return null; }, display_off: (l: LcdThing) => { l.lcd.show(4, false); return null; },
  show_cursor: (l: LcdThing) => { l.lcd.show(2, true); return null; }, hide_cursor: (l: LcdThing) => { l.lcd.show(2, false); l.lcd.show(1, false); return null; },
  blink_cursor_on: (l: LcdThing) => { l.lcd.show(1, true); return null; }, blink_cursor_off: (l: LcdThing) => { l.lcd.show(1, false); return null; },
  custom_char: (l: LcdThing, args, _n, vm) => { need("custom_char", args, 2); l.lcd.createChar(int(args[0]), bytesFrom(args[1], vm)); l.lcd.setCursor(l.x, l.y); return null; },
  hal_write_command: (l: LcdThing, [c]) => { const b = int(c); if (b === 0x18 || b === 0x1c) l.lcd.scroll(b === 0x1c); return null; },
};
const I2C_LCD: Class = new Class("I2cLcd", [], new Map(), { methods: LCD_METHODS }), PIN_LCD: Class = new Class("GpioLcd", [], new Map(), { methods: LCD_METHODS });

// ---- tilt ----
class ImuThing extends Thing { readonly cls = IMU; constructor(readonly bus: BusThing, readonly address: number) { super(); }
  /** Six readings and the temperature, each two bytes. */
  read() { this.bus.write(this.address, [0x3b]); const b = this.bus.read(this.address, 14); return [0, 2, 4, 6, 8, 10, 12].map((i) => { const v = (b[i] << 8) | b[i + 1]; return v > 32767 ? v - 65536 : v; }); }
}
class Vector extends Thing { readonly cls = VECTOR; constructor(readonly xyz: number[]) { super(); } }
const VECTOR: Class = new Class("Vector3d", [], new Map(), { methods: {}, get: (v: Vector, name) => { const i = "xyz".indexOf(name); return name.length === 1 && i >= 0 ? flt(v.xyz[i]) : name === "xyz" ? new Tuple(v.xyz.map(flt)) : name === "magnitude" ? flt(Math.hypot(...v.xyz)) : undefined; } });
const IMU: Class = new Class("MPU6050", [], new Map(), {
  methods: {}, get: (m: ImuThing, name) => {
    if (name === "accel") return new Vector(m.read().slice(0, 3).map((v) => v / 16384));
    if (name === "gyro") return new Vector(m.read().slice(4, 7).map((v) => v / 131));
    return name === "temperature" ? flt(m.read()[3] / 340 + 35) : undefined;
  },
});

// ---- remote control ----
const IR_METHODS: Record<string, Method> = { close: (r: IrThing) => { r.hw.watch(r.pin, null); return null; }, error_function: () => null };
class IrThing extends Thing { constructor(readonly hw: BoardHardware, readonly cls: Class, readonly pin: number) { super(); } }

// ---- all of them ----
const TICKS = 2 ** 30;
/** The libraries, tied to one board. */
export function libraries(hw: BoardHardware, esp: boolean): Record<string, () => Record<string, V>> {
  const makes = (c: Class, make: Run): Class => new Class(c.name, [], c.items, { ...c.native, make });
  const wait = (us: number) => { hw.sleep(Math.max(0, us)); return null; }, ticks = (us: number) => Math.floor(hw.now() / us) % TICKS;
  const pin = makes(PIN, (args, names, vm) => {
    const [id, mode = null, pull = null, value = null] = inputs("Pin", args, names, ["id", "mode", "pull", "value", "alt"], 1), p = new PinThing(hw, pinNumber(id!, hw));
    p.setUp(mode, pull, value, vm);
    return p;
  });
  const bus = (cls: Class): Run => (args, names) => {
    const soft = cls === SOFT, [id = 0, scl, sda, freq = 400_000] = inputs(cls.name, soft ? [null, ...args] : args, names, ["id", "scl", "sda", "freq", "timeout"]), n = soft ? 0 : int(id, "the I2C number");
    if (n !== 0 && n !== 1) raise("ValueError", `I2C(${n}) doesn't exist`, `${aBoard(hw.board)} has two I2C blocks: I2C(0, ...) and I2C(1, ...)`);
    if (soft && (sda === undefined || scl === undefined)) raise("ValueError", "scl and sda needed", "SoftI2C needs both wires: SoftI2C(scl=Pin(5), sda=Pin(4))");
    const d = sda === undefined ? (esp ? [19, 26] : [4, 6])[n] : pinNumber(sda, hw), c = scl === undefined ? (esp ? [18, 25] : [5, 7])[n] : pinNumber(scl, hw);
    if (esp) for (const p of [d, c]) if (hw.board.inputOnly!.includes(hw.board.nameOf(p))) raise("ValueError", "invalid pin", `${hw.board.nameOf(p)} can only read, so it can't carry I2C. Use pins such as sda=Pin(21), scl=Pin(22).`);
    if (!soft && !esp) for (const [p, name, off] of [[d, "SDA", 0], [c, "SCL", 1]] as const) if (!SDA[n].includes(p - off)) {
      const other = SDA[1 - n].includes(p - off), wrong = SDA.flat().includes(p - 1 + off);
      raise("ValueError", `bad ${name} pin`, `GP${p} can't be ${name} for I2C(${n}). ${other ? `It works with I2C(${1 - n}).` : wrong ? `It can only be ${name === "SDA" ? "SCL" : "SDA"}, so swap sda and scl.` : `Use one of ${SDA[n].map((x) => `GP${x + off}`).join(", ")}.`}`);
    }
    return new BusThing(hw, cls, [d, c], Math.max(1000, int(freq, "freq")), n);
  };
  const typedLine = (vm: Caller): V => {
    const m = vm as Machine, rx = hw.typed(); let text = "";
    m.waiting = (until) => { const i = rx.findIndex((b) => b === 10 || b === 13); if (i >= 0) { text = new TextDecoder().decode(new Uint8Array(rx.splice(0, i))); rx.shift(); if (rx[0] === 10) rx.shift(); return 1; } m.time = until; };
    m.answer = () => text;
    return null;
  };
  const stdin = new Module("stdin", {
    readline: fn("readline", (_a, _n, vm) => { typedLine(vm); const m = vm as Machine, was = m.answer; m.answer = (v) => `${String(was(v))}\n`; return null; }),
    read: fn("read", ([n], _k, vm) => { const m = vm as Machine, rx = hw.typed(), k = Math.max(1, int(n ?? 1)); m.waiting = (until) => { if (rx.length >= k) return 1; m.time = until; }; m.answer = () => new TextDecoder().decode(new Uint8Array(rx.splice(0, k))); return null; }),
  });
  // An ESP32 counts from 2000 and starts there. A Pico counts from 1970, and starts in 2021.
  const born = esp ? 0 : 1_609_459_200, epoch = esp ? 946_684_800 : 0, clock = () => born + Math.floor(hw.now() / 1e6);
  const time = (): Record<string, V> => ({
    sleep: fn("sleep", (args) => { need("sleep", args, 1); const s = real(args[0], "sleep()'s input"); if (s < 0) raise("ValueError", "sleep length must be non-negative", "time.sleep() can't wait a negative time"); return wait(s * 1e6); }),
    sleep_ms: fn("sleep_ms", (args) => { need("sleep_ms", args, 1); return wait(int(args[0], "sleep_ms()'s input") * 1000); }), sleep_us: fn("sleep_us", (args) => { need("sleep_us", args, 1); return wait(int(args[0], "sleep_us()'s input")); }),
    ticks_ms: fn("ticks_ms", () => ticks(1000)), ticks_us: fn("ticks_us", () => ticks(1)), ticks_cpu: fn("ticks_cpu", () => ticks(1)),
    ticks_diff: fn("ticks_diff", (args) => { need("ticks_diff", args, 2); return ((int(args[0]) - int(args[1]) + TICKS / 2 + TICKS * 4) % TICKS) - TICKS / 2; }), ticks_add: fn("ticks_add", (args) => { need("ticks_add", args, 2); return (((int(args[0]) + int(args[1])) % TICKS) + TICKS) % TICKS; }),
    time: fn("time", clock),
    time_ns: fn("time_ns", () => BigInt(clock()) * 1_000_000_000n),
    localtime: fn("localtime", () => { const d = new Date((clock() + epoch) * 1000); return new Tuple([d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), (d.getUTCDay() + 6) % 7, 1]); }),
  });
  const random = (): Record<string, V> => {
    const upTo = (n: number) => Math.floor(hw.random() * n), range = (name: string, args: V[]) => {
      need(name, args, 1, 3);
      const [a, b, step = 1] = args.map((v) => int(v, `${name}()'s input`)), from = args.length > 1 ? a : 0, count = Math.ceil(((args.length > 1 ? b : a) - from) / step);
      return count > 0 ? from + step * upTo(count) : raise("ValueError", "empty range", `${name}() has nothing to choose from here`);
    };
    return {
      random: fn("random", () => flt(Math.floor(hw.random() * 2 ** 23) / 2 ** 23), 3), randrange: fn("randrange", (args) => range("randrange", args), 3),
      randint: fn("randint", (args) => { need("randint", args, 2); const [a, b] = args.map((v) => int(v, "randint()'s input")); return b < a ? raise("ValueError", "empty range", `randint() needs the smaller number first, and ${a} is larger than ${b}`) : a + upTo(b - a + 1); }, 3),
      uniform: fn("uniform", (args) => { need("uniform", args, 2); const [a, b] = args.map((v) => real(v)); return flt(a + (b - a) * hw.random()); }, 3),
      choice: fn("choice", (args, _n, vm) => { need("choice", args, 1); const n = size(args[0], vm); return n ? getItem(args[0], upTo(n), vm) : raise("IndexError", "empty sequence", "random.choice() was given nothing to choose from"); }, 3),
      getrandbits: fn("getrandbits", ([n]) => upTo(2 ** Math.min(32, int(n ?? null))), 3), seed: fn("seed", ([n]) => { hw.seed(n === undefined || n === null ? 1 : Math.trunc(real(n))); return null; }),
    };
  };
  const lcd = (cls: Class, rows: number, cols: number, id: number | null, address: number | null) => {
    if (id === null) return lost(address!, hex(address!));
    if (rows !== 2 || cols !== 16) hw.report({ rule: "lcd-size", severity: "warning", title: "This screen has 2 rows of 16 letters", message: `The code says it has ${rows} rows of ${cols}, so text can land off the screen. The last two numbers should be 2, 16.` });
    return new LcdThing(hw, cls, id, Math.max(1, Math.min(4, rows)), Math.max(1, cols), address);
  };
  const constant = fn("const", ([v]) => v);
  return {
    machine: () => ({
      Pin: pin, Timer: makes(TIMER, (args, names, vm) => { need("Timer", args, 0, 1); if (esp && !args.length) raise("TypeError", "function missing 1 required positional argument", "An ESP32's Timer needs a number from 0 to 3: Timer(0)"); if (esp && int(args[0]) > 3) raise("ValueError", "invalid Timer number", "An ESP32 has four timers, Timer(0) to Timer(3)"); const t = new TimerThing(); if (Object.keys(names).length) t.start(names, vm as Machine); return t; }),
      PWM: makes(PWM, (args, names) => { need("PWM", args, 1); const p = new PwmThing(hw, pinNumber(args[0], hw)), at = hw.board.nameOf(p.n); if (hw.board.inputOnly?.includes(at)) raise("ValueError", "invalid pin", `${at} can only read, so it can't fade anything. Use another pin, such as Pin(23).`); p.change(names); return p; }),
      ...(esp && { TouchPad: makes(TOUCH, (args) => {
        need("TouchPad", args, 1);
        const n = pinNumber(args[0], hw), { touch, nameOf, numberOf } = hw.board;
        return touch!.includes(nameOf(n)) ? new TouchThing(hw, n) : raise("ValueError", "invalid pin for touchpad", `${nameOf(n)} can't feel a touch. These can: ${touch!.map(numberOf).sort((a, b) => a - b).join(", ")}.`);
      }) }),
      ADC: makes(esp ? new Class("ADC", [], ESP_ADC, ADC.native!) : ADC, (args, names) => {
        need("ADC", args, 1);
        if (esp) {
          const n = pinNumber(args[0], hw), a = new AdcThing(hw, n);
          if (!hw.board.analog.includes(hw.board.nameOf(n))) raise("ValueError", "invalid pin", `GPIO${n} can't measure voltage. ${analogRange(hw.board)} can. GPIO32 to 36 and 39 are the best choice.`);
          for (const k in names) if (k === "atten") a.atten(names[k]); else raise("TypeError", "extra keyword arguments given", `ADC() has no input called "${k}". It has: atten.`);
          return a;
        }
        if (args[0] === 4) return new AdcThing(hw, null);
        const n = isInt(args[0]) && int(args[0]) < 3 ? int(args[0]) + 26 : pinNumber(args[0], hw);
        return n >= 26 && n <= 28 ? new AdcThing(hw, n) : raise("ValueError", "Pin doesn't have ADC capabilities", `GP${n} can't measure voltage. Only GP26, GP27 and GP28 can, so move the wire to one of them.`);
      }),
      I2C: makes(I2C, bus(I2C)), SoftI2C: makes(SOFT, bus(SOFT)),
      time_pulse_us: fn("time_pulse_us", (args) => { need("time_pulse_us", args, 2, 3); if (!(args[0] instanceof PinThing)) raise("TypeError", "expected a Pin", `time_pulse_us() needs a Pin object first, not ${aType(args[0])}`); hw.pulse((args[0] as PinThing).n, int(args[1]), args[2] === undefined ? 1e6 : int(args[2])); return null; }),
      freq: fn("freq", (args) => (args.length ? null : esp ? 160_000_000 : 125_000_000)), idle: fn("idle", () => wait(1000)), lightsleep: fn("lightsleep", ([ms]) => wait(int(ms ?? 0) * 1000)), unique_id: fn("unique_id", () => new Bytes([0xe6, 0x60, 0x58, 0x38, 0x83, 0x1c, 0x2b, 0x2a], true)),
    }),
    time, utime: time, math: mathItems, random, urandom: random,
    dht: () => ({ DHT11: makes(dhtClass("DHT11"), (args) => { need("DHT11", args, 1); return new DhtThing(hw, DHT11, pinNumber(args[0], hw)); }), DHT22: makes(dhtClass("DHT22"), (args) => { need("DHT22", args, 1); return new DhtThing(hw, DHT22, pinNumber(args[0], hw)); }) }),
    framebuf: () => ({ FrameBuffer: FRAME, MONO_VLSB: VLSB, MONO_HLSB: HLSB, MONO_HMSB: HMSB }),
    ssd1306: () => ({ SSD1306_I2C: makes(OLED, (args, names) => {
      const [w, h, i2c, addr = 0x3c] = inputs("SSD1306_I2C", args, names, ["width", "height", "i2c", "addr", "external_vcc"], 3), b = busOf(i2c, "SSD1306_I2C()"), address = int(addr);
      return new OledThing(hw, hw.devices.oledOpen(b.bus, address, int(w!), int(h!), b.bit) ?? lost(address, hex(address)), address);
    }) }),
    pico_i2c_lcd: () => ({ I2cLcd: makes(I2C_LCD, (args) => { need("I2cLcd", args, 4); const b = busOf(args[0], "I2cLcd()"), address = int(args[1], "the address"); return lcd(I2C_LCD, int(args[2]), int(args[3]), hw.devices.lcdOpen(b.bus, address, int(args[2]), b.bit), address); }) }),
    gpio_lcd: () => ({ GpioLcd: makes(PIN_LCD, (args, names) => {
      const got = inputs("GpioLcd", args, names, ["rs_pin", "enable_pin", "d0_pin", "d1_pin", "d2_pin", "d3_pin", "d4_pin", "d5_pin", "d6_pin", "d7_pin", "rw_pin", "backlight_pin", "num_lines", "num_columns"], 2), at = (i: number) => (got[i] === undefined || got[i] === null ? null : pinNumber(got[i]!, hw));
      const data = [6, 7, 8, 9].map(at);
      if (data.some((p) => p === null)) raise("TypeError", "data pins needed", "GpioLcd() needs d4_pin, d5_pin, d6_pin and d7_pin");
      const id = hw.devices.lcdNew(at(0)!, at(10), at(1)!, data as number[]), rows = got[12] === undefined ? 2 : int(got[12]!);
      hw.devices.lcdOf(id).begin(rows);
      return lcd(PIN_LCD, rows, got[13] === undefined ? 16 : int(got[13]!), id, null);
    }) }),
    imu: () => ({ MPU6050: makes(IMU, (args) => { need("MPU6050", args, 1, 3); const b = busOf(args[0], "MPU6050()"), address = args[1] === undefined ? 0x68 : 0x68 + (int(args[1]) & 1); b.write(address, [0x6b, 0]); b.write(address, [0x1c, 0]); b.write(address, [0x1b, 0]); return new ImuThing(b, address); }) }),
    "ir_rx.nec": () => Object.fromEntries(["NEC_8", "NEC_16"].map((name) => { const cls: Class = new Class(name, [], new Map(), { methods: IR_METHODS }); return [name, makes(cls, (args, _n, vm) => {
      need(name, args, 2, 99);
      const [pin, callback, ...more] = args;
      if (!(pin instanceof PinThing)) raise("TypeError", "expected a Pin", `${name}() needs a Pin object first, such as Pin(16, Pin.IN), not ${aType(pin)}`);
      if (!(vm as Machine).callable(callback)) raise("TypeError", "callback must be callable", `${name}() needs a function's name without brackets: ${name}(Pin(16, Pin.IN), pressed). It calls that function for each button.`);
      const at = (pin as PinThing).n, reader = new NecReader();
      hw.watch(at, (level) => { const m = reader.edge(level, hw.now()); if (m) (vm as Machine).interrupt(callback, m.again ? [-1, 0, 0, ...more] : [m.command, m.address, 0, ...more]); });
      return new IrThing(hw, cls, at);
    })]; })),
    micropython: () => ({ const: constant }),
    gc: () => ({ collect: fn("collect", () => 0, 1000), mem_free: fn("mem_free", () => 180_000), enable: fn("enable", () => null), disable: fn("disable", () => null) }),
    sys: () => ({ stdin, platform: esp ? "esp32" : "rp2", version: "3.4.0; MicroPython in ProtoLab", exit: fn("exit", ([v]) => { throw new PyError(makeError(ERRORS.SystemExit, v === undefined ? [] : [v])); }) }),
    select: () => ({ POLLIN: 1, poll: fn("poll", () => new Module("poll", { register: fn("register", () => null), poll: fn("poll", ([ms], _n, vm) => {
      const m = vm as Machine, rx = hw.typed(), end = ms === undefined || int(ms) < 0 ? Infinity : m.time + int(ms) * 1000;
      m.waiting = (until) => { if (rx.length || m.time >= end) return rx.length ? 1 : 0; m.time = Math.min(until, end); }; m.answer = (v) => new List(v ? [new Tuple([stdin, 1])] : []); return null;
    }) })) }),
  };
}
const DHT11 = dhtClass("DHT11"), DHT22 = dhtClass("DHT22");
const ALIAS: Record<string, string> = { uselect: "select", usys: "sys", ugc: "gc" };
/** Things a Pico could do that ProtoLab can't. */
const ABSENT: Record<string, string> = { network: "Wi-Fi isn't part of this board", _thread: "ProtoLab runs one core only", rp2: "ProtoLab doesn't have the PIO blocks", neopixel: "ProtoLab doesn't have that light yet", asyncio: "ProtoLab doesn't have async code. A Timer or ticks_ms() can do several things at once", uasyncio: "ProtoLab doesn't have async code. A Timer or ticks_ms() can do several things at once", os: "There are no files on ProtoLab's board", RPi: "That library is for a Raspberry Pi computer. On a Pico, use: from machine import Pin", gpiozero: "That library is for a Raspberry Pi computer. On a Pico, use: from machine import Pin", board: "That library is CircuitPython's. ProtoLab's Pico runs MicroPython: from machine import Pin", digitalio: "That library is CircuitPython's. ProtoLab's Pico runs MicroPython: from machine import Pin" };

const ON_ESP: Record<string, string> = { network: "Wi-Fi isn't in ProtoLab yet. Everything on the pins works", bluetooth: "Bluetooth isn't in ProtoLab yet", socket: "Wi-Fi isn't in ProtoLab yet", urequests: "Wi-Fi isn't in ProtoLab yet", requests: "Wi-Fi isn't in ProtoLab yet", espnow: "ESP-NOW isn't in ProtoLab yet", esp32: "ProtoLab doesn't have the ESP32's sleep and memory tools yet", esp: "ProtoLab doesn't have the ESP32's sleep and memory tools yet", rp2: "That library is for the Raspberry Pi Pico" };

const names = new Map<string, string[]>();
let piNames: ReturnType<typeof piPython> | null = null;
/** What `from library import *` brings in. */
export function exportsOf(module: string, chip: Board["chip"] = "rp2040"): string[] {
  if (chip === "bcm2711") { if (!names.has("pi")) { names.set("pi", []); piNames = piPython(null as never, libraries(null as never, false)); } return piNames!.names(module); }
  if (!names.size) for (const c of ["rp2040", "esp32"]) { const all = libraries(null as never, c === "esp32"); for (const k in all) names.set(`${c} ${k}`, Object.keys(all[k]())); }
  return names.get(`${chip} ${ALIAS[module] ?? module}`) ?? [];
}

/** A board running this program. */
export function onBoard(program: Program, hw: BoardHardware, at: number): Machine {
  const esp = isEsp(hw), all = libraries(hw, esp), absent = esp ? { ...ABSENT, ...ON_ESP } : ABSENT;
  const print = fn("print", (args, named, vm) => {
    for (const k in named) if (k !== "sep" && k !== "end") raise("TypeError", "extra keyword arguments given", `print() has no input called "${k}". It has: sep, end.`);
    hw.print(args.map((a) => str(a, vm)).join(named.sep === undefined ? " " : String(named.sep)) + (named.end === undefined ? "\n" : String(named.end)));
    return null;
  });
  const input = fn("input", (args, _n, vm) => { need("input", args, 0, 1); if (args.length) hw.print(str(args[0], vm)); const m = vm as Machine, rx = hw.typed(); let text = ""; m.waiting = (until) => { const i = rx.findIndex((b) => b === 10 || b === 13); if (i < 0) { m.time = until; return; } text = new TextDecoder().decode(new Uint8Array(rx.splice(0, i))); rx.shift(); if (rx[0] === 10) rx.shift(); return 1; }; m.answer = () => text; return null; });
  if (hw.board.chip === "bcm2711") { const pi = piPython(hw, all); return new Machine(program, pi.module, at, { print, input }, { single: false, find: pi.find, ended: pi.ended }); }
  return new Machine(program, (name) => {
    const key = ALIAS[name] ?? name, items = Object.hasOwn(all, key) ? all[key]() : null;
    if (!items && Object.hasOwn(absent, name)) raise("ImportError", `no module named '${name}'`, `${absent[name]}.`);
    if (items && COPIED[key]) hw.report({ rule: "library-file", severity: "info", title: `${key} isn't built into ${aBoard(hw.board).toLowerCase().replace(hw.board.short.toLowerCase(), hw.board.short)}`, message: `It works here straight away. On a real one, first save ${COPIED[key]} onto the board. In Thonny: open the file, then File, Save as, ${esp ? "MicroPython device" : "Raspberry Pi Pico"}.` });
    return items && new Module(name, items);
  }, at, { print, input }, { single: true });
}
