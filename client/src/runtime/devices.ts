import type { Part } from "@protolab/shared";
import type { Finding } from "../circuit/rules";
import { CONTRAST } from "../parts/screens";
import { CodeError } from "./errors";
import { LcdChip, LcdDriver, type LcdView } from "./lcd";
import { i2cSlots, type Recorder } from "./signals";
import { OledChip, OledDriver, OLED_H, OLED_W, type OledView } from "./oled";

export type ScreenView = LcdView | OledView;
/** What the screens and I2C parts need to know about the circuit around them. */
export interface Bench {
  parts(): Part[];
  board: string;
  /** Whether a part has its supply and shares the board's GND. */
  powered(part: string): boolean;
  /** Whether this leg and that pin (or a second leg) are on the same piece of metal. */
  joined(part: string, leg: string, to: { pin: number } | { leg: string }): boolean;
  /** Volts on a leg, measured from the part's own GND leg. */
  volts(part: string, leg: string, gnd: string): number;
  /** The board's usual SDA and SCL pins, and the voltage an I2C wire needs to count as high. */
  bus: [sda: number, scl: number]; high: number;
  /** What the code is written in, for messages. */
  python: boolean;
  /** Whether too much voltage has ruined this pin. */
  dead(pin: number): boolean;
  nameOf(pin: number): string;
  /** Volts on one of the board's own pins. */
  pinVolts(pin: number): number;
  /** Light from a part's backlight, 0 to 1. */
  glow(part: string): number;
  act(part: string): Record<string, number | boolean> | undefined;
  /** Makes the sketch wait, as it does while bytes go out. */
  wait(us: number): void;
  now(): number;
  /** For the logic analyzer: called with the moment the next byte would leave on this pin. Not called when nobody is recording. */
  bits(pin: number, make: (rec: Recorder, name: string, at: number) => void): void;
  output(pin: number): void;
  release(pin: number): void;
  report(f: Omit<Finding, "wires" | "parts"> & { parts?: string[] }): void;
}
const BIT_US = 10, FAST_US = 2.5, G = 9.81;
/** What the OLED library says first: size, voltage, direction, contrast, on. */
const OLED_SETUP = [0, 0xae, 0xd5, 0x80, 0xa8, 0x3f, 0xd3, 0, 0x40, 0x8d, 0x14, 0x20, 0, 0xa1, 0xc8, 0xda, 0x12, 0x81, 0xcf, 0xd9, 0xf1, 0xdb, 0x40, 0xa4, 0xa6, 0x2e, 0xaf];
/** An unsent drawing this old means display() was forgotten. */
const FORGOT_US = 1_500_000;
export const addressOf = (p: Part, joined: Bench["joined"]): number => (p.type === "mpu6050" ? (joined(p.id, "AD0", { leg: "VCC" }) ? 0x69 : 0x68) : Number(p.props.address));

/** The tilt sensor's chip. */
class TiltChip {
  awake = false; pointer = 0;
  /** Full scale: ±2, 4, 8 or 16 g, and ±250 to 2000 degrees a second. */
  g = 0; spin = 0;
  last = { x: 0, y: 0 }; rate = { x: 0, y: 0 };
}
const clip = (v: number, most: number) => Math.max(-most, Math.min(most, v));

type Bus = [sda: number, scl: number];
/** Every screen and I2C part on the bench, and the library objects a sketch uses to reach them. */
export class Devices {
  /** Where a driver's messages go, when the code chose the wires itself. */
  private readonly routes = new WeakMap<object, { bus: Bus; bit: number }>();
  private readonly lcds = new Map<string, LcdChip>();
  private readonly oleds = new Map<string, OledChip>();
  private readonly tilts = new Map<string, TiltChip>();
  /** What the sketch has created, in order. Forgotten when the board restarts. */
  private made: (LcdDriver | OledDriver | { address: number | null })[] = [];
  private wire = { on: false, to: 0, out: [] as number[], in: [] as number[] };
  /** The pins that carry I2C now. */
  private bus: [sda: number, scl: number];
  constructor(private readonly bench: Bench) { this.bus = bench.bus; }

