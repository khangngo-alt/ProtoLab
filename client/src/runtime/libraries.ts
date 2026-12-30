import type { Scalar, Type } from "./cpp/parser";
import type { Hardware, Native } from "./natives";
import type { NecMessage } from "./nec";
import type { Value } from "./ops";

/** An object a library adds to the language. Running code holds a number that stands for it. */
export type LibraryType = "Servo" | "DHT" | "LiquidCrystal" | "LiquidCrystal_I2C" | "Adafruit_SSD1306" | "Adafruit_MPU6050" | "TwoWire" | "sensors_event_t" | "Stepper" | "IrReceiver";
export interface Library {
  /** What messages call it: "a Servo". */
  spoken: string;
  /** What goes in the brackets when one is created. Returns the object's number. Missing for the ones that come ready made. */
  create?: Native;
  /** The object is always the first argument. */
  methods: Record<string, Native>;
  /** Handles print(), println() and, for text, write(). */
  print?(hw: Hardware, id: number, text: string): void;
  /** Which arguments of which call are pins, for comparing the code with the wiring, and whether the board drives them. */
  pin?: { in: string; out: boolean; all?: boolean; /** How many arguments come before the pins. */ after?: number };
  /** Which argument of which call is the I2C address, and what it is when left out. */
  address?: { in: string; arg: number; or: number };
  /** Plain data rather than a thing, so it may be created inside a function. */
  data?: boolean;
  example: string;
}
const n = (v: Value) => v as number, opt = (v: Value | undefined, or: number) => (v === undefined ? or : n(v));
type Run = Native["run"];
const fn = (args: Type[], run: Run, ret: Scalar = "void", optional = 0, us = 5): Native => ({ args, run, ret, us, ...(optional && { optional }) });
const many = (k: number): Type[] => Array(k).fill("i16");

const lcd = (run: (d: ReturnType<Hardware["devices"]["lcdOf"]>, a: number[]) => void, args: Type[] = [], optional = 0) => fn(args, (h, [id, ...a]) => run(h.devices.lcdOf(n(id)), a as number[]), "void", optional);
const LCD: Record<string, Native> = {
  clear: lcd((d) => d.clear()), home: lcd((d) => d.home()), setCursor: lcd((d, [x, y]) => d.setCursor(x, y), ["u8", "u8"]),
  createChar: fn(["u8", { of: "u8", len: 8 }], (h, [id, slot, rows]) => h.devices.lcdOf(n(id)).createChar(n(slot), rows as number[])),
  write: fn(["u8"], (h, [id, b]) => { h.devices.lcdDraw(n(id)).print(String.fromCharCode(n(b))); return 1; }, "u8"),
  display: lcd((d) => d.show(4, true)), noDisplay: lcd((d) => d.show(4, false)), cursor: lcd((d) => d.show(2, true)), noCursor: lcd((d) => d.show(2, false)), blink: lcd((d) => d.show(1, true)), noBlink: lcd((d) => d.show(1, false)),
  scrollDisplayLeft: lcd((d) => d.scroll(false)), scrollDisplayRight: lcd((d) => d.scroll(true)), leftToRight: lcd((d) => d.flow(2, true)), rightToLeft: lcd((d) => d.flow(2, false)), autoscroll: lcd((d) => d.flow(1, true)), noAutoscroll: lcd((d) => d.flow(1, false)),
};
const lcdPrint: Library["print"] = (h, id, text) => h.devices.lcdDraw(id).print(text);
const draw = (run: (d: ReturnType<Hardware["devices"]["oledDraw"]>, a: number[]) => void, k: number, optional = 0) => fn(many(k), (h, [id, ...a]) => run(h.devices.oledDraw(n(id)), a as number[]), "void", optional, 30);

