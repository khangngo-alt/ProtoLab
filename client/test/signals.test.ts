import { describe, expect, test } from "vitest";
import { bursts, decode, hertz, pulseAt, readSerial, time } from "../src/editor/signals";
import { TEMPLATES } from "../src/lib/templates";
import { edges, firstTurn, KEEP_ENTRIES, KEEP_US, Recorder, type Entry } from "../src/runtime/signals";
import { Simulation } from "../src/runtime/simulation";
import { doc, part, wire } from "./fixtures";

const uno = part("uno", "arduino-uno", 0, 0);
const start = (code: string, parts: ReturnType<typeof part>[] = [], wires: ReturnType<typeof wire>[] = []) => { const s = new Simulation(doc([uno, ...parts], wires, code)); s.record(); return s; };
const go = (s: Simulation, ms: number) => { s.advance(ms); if (s.error) throw new Error(s.error.message); return s.recorder!.pins; };
const loop = (setup: string, body = "") => `void setup(){ ${setup} } void loop(){ ${body} }`;
const said = (pins: Record<string, Entry[]>, pin: string, to = 1e9) => decode(pins, pin, 0, to).map((x) => x.text);

describe("what a pin did", () => {
  test("blinking: every change at its exact time", () => {
    const pins = go(start(loop("pinMode(8, OUTPUT);", "digitalWrite(8, HIGH); delay(200); digitalWrite(8, LOW); delay(300);")), 1200);
    const p = pulseAt(pins.D8, 100_000, 1_200_000)!;
    expect(p.v).toBe(1); expect(p.to - p.from).toBeCloseTo(200_000, -2); expect(p.hz).toBeCloseTo(2, 1); expect(p.duty).toBeCloseTo(0.4, 2);
  });
  test.each([[9, 490, 64], [6, 980, 200]])("analogWrite on pin %i", (pin, hz, value) => {
    const pins = go(start(loop(`analogWrite(${pin}, ${value});`)), 100), p = pulseAt(pins[`D${pin}`], 50_000, 100_000)!;
    expect(Math.abs(p.hz! / hz - 1)).toBeLessThan(0.01); expect(p.duty).toBeCloseTo(value / 255, 2); expect(pins[`D${pin}`].length).toBeLessThan(4);
  });
  test("a tone, a servo pulse and a pulse of ten microseconds", () => {
    expect(pulseAt(go(start(loop("tone(8, 440);")), 100).D8, 50_000, 100_000)!).toMatchObject({ hz: expect.closeTo(440, 0), duty: expect.closeTo(0.5, 2) });
    const servo = go(start("#include <Servo.h>\nServo s;\n" + loop("s.attach(9); s.write(90);")), 200).D9, up = edges(servo, 0, 200_000).find((e) => e.v === 1 && e.t > 50_000)!, p = pulseAt(servo, up.t + 5, 200_000)!;
    expect(p.hz).toBeCloseTo(50, 1); expect(p.to - p.from).toBeGreaterThan(1450); expect(p.to - p.from).toBeLessThan(1550);
    const pins = go(start(loop("pinMode(4, OUTPUT); delay(5); digitalWrite(4, HIGH); delayMicroseconds(10); digitalWrite(4, LOW);")), 50), at = firstTurn(pins.D4, 1, 0, 50_000)!, w = pulseAt(pins.D4, at + 1, 50_000)!;
    expect(w.v).toBe(1); expect(w.to - w.from).toBeGreaterThanOrEqual(10); expect(w.to - w.from).toBeLessThan(20); expect(w.hz).toBeUndefined();
  });
  test("a button, an empty pin and a pin fed by another pin's PWM", () => {
    const b = part("b", "pushbutton", 40, 0), s = start(loop("pinMode(2, INPUT_PULLUP); digitalRead(3);"), [b], [wire("1", "uno.D2", "b.1a"), wire("2", "b.2a", "uno.GND1")]);
    s.advance(20); s.interact("b", { pressed: true }); s.advance(30); s.interact("b", { pressed: false }); const pins = go(s, 20);
    expect(edges(pins.D2, 5000, 70_000).map((e) => [Math.round(e.t / 1000), e.v])).toEqual([[5, 1], [20, 0], [50, 1]]);
    expect(pins.D3.map((e) => e.k === "level" && e.v)).toEqual([-1]);
    const fed = go(start(loop("pinMode(2, INPUT); analogWrite(9, 128);"), [], [wire("1", "uno.D9", "uno.D2")]), 50);
    expect(pulseAt(fed.D2, 20_000, 50_000)).toMatchObject({ hz: expect.closeTo(490, -1), duty: expect.closeTo(0.5, 2) });
  });
  test("an echo is as long as the distance says", () => {
    const s = start(loop("pinMode(9, OUTPUT);", "digitalWrite(9, HIGH); delayMicroseconds(10); digitalWrite(9, LOW); delay(60);"), [part("x", "hc-sr04", 40, 0)], [wire("1", "uno.5V", "x.VCC"), wire("2", "uno.GND1", "x.GND"), wire("3", "uno.D9", "x.TRIG"), wire("4", "uno.D10", "x.ECHO")]);
    s.interact("x", { cm: 50 }); const pins = go(s, 200), up = firstTurn(pins.D10, 1, 0, 200_000)!, p = pulseAt(pins.D10, up + 5, 200_000)!;
    expect((p.to - p.from) / 58.3).toBeCloseTo(50, 0);
  });
  test("a capacitor makes an input change late", () => {
    const s = start(loop("pinMode(2, INPUT); pinMode(8, OUTPUT); delay(20); digitalWrite(8, HIGH);"), [part("r", "resistor", 40, 0, { ohms: 10_000 }), part("c", "capacitor", 50, 0, { uf: 1, volts: 16 })], [wire("1", "uno.D8", "r.1"), wire("2", "r.2", "c.P"), wire("3", "c.N", "uno.GND1"), wire("4", "c.P", "uno.D2")]);
    const pins = go(s, 100), late = firstTurn(pins.D2, 1, 0, 100_000)! - firstTurn(pins.D8, 1, 0, 100_000)!;
    expect(late / 1000).toBeGreaterThan(8.5); expect(late / 1000).toBeLessThan(10); // RC is 10 ms, and 0.6 of the way takes 0.92 of that.
    expect(edges(pins.D2, 0, 100_000).map((e) => e.v)).toEqual([0, 0.5, 1]);
  });
});