  /** The board has lost power, and so has everything it feeds. */
  restart() { this.bus = this.bench.bus; this.made = []; this.wire = { on: false, to: 0, out: [], in: [] }; this.lcds.clear(); this.oleds.clear(); this.tilts.clear(); }
  /** Keeps up with the bench: parts that appear, leave, lose power or are being tilted. */
  tick(span: number) {
    const parts = this.bench.parts(), live = new Set<string>();
    for (const p of parts) if (["lcd-i2c", "lcd-1602", "oled", "mpu6050"].includes(p.type) && this.bench.powered(p.id)) {
      live.add(p.id);
      if (p.type !== "mpu6050") continue;
      const t = this.tilt(p.id), now = this.angles(p.id);
      t.rate = { x: ((now.x - t.last.x) * 1e6) / span, y: ((now.y - t.last.y) * 1e6) / span }; t.last = now;
    }
    for (const m of [this.lcds, this.oleds, this.tilts]) for (const id of m.keys()) if (!live.has(id)) m.delete(id);
    for (const d of this.made) if (d instanceof OledDriver && d.unsent !== null && this.bench.now() - d.unsent > FORGOT_US) {
      d.unsent = null;
      this.bench.report({ rule: "oled-not-sent", severity: "warning", parts: parts.filter((p) => p.type === "oled").map((p) => p.id), title: "Your drawing never reached the screen", message: `The library draws into the board's memory first, so the screen doesn't flicker. Call ${this.bench.python ? "oled.show()" : "display.display()"} when the picture is finished, and it appears all at once.` });
    }
  }
  views(): Record<string, ScreenView> {
    const out: Record<string, ScreenView> = {};
    for (const p of this.bench.parts()) {
      if (p.type === "oled" && this.bench.powered(p.id)) out[p.id] = this.oled(p.id).view();
      if (p.type !== "lcd-i2c" && p.type !== "lcd-1602") continue;
      const on = this.bench.powered(p.id), chip = on ? this.lcd(p.id) : new LcdChip(), c = this.contrast(p);
      const light = p.type === "lcd-1602" ? this.bench.glow(p.id) : on && chip.lamp ? 1 : 0;
      if (on || light) out[p.id] = chip.view(on ? Math.min(1, Math.max(0, (c - 0.15) / 0.3)) : 0, on && c > CONTRAST.strong, light);
    }
    return out;
  }
  private contrast(p: Part): number { return p.type === "lcd-i2c" ? Number(p.props.contrast ?? CONTRAST.start) : Math.min(1, Math.max(0, 1 - this.bench.volts(p.id, "V0", "VSS") * 0.47)); }
  private lcd(id: string) { return this.lcds.get(id) ?? this.lcds.set(id, new LcdChip()).get(id)!; }
  private oled(id: string) { return this.oleds.get(id) ?? this.oleds.set(id, new OledChip()).get(id)!; }
  private tilt(id: string) { return this.tilts.get(id) ?? this.tilts.set(id, Object.assign(new TiltChip(), { last: this.angles(id) })).get(id)!; }
  private angles(id: string) { const a = this.bench.act(id); return { x: (Number(a?.tiltX ?? 0) * Math.PI) / 180, y: (Number(a?.tiltY ?? 0) * Math.PI) / 180 }; }