export const LIBRARY: Record<LibraryType, Library> = {
  Servo: {
    spoken: "a Servo", example: "Servo arm;", pin: { in: "attach", out: true }, create: fn([], (h) => h.servoNew()),
    methods: {
      attach: { args: ["i16", "i16", "i16"], optional: 2, ret: "u8", us: 10, run: (h, [s, pin, min, max]) => h.servoAttach(n(s), n(pin), opt(min, 544), opt(max, 2400)) },
      write: { args: ["i16"], ret: "void", us: 10, run: (h, [s, v]) => h.servoWrite(n(s), n(v)) },
      writeMicroseconds: { args: ["i16"], ret: "void", us: 10, run: (h, [s, us]) => h.servoPulse(n(s), n(us)) },
      read: { args: [], ret: "i16", us: 5, run: (h, [s]) => h.servoRead(n(s)) },
      attached: { args: [], ret: "bool", us: 2, run: (h, [s]) => h.servoAttached(n(s)) },
      detach: { args: [], ret: "void", us: 5, run: (h, [s]) => h.servoDetach(n(s)) },
      setPeriodHertz: { args: ["i16"], ret: "void", us: 2, run: () => {} }, // every hobby servo here wants the usual 50
    },
  },
  Stepper: {
    spoken: "a stepper motor", example: "Stepper motor(2048, 8, 10, 9, 11);", pin: { in: "create", out: true, all: true, after: 1 },
    create: fn(["i16", "u8", "u8", "u8", "u8"], (h, [steps, ...pins]) => h.stepperNew(n(steps), pins.map(n)), "void", 2),
    methods: { setSpeed: fn(["i32"], (h, [id, rpm]) => h.stepperSpeed(n(id), n(rpm))), step: fn(["i16"], (h, [id, k]) => h.stepperStep(n(id), n(k))) },
  },
  IrReceiver: {
    spoken: "the IR receiver", example: "IrReceiver.begin(2);", pin: { in: "begin", out: false },
    methods: {
      begin: fn(["u8", "u8", "u8"], (h, [, pin]) => h.irBegin(n(pin)), "void", 2), decode: fn([], (h) => (h.irDecode() ? 1 : 0), "bool"), resume: fn([], (h) => h.irResume()),
      start: fn([], () => {}), stop: fn([], () => {}), isIdle: fn([], () => 1, "bool"),
    },
  },
  DHT: {
    spoken: "a DHT sensor", example: "DHT dht(2, DHT11);", pin: { in: "create", out: false },
    create: { args: ["u8", "u8", "u8"], optional: 1, ret: "void", run: (h, [pin, type]) => h.dhtNew(n(pin), n(type)) },
    methods: {
      begin: { args: ["u8"], optional: 1, ret: "void", us: 10, run: (h, [d]) => h.dhtBegin(n(d)) },
      readTemperature: { args: ["bool", "bool"], optional: 2, ret: "float", us: 20, run: (h, [d, fahrenheit]) => { const c = h.dhtRead(n(d), "temp"); return fahrenheit ? c * 1.8 + 32 : c; } },
      readHumidity: { args: ["bool"], optional: 1, ret: "float", us: 20, run: (h, [d]) => h.dhtRead(n(d), "humid") },
    },
  },
  LiquidCrystal: {
    spoken: "an LCD screen", example: "LiquidCrystal lcd(12, 11, 5, 4, 3, 2);", pin: { in: "create", out: true, all: true }, print: lcdPrint,
    // Seven pins means RW is second.
    create: fn(Array(7).fill("u8"), (h, a) => { const p = a as number[]; return p.length === 7 ? h.devices.lcdNew(p[0], p[1], p[2], p.slice(3)) : h.devices.lcdNew(p[0], null, p[1], p.slice(2)); }, "void", 1),
    methods: { begin: lcd((d, [, rows]) => d.begin(rows ?? 1), ["u8", "u8", "u8"], 2), ...LCD },
  },
  LiquidCrystal_I2C: {
    spoken: "an LCD screen", example: "LiquidCrystal_I2C lcd(0x27, 16, 2);", address: { in: "create", arg: 0, or: 0x27 }, print: lcdPrint,
    create: fn(["u8", "u8", "u8"], (h, [at, , rows]) => h.devices.lcdI2cNew(n(at), n(rows))),
    methods: { init: lcd((d) => d.begin()), begin: lcd((d) => d.begin(), ["u8", "u8", "u8"], 3), backlight: lcd((d) => d.lamp!(true)), noBacklight: lcd((d) => d.lamp!(false)), setBacklight: lcd((d, [on]) => d.lamp!(!!on), ["u8"]), ...LCD },
  },
  Adafruit_SSD1306: {
    spoken: "an OLED screen", example: "Adafruit_SSD1306 display(128, 64, &Wire, -1);", address: { in: "begin", arg: 1, or: 0x3d },
    create: fn(["u8", "u8", "TwoWire", "i8", "u32", "u32"], (h, [w, high]) => h.devices.oledNew(n(w), n(high)), "void", 3),
    print: (h, id, text) => h.devices.oledDraw(id).print(text),
    methods: {
      begin: fn(["u8", "u8", "bool", "bool"], (h, [id, , at]) => h.devices.oledBegin(n(id), opt(at, 0)), "bool", 4), display: fn([], (h, [id]) => void h.devices.oledShow(n(id))),
      clearDisplay: draw((d) => d.bits?.fill(0), 0), fillScreen: draw((d, [c]) => d.fill(0, 0, d.w, d.h, c), 1), invertDisplay: fn(["bool"], (h, [id, on]) => h.devices.oledInvert(n(id), !!on)),
      setCursor: draw((d, [x, y]) => d.setCursor(x, y), 2), setTextSize: draw((d, [k]) => d.textSize(k), 1), setTextColor: draw((d, [c, b]) => d.textColor(c, b), 2, 1), setTextWrap: fn(["bool"], (h, [id, on]) => h.devices.oledOf(n(id)).wrap(!!on)), cp437: fn(["bool"], () => {}, "void", 1),
      write: fn(["u8"], (h, [id, b]) => { h.devices.oledDraw(n(id)).print(String.fromCharCode(n(b))); return 1; }, "u8"),
      drawPixel: draw((d, [x, y, c]) => d.pixel(x, y, c), 3), drawLine: draw((d, [a, b, x, y, c]) => d.line(a, b, x, y, c), 5), drawFastHLine: draw((d, [x, y, w, c]) => d.fill(x, y, w, 1, c), 4), drawFastVLine: draw((d, [x, y, k, c]) => d.fill(x, y, 1, k, c), 4),
      drawRect: draw((d, [x, y, w, k, c]) => d.rect(x, y, w, k, c), 5), fillRect: draw((d, [x, y, w, k, c]) => d.fill(x, y, w, k, c), 5), drawRoundRect: draw((d, [x, y, w, k, r, c]) => d.round(x, y, w, k, r, c, false), 6), fillRoundRect: draw((d, [x, y, w, k, r, c]) => d.round(x, y, w, k, r, c, true), 6),
      drawCircle: draw((d, [x, y, r, c]) => d.circle(x, y, r, c, false), 4), fillCircle: draw((d, [x, y, r, c]) => d.circle(x, y, r, c, true), 4), drawTriangle: draw((d, a) => d.triangle(a, a[6], false), 7), fillTriangle: draw((d, a) => d.triangle(a, a[6], true), 7),
      drawBitmap: fn(["i16", "i16", { of: "u8", len: null }, "i16", "i16", "i16"], (h, [id, x, y, map, w, k, c]) => h.devices.oledDraw(n(id)).bitmap(n(x), n(y), map as number[], n(w), n(k), n(c)), "void", 0, 200),
      width: fn([], (h, [id]) => h.devices.oledOf(n(id)).w, "i16"), height: fn([], (h, [id]) => h.devices.oledOf(n(id)).h, "i16"), getCursorX: fn([], (h, [id]) => h.devices.oledOf(n(id)).cursor.x, "i16"), getCursorY: fn([], (h, [id]) => h.devices.oledOf(n(id)).cursor.y, "i16"),
    },
  },
  Adafruit_MPU6050: {
    spoken: "a tilt sensor", example: "Adafruit_MPU6050 mpu;", address: { in: "begin", arg: 0, or: 0x68 }, create: fn([], (h) => h.devices.tiltNew()),
    methods: {
      begin: fn(["u8", "TwoWire", "i32"], (h, [id, at]) => h.devices.tiltBegin(n(id), opt(at, 0x68)), "bool", 3),
      getEvent: fn(["sensors_event_t", "sensors_event_t", "sensors_event_t"], (h, [id, a, g, t]) => { const r = h.devices.tiltRead(n(id)), put = (to: Value, v: number[]) => v.forEach((x, i) => { (to as Value[])[i] = Math.fround(x); }); put(a, r.a); put(g, r.w); put(t, [r.temp, 0, 0]); return 1; }, "bool"),
      setAccelerometerRange: fn(["u8"], (h, [id, v]) => { h.devices.tiltRange(n(id), "g", n(v)); }), getAccelerometerRange: fn([], (h, [id]) => h.devices.tiltRange(n(id), "g"), "i16"),
      setGyroRange: fn(["u8"], (h, [id, v]) => { h.devices.tiltRange(n(id), "spin", n(v)); }), getGyroRange: fn([], (h, [id]) => h.devices.tiltRange(n(id), "spin"), "i16"), setFilterBandwidth: fn(["u8"], () => {}),
    },
  },
  TwoWire: {
    spoken: "the I2C wires", example: "Wire.begin();", address: { in: "beginTransmission", arg: 0, or: 0 },
    methods: {
      begin: fn(["u8", "u8"], (h, [, sda, scl]) => h.devices.wireBegin(sda === undefined ? undefined : [n(sda), n(scl)]), "void", 2), setClock: fn(["u32"], () => {}), end: fn([], () => {}), beginTransmission: fn(["u8"], (h, [, a]) => h.devices.wireTo(n(a))), write: fn(["u8"], (h, [, b]) => h.devices.wireWrite(n(b)), "u8"),
      endTransmission: fn(["bool"], (h) => h.devices.wireEnd(), "u8", 1), requestFrom: fn(["u8", "u8", "bool"], (h, [, a, k]) => h.devices.wireRequest(n(a), n(k)), "u8", 1), available: fn([], (h) => h.devices.wireAvailable(), "i16"), read: fn([], (h) => h.devices.wireRead(), "i16"),
    },
  },
  sensors_event_t: { spoken: "a sensor reading", example: "sensors_event_t a, g, temp;", methods: {}, data: true },
};
/** The values inside a sensor reading, and where each one sits. */
export const READING: Record<string, number> = { "acceleration.x": 0, "acceleration.y": 1, "acceleration.z": 2, "gyro.x": 0, "gyro.y": 1, "gyro.z": 2, temperature: 0 };

