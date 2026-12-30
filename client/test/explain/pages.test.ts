import type { Part, ProjectDoc } from "@protolab/shared";
import { BOARD_TYPES } from "@protolab/shared";
import { describe, expect, test } from "vitest";
import { coach } from "../../src/circuit/coach";
import { PAGES, exampleBoard } from "../../src/explain/pages";
import { wiringFor } from "../../src/explain/wiring";
import { TEMPLATES } from "../../src/lib/templates";
import { newProjectDoc } from "../../src/lib/starter";
import { boardSpec, PARTS } from "../../src/parts/registry";
import { Simulation } from "../../src/runtime/simulation";
import { part, wiring } from "../fixtures";

/** A bare bench: a board and parts, joined leg to leg. */
const bench = (board: string, parts: [string, string, Part["props"]?][], wires: string, code?: string): ProjectDoc => {
  const base = newProjectDoc(board || "arduino-uno"), file = base.files[0];
  return { ...base, parts: [...(board ? [part("b", board, 0, 0)] : []), ...parts.map(([id, type, props], i) => part(id, type, 60 + (i % 3) * 40, Math.floor(i / 3) * 40, props))], wires: wiring(...wires.split(", ").filter(Boolean)), files: [{ ...file, content: code ?? (file.language === "cpp" ? "void setup(){} void loop(){}" : "") }] };
};
const UNO = "arduino-uno", PICO = "raspberry-pi-pico", ESP = "esp32-devkit", PI = "raspberry-pi-4";
const blink = (pin: number) => `void setup(){ pinMode(${pin}, OUTPUT); } void loop(){ digitalWrite(${pin}, HIGH); delay(500); digitalWrite(${pin}, LOW); delay(500); }`;
const sensor = (type: string, wires: string, board = UNO, code?: string) => bench(board, [["s", type]], wires, code);
const twoWire = (type: string) => sensor(type, "s.VCC b.5V, s.GND b.GND1, s.SDA b.A5, s.SCL b.A4");
const oneLeg = (type: string, props = {}): ProjectDoc => {
  const d = newProjectDoc(UNO), bb = d.parts.find((p) => p.type.startsWith("breadboard"))!;
  return { ...d, parts: [...d.parts, { ...part("x", type, bb.x + 6, bb.y + 5, props), rotation: 90 as Part["rotation"] }], wires: wiring(`x.${type === "led" ? "A" : "1"} ${d.parts.find((p) => p.type === UNO)!.id}.D13`) };
};
const template = (name: string, change: (code: string) => string) => { const d = TEMPLATES.find((t) => t.name === name)!.doc(); return { ...d, files: [{ ...d.files[0], content: change(d.files[0].content) }] }; };
const fiveOnPin = (board: string, five: string, pin: string) => bench(board, [["r", "resistor", { ohms: 10 }]], `b.${five} r.1, r.2 b.${pin}`);
const nine = (pin = "5V") => (board: string) => bench(board, [["v", "battery-9v"]], `v.+ b.${pin}, v.- b.GND1`);
const short = (board: string, plus: string) => bench(board, [], `b.${plus} b.GND1`);
const motor = (board: string) => bench(board, [["m", "dc-motor"]], "m.1 b.D9, m.2 b.GND1", blink(9));
const led = (from: string, to: string, ohms: number, src: [string, string, Part["props"]?][] = [], board = UNO) => bench(board, [["l", "led", { color: "red" }], ["r", "resistor", { ohms }], ...src], `r.1 ${from}, r.2 l.A, l.K ${to}`);
const LCD = "s.VSS b.GND1, s.VDD b.5V, s.K b.GND1, s.RS b.D12, s.E b.D11, s.D4 b.D5, s.D5 b.D4, s.D6 b.D3, s.D7 b.D2";
const lcdCode = (pins: string) => `#include <LiquidCrystal.h>\nLiquidCrystal lcd(${pins});\nvoid setup(){ lcd.begin(16, 2); lcd.print("Hi"); } void loop(){}`;
const PINS = "12, 11, 5, 4, 3, 2";
const askI2c = (lib: string, code: string) => `#include <${lib}>\n${code}`;