  // ---- the I2C wires ----
  private startWire(bus = this.bus) { this.bus = bus; this.wire.on = true; for (const pin of bus) this.bench.release(pin); }
  /** Both wires have to rest high. Something pulling one down silences every part on them. */
  private busFree() { return this.bus.every((pin) => !this.bench.dead(pin) && this.bench.pinVolts(pin) > this.bench.high); }
  /** The parts that answer to an address. */
  private at(address: number): Part[] {
    const [sda, scl] = this.bus;
    if (!this.wire.on || !this.busFree()) return [];
    return this.bench.parts().filter((p) => ["lcd-i2c", "oled", "mpu6050"].includes(p.type) && this.bench.joined(p.id, "SDA", { pin: sda }) && this.bench.joined(p.id, "SCL", { pin: scl })
      && addressOf(p, this.bench.joined) === address && this.bench.powered(p.id));
  }
  /** One message on the two wires, and the time it takes. Without an answer to its address, the board gives up after one byte. */
  private message(address: number, bytes: number[], heard: boolean, read = false, bit = BIT_US): number {
    const all = [(address << 1) | (read ? 1 : 0), ...(heard ? bytes : [])], us = i2cSlots(all.length) * bit;
    if (this.wire.on && this.busFree()) for (const [pin, line, mate] of [[this.bus[0], "sda", this.bus[1]], [this.bus[1], "scl", this.bus[0]]] as const) this.bench.bits(pin, (rec, name, t) => rec.put(name, { t, k: "i2c", end: t + us, bit, bytes: all, line, mate: this.bench.nameOf(mate), heard }));
    return us;
  }
  private send(address: number, bytes: number[], heard: boolean, read = false, bit = BIT_US) { this.bench.wait(this.message(address, bytes, heard, read, bit)); }
  // ---- I2C on wires the code chose, for Python ----
  open(bus: Bus) { this.startWire(bus); }
  private route(d: object) { const r = this.routes.get(d); if (r) { this.bus = r.bus; this.wire.on = true; } return r; }
  /** Sends bytes to an address. False when nothing answers. */
  put(bus: Bus, address: number, bytes: number[], bit: number): boolean {
    this.bus = bus; this.wire.on = true;
    const heard = this.at(address);
    this.send(address, bytes, heard.length > 0, false, bit);
    for (const p of heard) if (p.type === "mpu6050") this.write(p.id, bytes);
    return heard.length > 0;
  }
  /** Reads bytes from an address, or null when nothing answers. */
  get(bus: Bus, address: number, count: number, bit: number): number[] | null {
    this.bus = bus; this.wire.on = true;
    const heard = this.at(address)[0], bytes = heard ? Array.from({ length: count }, () => (heard.type === "mpu6050" ? this.register(heard.id) : 255)) : [];
    this.send(address, bytes, !!heard, true, bit);
    return heard ? bytes : null;
  }
  /** Which addresses answer. Null when something holds a wire down. */
  scan(bus: Bus, bit: number): number[] | null {
    this.bus = bus; this.wire.on = true;
    if (!this.busFree()) return null;
    const out: number[] = [];
    for (let a = 8; a < 120; a++) { const heard = this.at(a).length > 0; this.send(a, [], heard, false, bit); if (heard) out.push(a); }
    return out;
  }
  /** A graphic screen on those wires. Null when it doesn't answer. */
  oledOpen(bus: Bus, address: number, w: number, h: number, bit: number): number | null {
    const id = this.oledNew(w, h), d = this.oledOf(id);
    this.routes.set(d, { bus, bit }); (d as OledDriver & { address?: number }).address = address;
    d.bits = new Uint8Array((w * h) / 8);
    this.route(d);
    const heard = this.targets(d);
    this.send(address, OLED_SETUP, heard.length > 0, false, bit);
    if (!heard.length) return null;
    for (const p of heard) this.oled(p.id).on = true;
    return this.oledShow(id) ? id : null;
  }
  oledLight(id: number, on: boolean) { for (const p of this.targets(this.oledOf(id))) this.oled(p.id).on = on; }
  /** A character screen on those wires. Null when it doesn't answer. */
  lcdOpen(bus: Bus, address: number, rows: number, bit: number): number | null {
    this.bus = bus; this.wire.on = true;
    if (!this.at(address).some((p) => p.type === "lcd-i2c")) { this.send(address, [0], false, false, bit); return null; }
    const id = this.lcdI2cNew(address, rows, { bus, bit }), d = this.lcdOf(id);
    d.begin(rows); d.lamp!(true);
    return id;
  }
  /** Whether a screen opened this way still answers. */
  answers(id: number) { const d = this.made[id]; this.route(d); return this.at((d as { address?: number }).address ?? -1).length > 0; }

