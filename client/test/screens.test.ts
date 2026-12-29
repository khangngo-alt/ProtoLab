import { describe, expect, test } from "vitest";
import { compile } from "../src/runtime/cpp/compile";
import type { LcdView } from "../src/runtime/lcd";
import { OledDriver, type OledView } from "../src/runtime/oled";
import { Simulation } from "../src/runtime/simulation";
import { doc, part, wire } from "./fixtures";

type Props = Record<string, string | number>;
const i2c = (type: string, id = "x", props: Props = {}, n = 0) => ({ p: part(id, type, 60 + n * 40, 0, type === "lcd-i2c" ? { address: "0x27", contrast: 0.6, ...props } : type === "oled" ? { address: "0x3C", ...props } : props), w: [wire(`${id}1`, "uno.5V", `${id}.VCC`), wire(`${id}2`, "uno.GND1", `${id}.GND`), wire(`${id}3`, "uno.A4", `${id}.SDA`), wire(`${id}4`, "uno.A5", `${id}.SCL`)] });
const bench = (parts: ReturnType<typeof i2c>[], code: string, extra: ReturnType<typeof wire>[] = []) => doc([part("uno", "arduino-uno", 0, 0), ...parts.map((x) => x.p)], [...parts.flatMap((x) => x.w), ...extra], code);
const run = (d: ReturnType<typeof doc>, ms = 500) => { const s = new Simulation(d); s.advance(ms); if (s.error) throw new Error(`line ${s.error.line}: ${s.error.message}`); return s; };
const text = (s: Simulation, id = "x") => { const { cells } = s.snapshot().screens[id] as LcdView; const t = String.fromCharCode(...cells); return [t.slice(0, 16), t.slice(16)].map((r) => r.trimEnd()); };
const L = "#include <Wire.h>\n#include <LiquidCrystal_I2C.h>\nLiquidCrystal_I2C lcd(0x27, 16, 2);\n";
const lcd = (body: string, loop = "") => `${L}void setup(){ lcd.init(); lcd.backlight(); ${body} }\nvoid loop(){ ${loop} }`;
const lcdRun = (body: string, loop = "", ms = 500) => run(bench([i2c("lcd-i2c")], lcd(body, loop)), ms);

describe("I2C LCD", () => {
  test("prints text, numbers and decimals where the cursor is", () => {
    expect(text(lcdRun(`lcd.print("Hello"); lcd.setCursor(3, 1); lcd.print(42); lcd.print(' '); lcd.print(3.14159, 3); lcd.print(255, HEX);`))).toEqual(["Hello", "   42 3.142FF"]);
  });
  test("long text runs off the edge rather than onto row two, and scrolling shows it", () => {
    const long = `lcd.print("abcdefghijklmnopqrstuvwxyz");`;
    expect(text(lcdRun(long))).toEqual(["abcdefghijklmnop", ""]);
    expect(text(lcdRun(`${long} lcd.scrollDisplayLeft(); lcd.scrollDisplayLeft();`))[0]).toBe("cdefghijklmnopqr");
    // After 40 characters the chip carries on in its second row.
    expect(text(lcdRun(`for (int i = 0; i < 42; i++) lcd.print(i % 10);`))).toEqual(["0123456789012345", "01"]);
  });
  test("clear, home, display off, own characters and the cursor", () => {
    expect(text(lcdRun(`lcd.print("one"); lcd.clear(); lcd.print("two");`))).toEqual(["two", ""]);
    expect(text(lcdRun(`lcd.print("one"); lcd.home(); lcd.print("T");`))[0]).toBe("Tne");
    expect(text(lcdRun(`lcd.print("one"); lcd.noDisplay();`))).toEqual(["", ""]);
    const v = run(bench([i2c("lcd-i2c")], `${L}byte heart[8] = {0b00000, 0b01010, 0b11111, 0b11111, 0b01110, 0b00100, 0b00000, 0b00000};\nvoid setup(){ lcd.init(); lcd.createChar(1, heart); lcd.setCursor(0,0); lcd.write(1); lcd.write(byte(1)); lcd.blink(); }\nvoid loop(){}`)).snapshot().screens.x as LcdView;
    expect(v.cells.slice(0, 2)).toEqual([1, 1]); expect(v.glyphs.slice(8, 14)).toEqual([0, 10, 31, 31, 14, 4]); expect(v.cursor).toEqual({ at: 2, line: false, block: true });
  });
  test("backlight, contrast and the row of boxes before it is set up", () => {
    const v = (c: string, props: Props = {}) => run(bench([i2c("lcd-i2c", "x", props)], c)).snapshot().screens.x as LcdView;
    expect(v(lcd("lcd.print(1);"))).toMatchObject({ light: 1, contrast: 1, boxes: false });
    expect(v(lcd("lcd.noBacklight();")).light).toBe(0);
    expect(v(lcd("")  , { contrast: 0 }).contrast).toBe(0); expect(v(lcd(""), { contrast: 1 }).boxes).toBe(true);
    expect(v("void setup(){}\nvoid loop(){}").cells).toEqual([...Array(16).fill(255), ...Array(16).fill(32)]);
    expect(run(bench([{ ...i2c("lcd-i2c"), w: [] }], "void setup(){}\nvoid loop(){}")).snapshot().screens).toEqual({});
  });
  test("a wrong address, swapped wires or no power leaves it untouched", () => {
    const boxes = ["ÿ".repeat(16), ""], code = lcd(`lcd.print("hi");`);
    expect(text(run(bench([i2c("lcd-i2c", "x", { address: "0x3F" })], code)))).toEqual(boxes);
    const good = i2c("lcd-i2c"), swapped = { ...good, w: [good.w[0], good.w[1], wire("a", "uno.A5", "x.SDA"), wire("b", "uno.A4", "x.SCL")] };
    expect(text(run(bench([swapped], code)))).toEqual(boxes);
    expect(text(run(bench([good], code, [wire("short", "uno.A4", "uno.GND2")])))).toEqual(boxes);
  });
});