const COILS = "d.OUT1 s.1, d.OUT2 s.2, d.OUT3 s.3, d.OUT4 s.4, d.COM s.5", INS = "b.D8 d.IN1, b.D9 d.IN2, b.D10 d.IN3, b.D11 d.IN4";
const steps = (pins: string, rpm: number) => bench(UNO, [["d", "uln2003"], ["s", "stepper"]], `${COILS}, ${INS}, d.+ b.5V, d.- b.GND1`, `#include <Stepper.h>\nStepper motor(2048, ${pins});\nvoid setup(){ motor.setSpeed(${rpm}); } void loop(){ motor.step(200); }`);
/** Every mistake a page says the TA can spot, really made. */
const MADE: Record<string, () => ProjectDoc> = {
  "arduino-uno:overvoltage": () => nine()(UNO), "arduino-nano:overvoltage": () => nine()("arduino-nano"), "battery-9v:overvoltage": () => nine()(UNO),
  "arduino-uno:short-circuit": () => short(UNO, "5V"), "arduino-nano:short-circuit": () => short("arduino-nano", "5V"), "raspberry-pi-pico:short-circuit": () => short(PICO, "3V3"),
  "arduino-uno:motor-on-pin": () => motor(UNO), "arduino-nano:motor-on-pin": () => motor("arduino-nano"), "dc-motor:motor-on-pin": () => motor(UNO),
  "raspberry-pi-pico:pin-overvolt": () => fiveOnPin(PICO, "VBUS", "GP15"), "esp32-devkit:pin-overvolt": () => fiveOnPin(ESP, "VIN", "GPIO22"), "raspberry-pi-4:pin-overvolt": () => fiveOnPin(PI, "5V", "GPIO17"),
  "raspberry-pi-pico:code-pin": () => template("Pico blink", (c) => c.replace("Pin(15,", "Pin(20,")), "raspberry-pi-4:code-pin": () => template("Pi blink", (c) => c.replace("LED(17)", "LED(22)")),
  "esp32-devkit:input-only": () => bench(ESP, [["l", "led"], ["r", "resistor", { ohms: 220 }]], "b.GPIO34 r.1, r.2 l.A, l.K b.GND1"),
  "esp32-devkit:boot-pin": () => bench(ESP, [["r", "resistor", { ohms: 1000 }]], "b.3V3 r.1, r.2 b.GPIO12"),
  "raspberry-pi-4:no-analog": () => bench(PI, [["k", "potentiometer"]], "k.1 b.3V3, k.2 b.GND1, k.W b.GPIO17"),
  "battery-9v:led-overcurrent": () => led("v.+", "v.-", 220, [["v", "battery-9v"]], ""), "battery-9v:ground-apart": () => MADE["l298n:ground-apart"](), "bench-supply:ground-apart": () => bench(UNO, [["s", "servo"], ["v", "bench-supply", { volts: 5, amps: 1 }]], "s.VCC v.+, s.GND v.-, s.SIG b.D9"),
  "bench-supply:part-overvolt": () => bench(UNO, [["s", "servo"], ["v", "bench-supply", { volts: 12, amps: 1 }]], "s.VCC v.+, s.GND v.-, s.SIG b.D9, v.- b.GND1"),
  "bench-supply:part-backwards": () => bench(UNO, [["s", "servo"], ["v", "bench-supply", { volts: 5, amps: 1 }]], "s.VCC v.-, s.GND v.+, s.SIG b.D9"),
  "breadboard-half:same-row": () => oneLeg("resistor", { ohms: 220 }), "breadboard-full:same-row": () => oneLeg("resistor", { ohms: 220 }), "resistor:same-row": () => oneLeg("resistor", { ohms: 220 }), "led:same-row": () => oneLeg("led"),
  "resistor:led-overcurrent": () => led("b.5V", "b.GND1", 60), "resistor:led-dark": () => led("b.5V", "b.GND1", 100_000),
  "capacitor:cap-reversed": () => bench(UNO, [["c", "capacitor", { uf: 100, kind: "electrolytic", volts: 16 }]], "c.N b.5V, c.P b.GND1"),
  "capacitor:cap-overvoltage": () => bench("", [["c", "capacitor", { uf: 100, kind: "electrolytic", volts: 6 }], ["v", "battery-9v"]], "c.P v.+, c.N v.-"),
  "pushbutton:floating-input": () => bench(UNO, [["k", "pushbutton"]], "k.1a b.D2, k.2a b.GND1", "void setup(){ pinMode(2, INPUT); } int x; void loop(){ x = digitalRead(2); delay(10); }"),
  "touch-pad:touch-pin": () => sensor("touch-pad", "s.PAD b.GPIO22", ESP),
  "slide-switch:switch-middle": () => sensor("slide-switch", "s.1 b.GND1, s.2 b.5V"), "slide-switch:switch-short": () => sensor("slide-switch", "s.1 b.D2, s.2 b.GND1, s.C b.5V"),
  "potentiometer:knob-end": () => sensor("potentiometer", "s.1 b.5V, s.W b.A0"), "potentiometer:knob-short": () => sensor("potentiometer", "s.W b.5V, s.1 b.GND1"), "potentiometer:knob-middle": () => sensor("potentiometer", "s.1 b.5V, s.2 b.GND1"),
  "soil:part-unpowered": () => sensor("soil", "s.AOUT b.A0"), "soil:no-analog": () => sensor("soil", "s.VCC b.5V, s.GND b.GND1, s.AOUT b.D2"),
  "ldr:light-stuck": () => sensor("ldr", "s.1 b.5V, s.2 b.A0"),
  "mcp3008:mcp-wires": () => sensor("mcp3008", "s.VDD b.3V3, s.VREF b.3V3, s.AGND b.GND1, s.DGND b.GND1, s.CLK b.GPIO11, s.DOUT b.GPIO10, s.DIN b.GPIO9, s.CS b.GPIO8", PI),
  "mcp3008:mcp-power": () => sensor("mcp3008", "s.VDD b.3V3, s.AGND b.GND1, s.DGND b.GND1", PI),
  "mcp3008:pin-overvolt": () => sensor("mcp3008", "s.VDD b.5V, s.VREF b.5V, s.AGND b.GND1, s.DGND b.GND1, s.CLK b.GPIO11, s.DOUT b.GPIO9, s.DIN b.GPIO10, s.CS b.GPIO8", PI),
  "hc-sr04:echo-swapped": () => sensor("hc-sr04", "s.VCC b.5V, s.GND b.GND1, s.TRIG b.D10, s.ECHO b.D9", UNO, "void setup(){ pinMode(9, OUTPUT); pinMode(10, INPUT); } void loop(){ digitalWrite(9, HIGH); delayMicroseconds(10); digitalWrite(9, LOW); long t = pulseIn(10, HIGH); delay(100); }"),
  "hc-sr04:pin-overvolt": () => sensor("hc-sr04", "s.VCC b.VBUS, s.GND b.GND1, s.TRIG b.GP17, s.ECHO b.GP15", PICO),
  "hc-sr04:part-backwards": () => sensor("hc-sr04", "s.VCC b.GND1, s.GND b.5V"), "dht:part-backwards": () => sensor("dht", "s.VCC b.GND1, s.GND b.5V"), "pir:part-backwards": () => sensor("pir", "s.VCC b.GND1, s.GND b.5V"), "servo:part-backwards": () => sensor("servo", "s.VCC b.GND1, s.GND b.5V"), "oled:part-backwards": () => sensor("oled", "s.VCC b.GND1, s.GND b.5V"),
  "dht:part-unpowered": () => sensor("dht", "s.DATA b.D2"), "pir:part-unpowered": () => sensor("pir", "s.OUT b.D2"), "servo:part-unpowered": () => sensor("servo", "s.SIG b.D9"), "mpu6050:part-unpowered": () => sensor("mpu6050", "s.SDA b.A4, s.SCL b.A5"),
  "pir:part-undervolt": () => sensor("pir", "s.VCC b.3V3, s.GND b.GND1, s.OUT b.D2"),
  "servo:part-overvolt": () => bench(UNO, [["s", "servo"], ["v", "battery-9v"]], "s.VCC v.+, s.GND v.-, s.SIG b.D9, v.- b.GND1"),
  "mpu6050:i2c-swapped": () => twoWire("mpu6050"), "oled:i2c-swapped": () => twoWire("oled"), "lcd-i2c:i2c-swapped": () => twoWire("lcd-i2c"),
  "mpu6050:i2c-address": () => template("Tilt level", (c) => c.replaceAll("0x68", "0x69").replace(/mpu\.begin\(\)/g, "mpu.begin(0x69)")),
  "oled:i2c-address": () => template("Distance display", (c) => c.replaceAll("0x3C", "0x3D")),
  "lcd-i2c:i2c-address": () => sensor("lcd-i2c", "s.VCC b.5V, s.GND b.GND1, s.SDA b.A4, s.SCL b.A5", UNO, askI2c("LiquidCrystal_I2C.h", "LiquidCrystal_I2C lcd(0x3F, 16, 2);\nvoid setup(){ lcd.init(); lcd.backlight(); lcd.print(\"Hi\"); } void loop(){}")),
  "lcd-i2c:lcd-contrast": () => bench(UNO, [["s", "lcd-i2c", { address: "0x27", contrast: 0.1 }]], "s.VCC b.5V, s.GND b.GND1, s.SDA b.A4, s.SCL b.A5"),
  "led:led-no-resistor": () => sensor("led", "s.A b.5V, s.K b.GND1"), "led:led-reversed": () => bench(UNO, [["l", "led"], ["r", "resistor", { ohms: 220 }]], "b.5V r.1, r.2 l.K, l.A b.GND1"),
  "rgb-led:common-open": () => bench(UNO, [["l", "rgb-led"], ["r", "resistor", { ohms: 220 }]], "b.D9 r.1, r.2 l.R"), "rgb-led:common-wrong": () => bench(UNO, [["l", "rgb-led", { common: "anode" }], ["r", "resistor", { ohms: 220 }]], "b.D9 r.1, r.2 l.R, l.COM b.GND1"),
  "seven-segment:common-open": () => bench(UNO, [["l", "seven-segment"], ["r", "resistor", { ohms: 220 }]], "b.D9 r.1, r.2 l.a"), "seven-segment:common-wrong": () => bench(UNO, [["l", "seven-segment", { common: "anode" }], ["r", "resistor", { ohms: 220 }]], "b.D9 r.1, r.2 l.a, l.COM1 b.GND1"),
  "buzzer-active:buzzer-reversed": () => sensor("buzzer-active", "s.N b.D8, s.P b.GND1", UNO, blink(8)),
  "l298n:ground-apart": () => bench(UNO, [["s", "l298n"], ["v", "battery-9v"]], "s.12V v.+, s.GND v.-, s.IN1 b.D9"), "l298n:motor-on-board": () => sensor("l298n", "s.12V b.5V, s.GND b.GND1, s.IN1 b.D9"),
  "l298n:jumper-on": () => bench(UNO, [["s", "l298n"], ["v", "battery-9v"]], "s.12V v.+, s.GND v.-, s.GND b.GND1, s.ENA b.D5", "void setup(){ pinMode(5, OUTPUT); } void loop(){ analogWrite(5, 100); delay(20); }"),
  "battery-aa:vin-low": () => bench(UNO, [["v", "battery-aa", { cells: "4" }]], "v.+ b.VIN, v.- b.GND1"), "battery-aa:ground-apart": () => bench(UNO, [["s", "servo"], ["v", "battery-aa", { cells: "4" }]], "s.VCC v.+, s.GND v.-, s.SIG b.D9"),
  "buck:part-overvolt": () => bench(UNO, [["s", "servo"], ["c", "buck", { volts: 9 }], ["v", "bench-supply", { volts: 12, amps: 1 }]], "v.+ c.IN+, v.- c.IN-, s.VCC c.OUT+, s.GND c.OUT-, s.SIG b.D9, c.OUT- b.GND1"),
  "buck:buck-low": () => bench(UNO, [["s", "servo"], ["c", "buck", { volts: 5 }], ["v", "battery-aa", { cells: "3" }]], "v.+ c.IN+, v.- c.IN-, s.VCC c.OUT+, s.GND c.OUT-, s.SIG b.D9, c.OUT- b.GND1"),
  "buck:buck-ends": () => bench(UNO, [["s", "servo"], ["c", "buck", { volts: 5 }], ["v", "battery-9v"]], "v.+ c.OUT+, v.- c.OUT-, s.VCC c.IN+, s.GND c.IN-, s.SIG b.D9, c.OUT- b.GND1"),
  "npn:base-no-resistor": () => bench(UNO, [["q", "npn"]], "b.D9 q.B, q.E b.GND1, q.C b.D7", blink(9)),
  "npn:npn-legs": () => bench(UNO, [["q", "npn"], ["r", "resistor", { ohms: 1000 }], ["m", "dc-motor"], ["v", "battery-aa", { cells: "4" }]], "b.D9 r.1, r.2 q.B, q.C b.GND1, m.1 v.+, m.2 q.E, v.- b.GND1", blink(9)),
  "npn:base-weak": () => bench(UNO, [["q", "npn"], ["r", "resistor", { ohms: 100000 }], ["m", "dc-motor"], ["v", "battery-aa", { cells: "4" }]], "b.D9 r.1, r.2 q.B, q.E b.GND1, m.1 v.+, m.2 q.C, v.- b.GND1", blink(9)),
  "uln2003:part-unpowered": () => bench(UNO, [["d", "uln2003"], ["s", "stepper"]], `${COILS}, ${INS}`), "uln2003:ground-apart": () => bench(UNO, [["d", "uln2003"], ["s", "stepper"], ["v", "battery-aa", { cells: "4" }]], `${COILS}, ${INS}, v.+ d.+, v.- d.-`),
  "uln2003:part-backwards": () => bench(UNO, [["d", "uln2003"], ["s", "stepper"]], `${COILS}, ${INS}, d.+ b.GND1, d.- b.5V`),
  "stepper:stepper-order": () => steps("8, 9, 10, 11", 12), "stepper:stepper-fast": () => steps("8, 10, 9, 11", 60),
  "stepper:motor-on-pin": () => bench(UNO, [["s", "stepper"]], "b.D8 s.1, b.D9 s.2, b.D10 s.3, b.D11 s.4, b.5V s.5"),
  "ir-receiver:part-unpowered": () => sensor("ir-receiver", "s.OUT b.D2"), "ir-receiver:part-backwards": () => sensor("ir-receiver", "s.VCC b.GND1, s.GND b.5V, s.OUT b.D2"), "ir-receiver:pin-overvolt": () => sensor("ir-receiver", "s.VCC b.VBUS, s.GND b.GND1, s.OUT b.GP16", PICO),
  "lcd-1602:lcd-rw": () => sensor("lcd-1602", `${LCD}, s.V0 b.GND1`, UNO, lcdCode(PINS)), "lcd-1602:lcd-contrast": () => sensor("lcd-1602", `${LCD}, s.RW b.GND1`, UNO, lcdCode(PINS)), "lcd-1602:lcd-pins": () => sensor("lcd-1602", `${LCD}, s.RW b.GND1, s.V0 b.GND1`, UNO, lcdCode("12, 11, 2, 3, 4, 5")),
};
/** What the TA says about a bench, standing still and running. */
const told = (d: ProjectDoc): string[] => { const rules = coach(d).map((a) => a.rule as string); const sim = new Simulation(d); sim.advance(1500); return [...rules, ...sim.snapshot().findings.map((f) => f.rule)]; };