  readonly wireBegin = (bus?: [sda: number, scl: number]) => this.startWire(bus);
  readonly wireTo = (address: number) => { this.wire.to = address & 127; this.wire.out = []; };
  readonly wireWrite = (b: number) => { this.wire.out.push(b & 255); return 1; };
  wireEnd(): number {
    const { to, out } = this.wire;
    this.needWire();
    const heard = this.at(to);
    this.send(to, out, heard.length > 0);
    for (const p of heard) if (p.type === "mpu6050") this.write(p.id, out);
    this.wire.out = [];
    return heard.length ? 0 : 2;
  }
  /** Bytes sent to the tilt sensor: where to point, then what to put there. */
  private write(id: string, bytes: number[]) {
    if (!bytes.length) return;
    const t = this.tilt(id); t.pointer = bytes[0];
    for (const b of bytes.slice(1)) { if (t.pointer === 0x6b) t.awake = !(b & 0x40); if (t.pointer === 0x1b) t.spin = (b >> 3) & 3; if (t.pointer === 0x1c) t.g = (b >> 3) & 3; t.pointer++; }
  }
  wireRequest(address: number, count: number): number {
    this.needWire();
    const n = Math.min(32, count), tilt = this.at(address & 127).find((p) => p.type === "mpu6050");
    this.wire.in = tilt ? Array.from({ length: n }, () => this.register(tilt.id)) : [];
    this.send(address & 127, this.wire.in, !!tilt, true);
    return this.wire.in.length;
  }
  readonly wireAvailable = () => this.wire.in.length;
  readonly wireRead = () => this.wire.in.shift() ?? -1;
  private needWire() { if (!this.wire.on) this.bench.report({ rule: "wire-not-started", severity: "warning", title: "I2C was never started", message: "The sketch talks to the I2C wires but never calls Wire.begin(), so nothing is sent. Add it inside setup()." }); }
  private register(id: string): number {
    const t = this.tilt(id), r = t.pointer++, v = this.motion(id);
    if (r === 0x75) return 0x68;
    if (r === 0x6b) return t.awake ? 0 : 0x40;
    if (r < 0x3b || r > 0x48 || !t.awake) return 0;
    const raw = [...v.a.map((x) => (x / G) * (16384 >> t.g)), (v.temp - 36.53) * 340, ...v.w.map((x) => ((x * 180) / Math.PI) * (131 / 2 ** t.spin))][(r - 0x3b) >> 1], n = Math.round(clip(raw, 32767)) & 0xffff;
    return (r - 0x3b) % 2 ? n & 255 : n >> 8;
  }
  /** m/s², radians a second and degrees C. Flat on the table, gravity is all on z. */
  private motion(id: string) {
    const t = this.tilt(id), { x, y } = this.angles(id), most = 2 * 2 ** t.g * G, fast = ((250 * 2 ** t.spin) * Math.PI) / 180;
    return { a: [G * Math.sin(x), G * Math.sin(y) * Math.cos(x), G * Math.cos(x) * Math.cos(y)].map((v) => clip(v, most)), w: [t.rate.y, t.rate.x, 0].map((v) => clip(v, fast)), temp: 24 };
  }

  // ---- what the libraries make ----
  private add<T extends LcdDriver | OledDriver | { address: number | null }>(d: T): number { return this.made.push(d) - 1; }
  readonly lcdOf = (id: number) => this.made[id] as LcdDriver;
  /** The driver for a call that puts something on the screen, which needs it to have been started. */
  readonly lcdDraw = (id: number) => {
    const d = this.lcdOf(id);
    if (!d.started) this.bench.report({ rule: "not-begun", severity: "warning", parts: this.bench.parts().filter((p) => p.type === (d.lamp ? "lcd-i2c" : "lcd-1602")).map((p) => p.id), title: "The LCD was never started", message: d.lamp ? "The sketch prints before calling lcd.init(), so the screen doesn't know how to read what it is sent. Put lcd.init() and lcd.backlight() in setup(), above the printing." : "The sketch prints before calling lcd.begin(16, 2), so the screen doesn't know how to read what it is sent. Put that line in setup(), above the printing." });
    return d;
  };
  readonly oledOf = (id: number) => this.made[id] as OledDriver;