describe("classic LCD", () => {
  const C = `#include <LiquidCrystal.h>\nLiquidCrystal lcd(12, 11, 5, 4, 3, 2);\nvoid setup(){ lcd.begin(16, 2); lcd.print("Hello"); lcd.setCursor(0, 1); lcd.print("World"); }\nvoid loop(){}`;
  const wires: Record<string, string> = { VSS: "GND1", VDD: "5V", RS: "D12", RW: "GND1", E: "D11", D4: "D5", D5: "D4", D6: "D3", D7: "D2", K: "GND1", V0: "GND1" };
  const make = (over: Record<string, string | null> = {}, code = C) => run(doc([part("uno", "arduino-uno", 0, 0), part("x", "lcd-1602", 60, 0), part("r", "resistor", 100, 0, { ohms: 220 })],
    [...Object.entries({ ...wires, ...over }).filter(([, to]) => to).map(([leg, to]) => wire(leg, `uno.${to}`, `x.${leg}`)), wire("r1", "uno.5V", "r.1"), wire("r2", "r.2", "x.A")], code));
  test("works when wired as the code says, and its light is a real LED", () => {
    const s = make(); expect(text(s)).toEqual(["Hello", "World"]);
    const v = s.snapshot().screens.x as LcdView; expect(v.light).toBeGreaterThan(0.5); expect(v.contrast).toBe(1);
  });
  test.each([["data wires crossed", { D5: "D3", D6: "D4" }], ["RW left empty", { RW: null }], ["enable on the wrong pin", { E: "D10" }]])("%s: stays on its boxes", (_, over) => expect(text(make(over))[0]).toBe("ÿ".repeat(16)));
  test("an empty contrast pin shows nothing", () => expect((make({ V0: null }).snapshot().screens.x as LcdView).contrast).toBe(0));
  test("without begin() only row one works", () => expect(text(make({}, C.replace("lcd.begin(16, 2);", "lcd.begin(16, 1);")))[1]).toBe(""));
});