describe("every part has a page", () => {
  test.each(PARTS.map((p) => [p.type]))("%s", (type) => {
    const p = PAGES[type];
    expect(p, "no page").toBeDefined();
    expect(p.use.length).toBeGreaterThan(20); expect(p.use.length).toBeLessThan(170);
    expect(p.mistakes.length).toBeGreaterThanOrEqual(2); expect(p.mistakes.length).toBeLessThanOrEqual(4);
    expect(p.inside.length).toBeGreaterThan(0); expect(p.real.length).toBeGreaterThan(0); expect(p.example.see).toBeTruthy();
    if (p.example.boards?.length) expect(p.example.why).toBeTruthy();
    for (const m of p.mistakes) for (const t of [m.what, m.see, m.fix]) expect(t.length, t).toBeLessThan(170);
  });
  test("and there are no pages for parts that don't exist", () => expect(Object.keys(PAGES).filter((t) => !PARTS.some((p) => p.type === t))).toEqual([]));
});
describe("the TA reports the mistakes the pages describe", () => {
  const all = Object.entries(PAGES).flatMap(([type, p]) => p.mistakes.filter((m) => m.rule).map((m) => [`${type}:${m.rule}`]));
  test.each(all)("%s", (key) => { expect(MADE[key], "never built").toBeDefined(); expect(told(MADE[key]())).toContain(key.split(":")[1]); });
});
describe("wiring advice", () => {
  test.each(PARTS.flatMap((p) => BOARD_TYPES.map((b) => [p.type, b] as [string, string])))("%s on %s", (type, board) => {
    const w = wiringFor(type, board), b = boardSpec(boardSpec(type) ? type : board)!, said = JSON.stringify(w);
    expect(w.rows.length).toBeGreaterThan(0);
    expect(said).not.toMatch(/undefined|null|NaN/);
    // Signals on a 3.3V board never get 5V, and pins are called what that board calls them.
    const names = new Set([...b.io, ...b.inner]), exact = w.rows.flatMap((r) => (r.check && "pins" in r.check ? r.check.pins : []));
    if (type !== "mcp3008") for (const p of exact) expect(names.has(p), p).toBe(true);
    if (b.vcc < 5) { expect(JSON.stringify(w.rows)).not.toMatch(/\bpin \d/); for (const r of w.rows) if (/^5V|VBUS|VIN/.test(r.to) && r.check) expect(r.check, r.leg).toMatchObject({ on: "5V" }); if (type === "lcd-i2c" && b.chip !== "bcm2711") expect(w.note).toMatch(/10 kΩ/); }
  });
  test("an echo is brought down on every 3.3V board", () => { for (const b of [PICO, ESP, PI]) expect(JSON.stringify(wiringFor("hc-sr04", b))).toMatch(/1 kΩ[^]*2 kΩ/); expect(JSON.stringify(wiringFor("hc-sr04", UNO))).not.toMatch(/kΩ/); });
  test("a 9V battery only goes to a board pin that takes it", () => { for (const b of [PICO, PI]) expect(wiringFor("battery-9v", b).rows[0].to).toBe("A motor driver's 12V pin"); expect(wiringFor("battery-9v", UNO).rows[0].to).toMatch(/^VIN/); });
});
test("which board an example uses", () => {
  expect(exampleBoard("servo", PICO)).toBe(PICO); expect(exampleBoard("touch-pad", PICO)).toBe(ESP); expect(exampleBoard("lcd-i2c", "arduino-nano")).toBe("arduino-nano");
  expect(exampleBoard("lcd-i2c", ESP)).toBe(UNO); expect(exampleBoard("battery-9v", PI)).toBeNull(); expect(exampleBoard(PI, UNO)).toBe(PI);
});