  lcdI2cNew(address: number, rows: number, route?: { bus: Bus; bit: number }): number {
    const chips = () => this.at(address).filter((p) => p.type === "lcd-i2c").map((p) => this.lcd(p.id));
    // The small board on its back passes on four data lines, the light, E and RS. Half a letter takes three messages, because E has to go up and down.
    let lamp = 0;
    const d: LcdDriver = new LcdDriver((b, data) => {
      if (route) this.route(d);
      const c = chips();
      for (const half of [b & 0xf0, (b << 4) & 0xf0]) { for (const e of [0, 4, 0]) this.send(address, [half | lamp | e | (data ? 1 : 0)], c.length > 0, false, route?.bit); this.bench.wait(50); }
      for (const x of c) if (data) x.data(b); else x.command(b);
    }, (us) => this.bench.wait(us), rows, (on) => { lamp = on ? 8 : 0; if (route) this.route(d); this.send(address, [lamp], chips().length > 0, false, route?.bit); for (const c of chips()) c.lamp = on; });
    if (route) { this.routes.set(d, route); return this.add(Object.assign(d, { address })); }
    const begin = d.begin.bind(d);
    d.begin = (n) => { this.startWire(); begin(n); };
    return this.add(d);
  }
  /** `rw` is null when the sketch leaves that pin to the wiring. */
  lcdNew(rs: number, rw: number | null, e: number, data: number[]): number {
    let set = false;
    const claim = () => { if (!set) { set = true; for (const p of [rs, e, ...data, ...(rw === null ? [] : [rw])]) this.bench.output(p); } };
    const d = new LcdDriver((b, letter) => {
      claim();
      const put = (pin: number, turns: [number, 0 | 1][]) => this.bench.bits(pin, (rec, name, at) => { for (const [t, v] of turns) rec.put(name, { t: at + t, k: "level", v }); rec.own(name, at + 239, turns.at(-1)![1]); });
      // Four bits, then E up and down to say "now", then the other four.
      put(rs, [[0, letter ? 1 : 0]]); put(e, [[20, 1], [22, 0], [140, 1], [142, 0]]);
      data.forEach((pin, n) => put(pin, [[4, ((b >> (n + 4)) & 1) as 0 | 1], [124, ((b >> n) & 1) as 0 | 1]]));
      this.bench.wait(240);
      for (const p of this.bench.parts()) {
        if (p.type !== "lcd-1602" || !this.bench.joined(p.id, "E", { pin: e }) || !this.bench.powered(p.id) || this.bench.volts(p.id, "RW", "VSS") > 1.5) continue;
        // Each data leg carries whichever bit the code sends on the pin it is wired to.
        const bits = [4, 5, 6, 7].map((n) => data.findIndex((pin) => this.bench.joined(p.id, `D${n}`, { pin }))), half = (v: number) => bits.reduce((sum, from, to) => sum | (from >= 0 && (v >> from) & 1 ? 1 << to : 0), 0);
        const chip = this.lcd(p.id), got = (half(b >> 4) << 4) | half(b & 15), isLetter = this.bench.joined(p.id, "RS", { pin: rs }) ? letter : this.bench.volts(p.id, "RS", "VSS") > 2.5;
        // Crossed data wires spoil the set-up message, so the screen never leaves its boxes.
        if (!isLetter && b >> 5 === 1 && half(2) !== 2) continue;
        if (isLetter) { if (chip.ready) chip.data(got); } else chip.command(got);
      }
    }, (us) => this.bench.wait(us), 1);
    return this.add(d);
  }
  oledNew(w: number, h: number): number {
    if (w !== OLED_W || (h !== OLED_H && h !== 32)) throw new CodeError(`This screen is 128 dots wide and 64 high, so create it with 128, 64. You have ${w}, ${h}.`, 0);
    return this.add(new OledDriver(w, h));
  }
  oledBegin(id: number, address: number): number {
    const d = this.oledOf(id);
    // The real library shows its maker's logo here. We start with an empty picture.
    this.startWire(); d.bits = new Uint8Array((d.w * d.h) / 8);
    const to = (d as OledDriver & { address?: number }).address = address || (d.h === 32 ? 0x3c : 0x3d), us = this.message(to, OLED_SETUP, this.targets(d).length > 0, false, FAST_US);
    this.bench.wait(us); this.bench.wait(5000 - us);
    for (const p of this.targets(d)) this.oled(p.id).on = true;
    // Like the real library, this only fails when memory runs out. A missing screen goes unnoticed.
    return 1;
  }
  private targets(d: OledDriver) { this.route(d); return this.at((d as OledDriver & { address?: number }).address ?? -1).filter((p) => p.type === "oled"); }
  oledDraw(id: number): OledDriver {
    const d = this.oledOf(id);
    if (!d.bits) this.bench.report({ rule: "not-begun", severity: "warning", parts: this.bench.parts().filter((p) => p.type === "oled").map((p) => p.id), title: "The OLED screen was never started", message: "The sketch draws before calling display.begin(SSD1306_SWITCHCAPVCC, 0x3C), so there is nowhere to draw. Put that line in setup(), above the drawing." });
    else d.unsent ??= this.bench.now();
    return d;
  }
  /** Sends the picture. False when the screen doesn't answer. */
  oledShow(id: number): boolean {
    const d = this.oledDraw(id);
    d.unsent = null;
    if (!d.bits) return false;
    const route = this.route(d), bit = route?.bit ?? FAST_US;
    const heard = this.targets(d);
    // Which part of the screen comes first, then the picture, as many bytes at a time as the Wire library can hold.
    const parts = [[0, 0x22, 0, 0xff, 0x21, 0], [0, d.w - 1]], to = (d as OledDriver & { address?: number }).address ?? 0;
    for (let i = 0; i < d.bits.length; i += 31) parts.push([0x40, ...d.bits.subarray(i, i + 31)]);
    let left = heard.length ? (25_000 * bit) / FAST_US : 3000;
    for (const p of parts) { const us = this.message(to, p, heard.length > 0, false, bit); this.bench.wait(us); left -= us; }
    this.bench.wait(Math.max(0, left));
    for (const p of heard) { const c = this.oled(p.id), bits = new Uint8Array(1024); bits.set(d.bits); if (c.on) c.bits = bits; }
    return heard.length > 0;
  }
  oledInvert(id: number, on: boolean) { for (const p of this.targets(this.oledOf(id))) this.oled(p.id).inverted = on; }

