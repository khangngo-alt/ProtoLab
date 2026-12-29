import type { ProjectDoc } from "@protolab/shared";
import { describe, expect, test } from "vitest";
import { coach } from "../src/circuit/coach";
import { checkCircuit } from "../src/circuit/rules";
import { oledImage } from "../src/workbench/art/screens";
import { setControl } from "../src/workbench/art/controls";
import { doc, part, wire } from "./fixtures";

const END = "\nvoid loop(){}";
const CODE: Record<string, string> = {
  "lcd-i2c": `#include <LiquidCrystal_I2C.h>\nLiquidCrystal_I2C lcd(0x27, 16, 2);\nvoid setup(){ lcd.init(); lcd.print("hi"); }${END}`,
  oled: `#include <Adafruit_SSD1306.h>\nAdafruit_SSD1306 display(128, 64, &Wire, -1);\nvoid setup(){ display.begin(SSD1306_SWITCHCAPVCC, 0x3C); display.display(); }${END}`,
  mpu6050: `#include <Adafruit_MPU6050.h>\nAdafruit_MPU6050 mpu;\nvoid setup(){ mpu.begin(); }${END}`,
};
const PROPS: Record<string, Record<string, string | number>> = { "lcd-i2c": { address: "0x27", contrast: 0.6 }, oled: { address: "0x3C" }, mpu6050: {} };
const one = (type: string, over: Record<string, string | null> = {}, props = {}, code = CODE[type], extra: Partial<ProjectDoc> = {}) => {
  const d = doc([part("uno", "arduino-uno", 0, 0), part("x", type, 60, 0, { ...PROPS[type], ...props }), ...(extra.parts ?? [])], [...Object.entries({ VCC: "5V", GND: "GND1", SDA: "A4", SCL: "A5", ...over }).filter(([, to]) => to).map(([leg, to]) => wire(leg, `uno.${to}`, `x.${leg}`)), ...(extra.wires ?? [])], code);
  return d;
};
const rules = (d: ProjectDoc) => checkCircuit(d).map((f) => f.rule);

describe.each(["lcd-i2c", "oled", "mpu6050"])("%s", (type) => {
  test("wired well, there is nothing to say", () => { expect(rules(one(type))).toEqual([]); expect(coach(one(type))).toEqual([]); });
  test("swapped wires are found, and the fix cures them", () => {
    const d = one(type, { SDA: "A5", SCL: "A4" }), [a] = coach(d);
    expect(rules(d)).toEqual(["i2c-swapped"]); expect(a.kind).toBe("mistake"); expect(coach(a.moves[0].doc)).toEqual([]);
  });
  test("wrong pins, a missing wire, no power, and a missing GND", () => {
    expect(rules(one(type, { SDA: "D4", SCL: "D5" }))).toEqual(["i2c-pins"]);
    expect(rules(one(type, { SCL: null }))).toEqual(["i2c-open"]); expect(coach(one(type, { SCL: null }))[0].kind).toBe("next");
    expect(rules(one(type, { VCC: null }))).toEqual(["part-unpowered"]);
    const [a] = coach(one(type, { GND: null })); expect(a.rule).toBe("part-unpowered"); expect(coach(a.moves[0].doc)).toEqual([]);
  });
  test("backwards power is a danger", () => expect(coach(one(type, { VCC: "GND1", GND: "5V" }))[0]).toMatchObject({ rule: "part-backwards", kind: "danger" }));
});

describe("addresses", () => {
  test("the code and the part disagree", () => {
    expect(checkCircuit(one("oled", {}, { address: "0x3D" }))[0]).toMatchObject({ rule: "i2c-address", message: expect.stringMatching(/calls 0x3C.*answers to 0x3D/) });
    expect(rules(one("lcd-i2c", {}, { address: "0x3F" }))).toEqual(["i2c-address"]);
    expect(rules(one("mpu6050", { AD0: "5V" }))).toEqual(["i2c-address"]);
    expect(rules(one("oled", {}, { address: "0x3D" }, CODE.oled.replace("0x3C", "at").replace("void setup", "int at = 0x3C;\nvoid setup")))).toEqual(["i2c-address"]);
  });
  test("two parts on one address, and the ways out", () => {
    const pair = (b: string) => one("oled", {}, {}, CODE.oled, { parts: [part("y", "oled", 90, 0, { address: b })], wires: ["VCC 5V", "GND GND1", "SDA A4", "SCL A5"].map((s) => { const [l, p] = s.split(" "); return wire(`y${l}`, `uno.${p}`, `y.${l}`); }) });
    expect(rules(pair("0x3C"))).toEqual(["i2c-shared"]); expect(rules(pair("0x3D"))).toEqual([]);
  });
  test("A4 used by a knob, or by the sketch", () => {
    const knob = one("oled", {}, {}, CODE.oled, { parts: [part("k", "potentiometer", 90, 0, { ohms: 10_000, turn: 0.5 })], wires: [wire("k1", "uno.5V", "k.1"), wire("k2", "uno.GND2", "k.2"), wire("k3", "uno.A4", "k.W")] });
    expect(checkCircuit(knob).find((f) => f.rule === "i2c-busy")?.parts).toEqual(["k"]);
    expect(rules(one("oled", {}, {}, CODE.oled.replace("display.display();", "display.display(); int v = analogRead(A4);")))).toEqual(["i2c-busy"]);
    expect(rules(one("oled", {}, {}, CODE.oled.replace("display.display();", "display.display(); int v = analogRead(A0);")))).toEqual([]);
  });
});