const O = "#include <Wire.h>\n#include <Adafruit_GFX.h>\n#include <Adafruit_SSD1306.h>\n#define SCREEN_WIDTH 128\n#define SCREEN_HEIGHT 64\nAdafruit_SSD1306 display(SCREEN_WIDTH, SCREEN_HEIGHT, &Wire, -1);\n";
const oledCode = (body: string) => `${O}void setup(){ Serial.begin(9600); if (!display.begin(SSD1306_SWITCHCAPVCC, 0x3C)) { Serial.println(F("failed")); for (;;); } display.clearDisplay(); display.setTextColor(SSD1306_WHITE); ${body} }\nvoid loop(){}`;
const dots = (s: Simulation) => { const { bits } = s.snapshot().screens.x as OledView; return (x: number, y: number) => (bits[x + (y >> 3) * 128] >> (y & 7)) & 1; };
const count = (at: ReturnType<typeof dots>) => { let n = 0; for (let y = 0; y < 64; y++) for (let x = 0; x < 128; x++) n += at(x, y); return n; };
describe("OLED", () => {
  const draw = (body: string, props: Props = {}, ms = 500) => run(bench([i2c("oled", "x", props)], oledCode(body)), ms);
  test("shapes land on the right dots, and only after display()", () => {
    const at = dots(draw("display.drawRect(10, 10, 20, 12, SSD1306_WHITE); display.fillRect(60, 40, 5, 4, WHITE); display.drawPixel(127, 63, WHITE); display.display();"));
    expect([at(10, 10), at(29, 21), at(11, 11), at(30, 10), at(127, 63), at(0, 0)]).toEqual([1, 1, 0, 0, 1, 0]); expect(count(at)).toBe(2 * 20 + 2 * 10 + 20 + 1);
    expect(count(dots(draw("display.fillScreen(WHITE);")))).toBe(0);
  });
  test("text: sizes, wrapping and new lines", () => {
    const at = dots(draw(`display.setCursor(0, 0); display.print("I"); display.setTextSize(2); display.setCursor(0, 16); display.println("I"); display.print("I"); display.display();`));
    expect([1, 2, 3].map((x) => at(x, 0))).toEqual([1, 1, 1]); expect([at(0, 0), at(2, 3), at(1, 3)]).toEqual([0, 1, 0]);
    expect([at(2, 16), at(3, 17), at(4, 22), at(2, 22), at(2, 32)]).toEqual([1, 1, 1, 0, 1]);
  });
  test("circles are round, filled ones are full, and nothing outside the screen is an error", () => {
    const d = new OledDriver(128, 64); d.bits = new Uint8Array(1024);
    const n = () => d.bits!.reduce((a, b) => a + b.toString(2).replaceAll("0", "").length, 0);
    d.circle(64, 32, 10, 1, true); expect(n()).toBeGreaterThan(300); expect(n()).toBeLessThan(370);
    d.bits.fill(0); d.circle(64, 32, 10, 1, false); expect(n()).toBeGreaterThan(50); expect(n()).toBeLessThan(80);
    d.bits.fill(0); d.round(0, 0, 40, 20, 5, 1, false); d.round(0, 0, 40, 20, 5, 0, true); expect(n()).toBe(0);
    d.fill(-50, -50, 5000, 5000, 1); expect(n()).toBe(8192); d.line(-30_000, 0, 30_000, 5, 0); d.circle(-20, -20, 200, 0, false);
    d.bits.fill(0); d.triangle([0, 0, 20, 0, 0, 20], 1, true); expect(n()).toBeGreaterThan(200); expect(n()).toBeLessThan(260);
  });
  test("a bitmap from PROGMEM", () => {
    const at = dots(run(bench([i2c("oled")], oledCode("display.drawBitmap(4, 4, pic, 8, 2, WHITE); display.display();").replace("void setup", "const unsigned char pic[] PROGMEM = { 0b10000001, 0xFF };\nvoid setup"))));
    expect(count(at)).toBe(10); expect([at(4, 4), at(5, 4), at(11, 4)]).toEqual([1, 0, 1]);
  });
  test("explains a drawing that is never sent, and one made before begin()", () => {
    const rules = (s: Simulation) => s.snapshot().findings.map((f) => f.rule);
    expect(rules(draw("display.print(1);", {}, 2500))).toContain("oled-not-sent"); expect(rules(draw("display.print(1); display.display();", {}, 2500))).toEqual([]);
    expect(rules(run(bench([i2c("oled")], `${O}void setup(){ display.print(1); display.display(); }\nvoid loop(){}`)))).toContain("not-begun");
  });
  test("a constant redraw keeps up with real time", () => {
    const s = new Simulation(bench([i2c("oled")], oledCode("").replace("loop(){", "loop(){ display.clearDisplay(); display.fillCircle(millis() / 20 % 128, 32, 20, WHITE); display.setCursor(0,0); display.print(millis()); display.display();"))), t = performance.now();
    s.advance(1000); expect(s.error).toBeNull(); expect(performance.now() - t).toBeLessThan(700);
  }, 15_000);
});