/** What a message from the remote holds, as `IrReceiver.decodedIRData.command` and so on. */
export const IR_DATA: Record<string, { t: Scalar; of(m: NecMessage | null): number }> = {
  command: { t: "u16", of: (m) => m?.command ?? 0 }, address: { t: "u16", of: (m) => m?.address ?? 0 }, decodedRawData: { t: "u32", of: (m) => (m?.again ? 0 : m?.raw ?? 0) },
  protocol: { t: "u8", of: (m) => (m ? 8 : 0) }, flags: { t: "u8", of: (m) => (m?.again ? 1 : 0) }, numberOfBits: { t: "u16", of: (m) => (m && !m.again ? 32 : 0) },
};
const IR_CONSTANTS = { NEC: 8, UNKNOWN: 0, ENABLE_LED_FEEDBACK: 1, DISABLE_LED_FEEDBACK: 0, IRDATA_FLAGS_IS_REPEAT: 1 };
const numbered = (names: string[], from = 0) => Object.fromEntries(names.map((x, i) => [x, i + from]));
/** The files a sketch can include, the types each one brings and its fixed values. */
export const HEADERS: Record<string, { types: LibraryType[]; constants?: Record<string, number>; /** Uses the I2C wires, so it brings Wire along. */ i2c?: boolean }> = {
  "Servo.h": { types: ["Servo"] }, "ESP32Servo.h": { types: ["Servo"] },
  "Stepper.h": { types: ["Stepper"] },
  "IRremote.hpp": { types: ["IrReceiver"], constants: IR_CONSTANTS }, "IRremote.h": { types: ["IrReceiver"], constants: IR_CONSTANTS },
  "DHT.h": { types: ["DHT"], constants: { DHT11: 11, DHT12: 12, DHT21: 21, DHT22: 22, AM2301: 21, AM2302: 22 } },
  "LiquidCrystal.h": { types: ["LiquidCrystal"] },
  "LiquidCrystal_I2C.h": { types: ["LiquidCrystal_I2C"], i2c: true },
  "Adafruit_SSD1306.h": { types: ["Adafruit_SSD1306"], i2c: true, constants: { SSD1306_BLACK: 0, SSD1306_WHITE: 1, SSD1306_INVERSE: 2, BLACK: 0, WHITE: 1, INVERSE: 2, SSD1306_EXTERNALVCC: 1, SSD1306_SWITCHCAPVCC: 2 } },
  "Adafruit_MPU6050.h": { types: ["Adafruit_MPU6050", "sensors_event_t"], i2c: true, constants: {
    ...numbered(["MPU6050_RANGE_2_G", "MPU6050_RANGE_4_G", "MPU6050_RANGE_8_G", "MPU6050_RANGE_16_G"]), ...numbered(["MPU6050_RANGE_250_DEG", "MPU6050_RANGE_500_DEG", "MPU6050_RANGE_1000_DEG", "MPU6050_RANGE_2000_DEG"]),
    ...numbered(["MPU6050_BAND_260_HZ", "MPU6050_BAND_184_HZ", "MPU6050_BAND_94_HZ", "MPU6050_BAND_44_HZ", "MPU6050_BAND_21_HZ", "MPU6050_BAND_10_HZ", "MPU6050_BAND_5_HZ"]),
  } },
  "Wire.h": { types: ["TwoWire"], i2c: true },
  // These only support the others.
  "Adafruit_GFX.h": { types: [] }, "Adafruit_Sensor.h": { types: ["sensors_event_t"] }, "SPI.h": { types: [] },
};
export const libraryOf = (t: unknown): Library | undefined => (typeof t === "string" && Object.hasOwn(LIBRARY, t) ? LIBRARY[t as LibraryType] : undefined);
/** What to say when a sketch uses a library's type without including it. */
export function missingInclude(name: string, headers: string[]): string | undefined {
  const file = headers.find((f) => (HEADERS[f].types as string[]).includes(name));
  return file && `${name} comes from a library. Add #include <${file}> as the first line of your sketch.`;
}
export const isLibraryType = (t: Scalar): t is LibraryType => Object.hasOwn(LIBRARY, t);