describe("LCD specifics", () => {
  const C = `#include <LiquidCrystal.h>\nLiquidCrystal lcd(12, 11, 5, 4, 3, 2);\nvoid setup(){ lcd.begin(16, 2); lcd.print("hi"); }${END}`;
  const W: Record<string, string> = { VSS: "GND1", VDD: "5V", RS: "D12", RW: "GND1", E: "D11", D4: "D5", D5: "D4", D6: "D3", D7: "D2", K: "GND1" };
  const make = (over: Record<string, string | null> = {}, { code = C, turn = 0.9, knob = true, light = "r" as "r" | "bare" } = {}) => doc(
    [part("uno", "arduino-uno", 0, 0), part("x", "lcd-1602", 60, 0), part("r", "resistor", 100, 0, { ohms: 220 }), part("k", "potentiometer", 110, 0, { ohms: 10_000, turn })],
    [...Object.entries({ ...W, ...over }).filter(([, to]) => to).map(([leg, to]) => wire(leg, `uno.${to}`, `x.${leg}`)), ...(light === "r" ? [wire("r1", "uno.5V", "r.1"), wire("r2", "r.2", "x.A")] : [wire("r1", "uno.5V", "x.A")]),
      ...(knob ? [wire("k1", "uno.5V", "k.1"), wire("k2", "uno.GND2", "k.2"), wire("k3", "k.W", "x.V0")] : [])], code);
  test("wired well, there is nothing to say", () => { expect(rules(make())).toEqual([]); expect(coach(make())).toEqual([]); });
  test("RW, contrast and the knob", () => {
    expect(rules(make({ RW: null }))).toEqual(["lcd-rw"]); expect(rules(make({ RW: "5V" }))).toEqual(["lcd-rw"]);
    expect(rules(make({}, { knob: false }))).toEqual(["lcd-contrast"]);
    expect(checkCircuit(make({}, { turn: 0.2 }))[0]).toMatchObject({ rule: "lcd-contrast", message: expect.stringMatching(/V0 is at [34]\.\d V/) });
    expect(rules(one("lcd-i2c", {}, { contrast: 0.1 }))).toEqual(["lcd-contrast"]); expect(coach(coach(one("lcd-i2c", {}, { contrast: 0.1 }))[0].moves[0].doc)).toEqual([]);
  });
  test("RW on a pin is fine when the code says so", () => {
    const code = C.replace("12, 11,", "12, 10, 11,");
    expect(rules(make({ RW: "D10" }, { code }))).toEqual([]);
  });
  test("names every wire that differs from the code, or is missing", () => {
    expect(checkCircuit(make({ D5: "D3", D6: "D4" }))).toMatchObject([{ rule: "lcd-pins", message: expect.stringMatching(/D5 is wired to pin 3 but the code says pin 4 and D6 is wired to pin 4 but the code says pin 3/) }]);
    expect(checkCircuit(make({ D7: null }))).toMatchObject([{ rule: "i2c-open", title: "The screen still needs its D7 wire" }]);
  });
  test("a backlight with no resistor is a danger, with a fix", () => {
    const [a] = coach(make({}, { light: "bare" })); expect(a).toMatchObject({ rule: "led-no-resistor", kind: "danger", title: expect.stringMatching(/backlight/) }); expect(coach(a.moves[0].doc)).toEqual([]);
  });
  test("a backlight wired backwards is explained", () => {
    const d = make(); d.wires = d.wires.map((w) => (w.to.pin === "K" ? { ...w, to: { part: "x", pin: "A" } } : w.to.pin === "A" ? { ...w, to: { part: "x", pin: "K" } } : w));
    expect(checkCircuit(d)).toMatchObject([{ rule: "led-reversed", title: expect.stringMatching(/backlight/) }]); expect(coach(d)[0].kind).toBe("mistake");
  });
  test("println on an LCD, but not on an OLED or Serial", () => {
    expect(rules(one("lcd-i2c", {}, {}, CODE["lcd-i2c"].replace("lcd.print", "lcd.println")))).toEqual(["lcd-println"]);
    expect(rules(one("oled", {}, {}, CODE.oled.replace("display.display", `Serial.begin(9600); Serial.println(1); display.println("x"); display.display`)))).toEqual([]);
  });
});

test("the tilt pad covers its range, settles flat in the middle, and stops at the edge", () => {
  expect(setControl("mpu6050", "tilt", { x: 35, y: -120 })).toEqual({ tiltX: 0, tiltY: 0 });
  expect(setControl("mpu6050", "tilt", { x: 55, y: -140 })).toEqual({ tiltX: 45, tiltY: 45 });
  expect(setControl("mpu6050", "tilt", { x: -500, y: 500 })).toEqual({ tiltX: -90, tiltY: -90 });
});
test("the OLED picture is a valid bitmap with each dot in its place", () => {
  const bits = new Uint8Array(1024); bits[0] = 1; bits[1023] = 128;
  const raw = Uint8Array.from(atob(oledImage(bits).split(",")[1]), (c) => c.charCodeAt(0));
  expect(raw.length).toBe(1086); expect(String.fromCharCode(raw[0], raw[1])).toBe("BM");
  expect(raw[62 + 63 * 16]).toBe(128); expect(raw[62 + 15]).toBe(1); expect(raw.slice(62).reduce((a, b) => a + (b ? 1 : 0), 0)).toBe(2);
});