describe("bytes", () => {
  test.each([9600, 115200, 300])("Serial at %i reads back as it was sent", (baud) => {
    const s = start(loop(`Serial.begin(${baud}); delay(5); Serial.print("Hi 5");`)); s.advance(5); s.sendSerial("ok"); const pins = go(s, 400);
    expect(said(pins, "D1")).toEqual(["H", "i", "space", "5"]); expect(said(pins, "D0")).toEqual(["o", "k"]);
    const one = decode(pins, "D1", 0, 1e9)[1], mid = (one.t + one.end) / 2; expect(one.end - one.t).toBeCloseTo(10e6 / baud, 0);
    expect(decode(pins, "D1", mid - 1, mid + 1000e6 / baud)[0].text).toBe("i"); // looking from the middle of a byte
  });
  test("reading at the wrong speed gives nonsense, as it does in life", () => {
    const pins = go(start(loop(`Serial.begin(9600); Serial.print("Hello");`)), 100);
    expect(readSerial(edges(pins.D1, 0, 1e5), 1e6 / 19200).map((x) => x.text).join("")).not.toContain("Hello");
  });
  const tilt = [part("t", "mpu6050", 40, 0)], bus = [wire("1", "uno.5V", "t.VCC"), wire("2", "uno.GND1", "t.GND"), wire("3", "uno.A4", "t.SDA"), wire("4", "uno.A5", "t.SCL")];
  test("I2C: address, bytes both ways, and no answer", () => {
    const W = "#include <Wire.h>\n", pins = go(start(W + loop("Wire.begin(); Wire.beginTransmission(0x68); Wire.write(0x75); Wire.endTransmission(); Wire.requestFrom(0x68, 1); delay(1); Wire.beginTransmission(0x27); Wire.write(9); Wire.endTransmission();"), tilt, bus), 50);
    expect(said(pins, "A4")).toEqual(["to 0x68", "0x75", "from 0x68", "0x68", "to 0x27, nobody answered"]);
    expect(decode(pins, "A4", 0, 1e9).map((x) => !!x.bad)).toEqual([false, false, false, false, true]);
    expect(bursts(pins.A4, 0, 1e9).map((x) => !!x.bad)).toEqual([false, false, true]);
    expect(pulseAt(pins.A5, bursts(pins.A5, 0, 1e9)[0].t + 50, 50_000)!.hz).toBeCloseTo(100_000, -2);
    expect(said(pins, "A5")).toEqual([]);
  });
  test("nothing is sent on wires that are held down", () => {
    const pins = go(start("#include <Wire.h>\n" + loop("Wire.begin(); Wire.beginTransmission(0x68); Wire.endTransmission();"), tilt, [...bus, wire("5", "uno.A5", "uno.GND2")]), 50);
    expect(said(pins, "A4")).toEqual([]); expect(pins.A5.at(-1)).toMatchObject({ v: 0 });
  });
  test("a letter for an LCD goes out in halves, with the light on and E going up and down", () => {
    const s = start(`#include <LiquidCrystal_I2C.h>\nLiquidCrystal_I2C lcd(0x27, 16, 2);\n${loop(`lcd.init(); lcd.backlight(); delay(10); lcd.print("H");`)}`, [part("x", "lcd-i2c", 40, 0, { address: "0x27", contrast: 0.6 })], [wire("1", "uno.5V", "x.VCC"), wire("2", "uno.GND1", "x.GND"), wire("3", "uno.A4", "x.SDA"), wire("4", "uno.A5", "x.SCL")]);
    expect(said(go(s, 200), "A4").slice(-12)).toEqual(["49", "4D", "49", "89", "8D", "89"].flatMap((b) => ["to 0x27", `0x${b}`]));
  });
  test("a classic LCD: the data pins hold the letter each time E drops", () => {
    const pins = go(start(`#include <LiquidCrystal.h>\nLiquidCrystal lcd(12, 11, 5, 4, 3, 2);\n${loop(`lcd.begin(16, 2); delay(10); lcd.print("H");`)}`, [part("x", "lcd-1602", 60, 0)], [wire("1", "uno.D11", "x.E")]), 200);
    const falls = edges(pins.D11, 0, 2e5).filter((e) => e.v === 0).slice(-2).map((e) => e.t), nibble = (t: number) => ["D5", "D4", "D3", "D2"].reduce((n, p, i) => n | (edges(pins[p], t, t + 1)[0].v === 1 ? 1 << i : 0), 0);
    expect(falls.map(nibble)).toEqual([4, 8]); expect(edges(pins.D12, falls[0], falls[0] + 1)[0].v).toBe(1);
  });
  test("a DHT's forty bits add up", () => {
    const s = start(`#include <DHT.h>\nDHT dht(2, DHT22);\n${loop("dht.begin(); dht.readTemperature();")}`, [part("x", "dht", 40, 0, { kind: "DHT22" })], [wire("1", "uno.5V", "x.VCC"), wire("2", "uno.GND1", "x.GND"), wire("3", "uno.D2", "x.DATA")]);
    const list = edges(go(s, 60).D2, 0, 60_000), highs = list.flatMap((e, i) => (e.v === 1 && list[i + 1] ? [list[i + 1].t - e.t] : [])).slice(-40), bytes = [0, 8, 16, 24, 32].map((n) => highs.slice(n, n + 8).reduce((b, us) => b * 2 + (us > 50 ? 1 : 0), 0));
    expect(highs).toHaveLength(40); expect(bytes[4]).toBe((bytes[0] + bytes[1] + bytes[2] + bytes[3]) & 255); expect((bytes[2] * 256 + bytes[3]) / 10).toBe(22);
  });
});