const M = "#include <Adafruit_MPU6050.h>\n#include <Adafruit_Sensor.h>\n#include <Wire.h>\nAdafruit_MPU6050 mpu;\n";
const SCAN = `#include <Wire.h>\nvoid setup(){ Wire.begin(); Serial.begin(9600); for (byte a = 1; a < 127; a++) { Wire.beginTransmission(a); byte error = Wire.endTransmission(); if (error == 0) { Serial.print("0x"); Serial.println(a, HEX); } } }\nvoid loop(){}`;
describe("tilt sensor and the shared wires", () => {
  test("tilting moves gravity from one axis to another", () => {
    const s = run(bench([i2c("mpu6050")], `${M}void setup(){ Serial.begin(115200); while (!mpu.begin()) delay(10); mpu.setAccelerometerRange(MPU6050_RANGE_8_G); mpu.setFilterBandwidth(MPU6050_BAND_21_HZ); }\nvoid loop(){ sensors_event_t a, g, temp; mpu.getEvent(&a, &g, &temp); Serial.print(a.acceleration.x); Serial.print(","); Serial.print(a.acceleration.y); Serial.print(","); Serial.print(a.acceleration.z); Serial.print(","); Serial.println(temp.temperature); delay(100); }`));
    const last = () => { s.takeSerial(); s.advance(250); return s.takeSerial().trim().split("\r\n").at(-1)!.split(",").map(Number); };
    expect(last()).toEqual([0, 0, 9.81, 24]);
    s.interact("x", { tiltX: 90 }); expect(last().map((v) => v + 0)).toEqual([9.81, 0, 0, 24]);
    s.interact("x", { tiltX: 0, tiltY: -90 }); expect(last()[1]).toBe(-9.81);
  });
  test("the raw registers work too", () => {
    const s = run(bench([i2c("mpu6050")], `#include <Wire.h>\nint x, y, z;\nvoid setup(){ Serial.begin(9600); Wire.begin(); Wire.beginTransmission(0x68); Wire.write(0x6B); Wire.write(0); Wire.endTransmission(true); Wire.beginTransmission(0x68); Wire.write(0x3B); Wire.endTransmission(false); Wire.requestFrom(0x68, 6, true); x = Wire.read() << 8 | Wire.read(); y = Wire.read() << 8 | Wire.read(); z = Wire.read() << 8 | Wire.read(); Serial.print(z); }\nvoid loop(){}`));
    expect(s.takeSerial()).toBe("16384");
  });
  test("a scanner finds exactly what is wired", () => {
    const found = (parts: ReturnType<typeof i2c>[], extra: ReturnType<typeof wire>[] = []) => run(bench(parts, SCAN, extra), 900).takeSerial().trim().split("\r\n");
    expect(found([i2c("lcd-i2c", "l"), i2c("oled", "o", {}, 1), i2c("mpu6050", "m", {}, 2)])).toEqual(["0x27", "0x3C", "0x68"]);
    expect(found([i2c("mpu6050", "m")], [wire("ad", "m.AD0", "uno.5V")])).toEqual(["0x69"]); expect(found([])).toEqual([""]);
  });
});

describe("clear messages", () => {
  const END = "\nvoid setup(){}\nvoid loop(){}";
  test.each([
    [`LiquidCrystal_I2C lcd(0x27,16,2);${END}`, /#include <LiquidCrystal_I2C\.h>/, 1], [`${O.replace("&Wire", "Wire")}${END}`, /Put & in front.*&Wire/, 6], [`${O.replace("128", "256")}${END}`, /128 dots wide/, 6],
    [`${M}void setup(){ sensors_event_t a, g, t; mpu.getEvent(a, &g, &t); }\nvoid loop(){}`, /&a/, 5], [`${M}void setup(){ sensors_event_t a; float x = a.acceleration.w; }\nvoid loop(){}`, /not \.acceleration\.w/, 5],
    [`${L}void setup(){ lcd.init; }\nvoid loop(){}`, /needs \(\)/, 4], [`${L}void setup(){ lcd.createChar(1, 5); }\nvoid loop(){}`, /array of byte/, 4], [`int x;\nvoid setup(){ int y = &x; }\nvoid loop(){}`, /Pointers/, 2],
  ])("%s", (code, message, line) => {
    let e: { message: string; line: number } | null = null;
    try { compile(code); e = new Simulation(doc([part("uno", "arduino-uno", 0, 0)], [], code)).error; if (!e) { const s = new Simulation(doc([part("uno", "arduino-uno", 0, 0)], [], code)); s.advance(20); e = s.error; } } catch (x) { e = x as typeof e; }
    expect(e?.message).toMatch(message); expect(e?.line).toBe(line);
  });
  test("reports which address, pins and wires a sketch uses", () => {
    expect(compile(L + END).pins).toMatchObject({ i2c: true, devices: [{ type: "LiquidCrystal_I2C", address: 0x27 }] });
    expect(compile(`#include <LiquidCrystal.h>\nconst int rs = 12, en = 11;\nLiquidCrystal lcd(rs, en, 5, 4, 3, 2);${END}`).pins).toMatchObject({ outputs: [2, 3, 4, 5, 11, 12], devices: [{ pins: [12, 11, 5, 4, 3, 2] }] });
  });
});