  tiltNew(): number { return this.add({ address: null }); }
  private tiltAt(id: number) { const { address } = this.made[id] as { address: number | null }; return address === null ? undefined : this.at(address).find((p) => p.type === "mpu6050"); }
  tiltBegin(id: number, address: number): number {
    this.startWire();
    (this.made[id] as { address: number }).address = address;
    const p = this.tiltAt(id);
    // It asks the chip who it is, then wakes it up.
    this.send(address, [0x75], !!p);
    if (!p) return 0;
    this.send(address, [0x68], true, true); this.send(address, [0x6b, 0], true);
    this.bench.wait(100_000);
    Object.assign(this.tilt(p.id), { awake: true, g: 0, spin: 1 });
    return 1;
  }
  tiltRange(id: number, what: "g" | "spin", v?: number): number { const p = this.tiltAt(id), t = p && this.tilt(p.id); if (t && v !== undefined) t[what] = v & 3; return t?.[what] ?? 0; }
  /** Acceleration, rotation and temperature, as the library hands them over. */
  tiltRead(id: number): { a: number[]; w: number[]; temp: number } {
    if ((this.made[id] as { address: number | null }).address === null) this.bench.report({ rule: "not-begun", severity: "warning", parts: this.bench.parts().filter((p) => p.type === "mpu6050").map((p) => p.id), title: "The tilt sensor was never started", message: "The sensor sleeps until the sketch wakes it with mpu.begin(). Put that line in setup(), or every reading is 0." });
    const p = this.tiltAt(id);
    const { address } = this.made[id] as { address: number | null };
    this.send(address ?? 0x68, [0x3b], !!p);
    if (p) { const t = this.tilt(p.id), was = t.pointer; t.pointer = 0x3b; this.send(address!, Array.from({ length: 14 }, () => this.register(p.id)), true, true); t.pointer = was; }
    return p && this.tilt(p.id).awake ? this.motion(p.id) : { a: [0, 0, 0], w: [0, 0, 0], temp: 0 };
  }
}