describe("the recording", () => {
  test("watching never changes what a sketch does", () => {
    for (const t of TEMPLATES) {
      const [a, b] = [false, true].map((rec) => { const s = new Simulation(t.doc()); if (rec) s.record(); s.advance(1500); return { ...s.snapshot(), serial: s.takeSerial() }; });
      expect(b, t.name).toEqual(a);
    }
  });
  test("it stays small, keeps the latest, and hands over only what is new", () => {
    const r = new Recorder();
    for (let i = 0; i < 3 * KEEP_ENTRIES; i++) r.level("D8", i * 10, (i % 2) as 0 | 1);
    expect(r.pins.D8.length).toBeLessThanOrEqual(KEEP_ENTRIES + 2000); expect(r.pins.D8.at(-1)!.t).toBe((3 * KEEP_ENTRIES - 1) * 10);
    expect(r.take().pins.D8).toHaveLength(r.pins.D8.length); expect(r.take().pins).toEqual({}); r.level("D8", 1e8, 0); expect(r.take().pins.D8).toHaveLength(1);
    const slow = new Recorder(); for (let i = 0; i < 4096; i++) slow.level("D8", i * 100_000, (i % 2) as 0 | 1);
    expect(slow.pins.D8[0].t).toBeGreaterThan(4095 * 100_000 - KEEP_US * 7);
  });
  test("every new change reaches the page once, even while old ones are dropped", () => {
    const r = new Recorder(), got: number[] = [];
    for (let i = 0; i < 2.5 * KEEP_ENTRIES; i++) { r.level("D8", i, (i % 2) as 0 | 1); if (i % 700 === 0) got.push(...(r.take().pins.D8 ?? []).map((e) => e.t)); }
    got.push(...r.take().pins.D8.map((e) => e.t)); expect(got).toHaveLength(2.5 * KEEP_ENTRIES); expect(got.every((t, i) => t === i)).toBe(true);
  });
  test("cleared, it starts again from what the pins are doing now", () => {
    const s = start(loop("Serial.begin(9600); analogWrite(9, 100); pinMode(8, OUTPUT); digitalWrite(8, HIGH);")); s.advance(100); s.forget(); const pins = go(s, 50);
    expect(pins.D8).toEqual([{ t: expect.any(Number), k: "level", v: 1 }]); expect(pins.D8[0].t).toBeGreaterThan(90_000); expect(pins.D9[0].k).toBe("pwm"); expect(pins.D1[0]).toMatchObject({ v: 1 });
  });
  test("numbers read well", () => expect([time(12.5), time(1500), time(2_000_000), time(999.99), hertz(490.2), hertz(100_000)]).toEqual(["12.5 µs", "1.5 ms", "2 s", "1 ms", "490 Hz", "100 kHz"]));
});
