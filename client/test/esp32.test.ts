import type { ProjectDoc } from "@protolab/shared";
import { describe, expect, test } from "vitest";
import { pinsOf } from "../src/circuit/codePins";
import { newProjectDoc, speak } from "../src/lib/starter";
import { compile } from "../src/runtime/cpp/compile";
import { ESP32 } from "../src/runtime/cpp/target";
import { Simulation } from "../src/runtime/simulation";

const ESP = "esp32-devkit", UNO = "arduino-uno";
type P = [id: string, type: string, props?: Record<string, string | number | boolean>];
const bench = (board: string, parts: P[] = [], wires: string[] = []): ProjectDoc => {
  const doc = newProjectDoc(board), id = doc.parts[0].id, at = (r: string) => { const [part, pin] = r.split("."); return { part: part === "b" ? id : part, pin }; };
  return { ...doc, parts: [doc.parts[0], ...parts.map(([pid, type, props], i) => ({ id: pid, type, x: 40, y: i * 12, rotation: 0 as const, props: props ?? {} }))], wires: wires.map((w, i) => { const [a, b] = w.split(" "); return { id: `w${i}`, from: at(a), to: at(b), color: "red" }; }) } as ProjectDoc;
};
const cpp = (doc: ProjectDoc, content: string): ProjectDoc => ({ ...doc, files: [{ name: "sketch.ino", language: "cpp", content }] });
const py = (doc: ProjectDoc, code: string): ProjectDoc => { const d = speak(doc, "python"); return { ...d, files: [{ ...d.files[0], content: `from machine import *\nimport time\n${code}\n` }] }; };
const run = (doc: ProjectDoc, ms = 100) => { const sim = new Simulation(doc); sim.advance(ms); return sim; };
const rules = (sim: Simulation) => sim.snapshot().findings.map((f) => f.rule);
const prints = (board: string, ...lines: string[]) => { const sim = run(cpp(bench(board), `void setup() {\n  Serial.begin(115200);\n${lines.join("\n")}\n}\nvoid loop() {}`), 300); expect(sim.error).toBeNull(); return sim.takeSerial().trim().split(/\r?\n/).join(" "); };

describe("the same C++ on two chips", () => {
  test.each([
    ["int x = 32767; x++; Serial.println(x);", "-32768", "32768"],
    ["Serial.println(200 * 200);", "-25536", "40000"],
    ["unsigned int x = 0; x--; Serial.println(x);", "65535", "4294967295"],
    ["int x = 2147483647; x++; Serial.println(x);", "0", "-2147483648"],
    ["short x = 32767; x++; Serial.println(x);", "-32768", "-32768"],
    ["short x = 32767; Serial.println(x + 1);", "-32768", "32768"],
    ["Serial.println(sizeof(int)); Serial.println(sizeof(long)); Serial.println(sizeof(double));", "2 4 4", "4 4 8"],
    ["const char* names[] = {\"a\", \"b\", \"c\"}; Serial.println(sizeof(names) / sizeof(names[0]));", "3", "3"],
    ["double d = 1.0 / 3; Serial.println(d, 9);", "0.333333343", "0.333333333"],
    ["float f = 0.1; Serial.println(f == 0.1);", "1", "0"],
    ["float f = 0.1f; Serial.println(f == 0.1f);", "1", "1"],
    ["Serial.println(7 / 2); Serial.println(7 / 2.0);", "3 3.50", "3 3.50"],
    ["Serial.println(1 << 16);", "0", "65536"],
    ["Serial.println(0xFFFF + 1);", "0", "65536"],
    ["Serial.println(min(40000, 50000) + max(1, 2));", "40002", "40002"],
    ["Serial.println(sqrt(2.0) * 2, 4); Serial.println(map(512, 0, 1023, 0, 255));", "2.8284 127", "2.8284 127"],
    ["byte b = 250; b += 10; Serial.println(b); Serial.println(-1, HEX);", "4 FFFFFFFF", "4 FFFFFFFF"],
  ])("%s", (code, uno, esp) => { expect(prints(UNO, code)).toBe(uno); expect(prints(ESP, code)).toBe(esp); });
  test("messages use the chip's own words for a type", () => { expect(() => compile("void setup() { String s = 5; } void loop() {}", ESP32)).toThrow("this is int"); });
  test("a big array fits an ESP32 but not an Uno", () => { const code = "int a[5000]; void setup() {} void loop() {}"; expect(() => compile(code)).toThrow("2048 bytes"); expect(() => compile(code, ESP32)).not.toThrow(); });
});

describe("what an ESP32 has", () => {
  const says = (code: string) => { try { compile(code, ESP32); return ""; } catch (e) { return (e as Error).message; } }, body = (line: string) => `void setup() {\n${line}\n}\nvoid loop() {}`;
  test.each([
    ["#include <WiFi.h>\n" + body(""), "Wi-Fi"], ["#include <Servo.h>\n" + body(""), "ESP32Servo.h"], [body("ledcSetup(0, 5000, 8);"), "ledcAttach(pin"], [body("ledcAttachPin(2, 0);"), "ledcAttach(pin"],
    [body("dacWrite(25, 100);"), "analog outputs"], [body("WiFi.begin();"), "Wi-Fi"], ["Servo s;\n" + body(""), "#include <ESP32Servo.h>"], [body("Serial.println(A1);"), "A1"],
  ])("explains %j", (code, part) => expect(says(code)).toContain(part));
  test("on an Uno its functions say which board they need", () => { for (const [code, part] of [["int x = touchRead(4);", "ESP32"], ["pinMode(2, INPUT_PULLDOWN);", "INPUT_PULLUP"]]) expect(() => compile(body(code))).toThrow(part); expect(() => compile("#include <ESP32Servo.h>\n" + body(""))).toThrow("Servo.h"); expect(() => compile("#include <Wire.h>\n" + body("Wire.begin(4, 5);"))).toThrow("A4 and A5"); });
  test("reads its pins from the code", () => {
    const uses = (code: string) => pinsOf(cpp(bench(ESP), code));
    expect(uses(body("pinMode(4, OUTPUT); analogRead(34); touchRead(T0); ledcAttach(18, 5000, 8);"))).toMatchObject({ outputs: [4, 18], inputs: [4, 34], known: true });
    expect(uses("#include <Wire.h>\n" + body("Wire.begin();"))).toMatchObject({ bus: [21, 22] });
    expect(uses("#include <Wire.h>\nconst int D = 32;\n" + body("Wire.begin(D, 33);"))).toMatchObject({ bus: [32, 33] });
  });
});

const LED: P[] = [["l", "led"], ["r", "resistor", { ohms: 220 }]], LIT = (pin: string) => [`b.${pin} r.1`, "r.2 l.A", "l.K b.GND1"];
describe("ESP32 pins in C++", () => {
  const glow = (sim: Simulation) => sim.snapshot().leds.l?.brightness ?? 0;
  test("digitalWrite lights an LED at a safe current", () => { const sim = run(cpp(bench(ESP, LED, LIT("GPIO23")), "void setup() { pinMode(23, OUTPUT); digitalWrite(23, HIGH); } void loop() {}")), a = sim.snapshot().leds.l.current; expect(a).toBeGreaterThan(0.002); expect(a).toBeLessThan(0.01); expect(rules(sim)).toEqual([]); });
  test("a pin nobody made an output stays off, with a reason", () => { const sim = run(cpp(bench(ESP, LED, LIT("GPIO23")), "void setup() { digitalWrite(23, HIGH); } void loop() {}")); expect(glow(sim)).toBe(0); expect(rules(sim)).toContain("not-output"); });
  test("analogWrite and ledcWrite both fade", () => {
    const at = (code: string) => glow(run(cpp(bench(ESP, LED, LIT("GPIO23")), `void setup() { ${code} } void loop() {}`)));
    const full = at("analogWrite(23, 255);"), half = at("analogWrite(23, 128);");
    expect(half).toBeLessThan(full); expect(half).toBeGreaterThan(0); expect(at("ledcAttach(23, 5000, 8); ledcWrite(23, 128);")).toBeCloseTo(half, 1); expect(at("ledcAttach(23, 5000, 10); ledcWrite(23, 1023);")).toBeCloseTo(full, 1);
  });
  test("ledcWrite without ledcAttach, and settings that can't work, say so", () => {
    const got = (code: string) => rules(run(cpp(bench(ESP), `void setup() { ${code} } void loop() {}`)));
    expect(got("ledcWrite(0, 128);")).toEqual(["ledc-not-attached"]); expect(got("ledcAttach(4, 40000, 12);")).toEqual(["ledc-limit"]);
  });
  test("GPIO34 can't switch and has no pull-up", () => {
    const got = (code: string) => rules(run(cpp(bench(ESP, LED, LIT("GPIO34")), `void setup() { ${code} } void loop() {}`)));
    expect(got("pinMode(34, OUTPUT); digitalWrite(34, HIGH);")).toEqual(["input-only"]); expect(got("pinMode(34, INPUT_PULLUP);")).toEqual(["no-pull"]); expect(got("analogWrite(34, 99);")).toEqual(["input-only"]);
  });
  const knob = (v: number, code: string) => { const sim = new Simulation(cpp(bench(ESP, [["k", "potentiometer"]], ["b.3V3 k.1", "b.GND1 k.2", "b.GPIO34 k.W"]), `void setup() { Serial.begin(115200); ${code} } void loop() {}`)); sim.interact("k", { turn: v }); sim.advance(200); return sim; };
  test("analog readings go to 4095", () => {
    const read = (v: number, code = "Serial.print(analogRead(34));") => Number(knob(v, code).takeSerial());
    const ends = [read(0), read(1)].sort((a, b) => a - b); expect(ends[0]).toBeLessThan(5); expect(ends[1]).toBeGreaterThan(4080);
    expect(Math.abs(read(0.5) - 2048)).toBeLessThan(40); expect(Math.abs(read(0.5, "Serial.print(analogReadMilliVolts(34));") - 1650)).toBeLessThan(40); expect(Math.abs(read(0.5, "analogReadResolution(10); Serial.print(analogRead(34));") - 512)).toBeLessThan(12);
    expect(rules(knob(0.5, "analogSetAttenuation(ADC_0db); Serial.print(analogRead(34));"))).toContain("adc-range");
  });
  test("a pin that can't measure, or doesn't exist, stops with the reason", () => {
    const err = (code: string) => run(cpp(bench(ESP), `void setup() {\n${code}\n} void loop() {}`)).error;
    expect(err("analogRead(23);")).toMatchObject({ line: 2, message: expect.stringContaining("GPIO2, 4, 12 to 15, 25 to 27, 32 to 36 and 39") });
    expect(err("pinMode(6, OUTPUT);")!.message).toContain("memory"); expect(err("pinMode(0, INPUT);")!.message).toContain("BOOT"); expect(err("pinMode(20, INPUT);")!.message).toContain("no GPIO20"); expect(err("touchRead(23);")!.message).toContain("can't feel a touch");
  });
});

describe("Python on an ESP32", () => {
  const out = (code: string, doc = bench(ESP)) => { const sim = run(py(doc, code), 300); expect(sim.error).toBeNull(); return sim.takeSerial().trim(); }, err = (code: string) => run(py(bench(ESP), code)).error?.message;
  test("the board describes itself", () => { expect(out("import sys\nprint(sys.platform, time.time(), time.localtime()[0], freq())")).toBe("esp32 0 2000 160000000"); });
  test.each([
    ['Pin("LED", Pin.OUT)', "Pin(2, Pin.OUT)"], ["Pin(34, Pin.OUT)", "can only read"], ["Pin(7, Pin.OUT)", "memory"], ["PWM(Pin(35))", "can only read"], ["ADC(Pin(23))", "can't measure voltage"], ["TouchPad(Pin(23))", "can't feel a touch"],
    ["Timer(period=10, callback=print)", "0 to 3"], ["PWM(Pin(4)).duty(2000)", "0 to 1023"], ["import network", "Wi-Fi isn't in ProtoLab yet"], ["I2C(0, scl=Pin(34), sda=Pin(21))", "can only read"],
  ])("%s", (code, part) => expect(err(code)).toContain(part));
  test("the Pico keeps to its own set", () => { const pico = (code: string) => run({ ...newProjectDoc("raspberry-pi-pico"), files: [{ name: "main.py", language: "python", content: `from machine import *\n${code}\n` }] }).error?.message; expect(pico("PWM(Pin(4)).duty(5)")).toContain("duty_u16"); expect(pico("ADC(26).read()")).toContain("read_u16"); expect(pico("TouchPad(Pin(4))")).toContain("TouchPad"); });
  test("a new PWM pin starts half on", () => { expect(out("p = PWM(Pin(4))\nprint(p, p.duty(), p.freq())\np.duty(1023)\nprint(p.duty_u16())")).toBe("PWM(Pin(4), freq=5000, duty=512) 512 5000\n65535"); });
  test("each pin keeps its own frequency", () => { const sim = run(py(bench(ESP), "a = PWM(Pin(4), freq=1000)\nb = PWM(Pin(5), freq=2000)\nprint(a.freq(), b.freq())"), 200); expect(sim.takeSerial().trim()).toBe("1000 2000"); expect(rules(sim)).toEqual([]); });
  const knob = (code: string) => { const sim = new Simulation(py(bench(ESP, [["k", "potentiometer"]], ["b.3V3 k.1", "b.GND1 k.2", "b.GPIO34 k.W"]), code)); sim.interact("k", { turn: 0.5 }); sim.advance(200); expect(sim.error).toBeNull(); return sim; };
  test("the usual range tops out near 1 V until it is widened", () => {
    const narrow = knob("a = ADC(Pin(34))\nprint(a.read_u16(), a.read())"); expect(narrow.takeSerial().trim()).toBe("65535 4095"); expect(rules(narrow)).toEqual(["adc-range"]);
    const wide = knob("a = ADC(Pin(34), atten=ADC.ATTN_11DB)\nprint(a.read(), a.read_uv())"), [r, uv] = wide.takeSerial().trim().split(" ").map(Number); expect(Math.abs(r - 2048)).toBeLessThan(40); expect(Math.abs(uv - 1_650_000)).toBeLessThan(40_000); expect(rules(wide)).toEqual([]);
  });
  test("reads its pins from the code", () => { expect(pinsOf(py(bench(ESP), "i = I2C(0)\nt = TouchPad(Pin(4))\na = ADC(Pin(32))\np = PWM(Pin(5))"))).toMatchObject({ bus: [19, 18], inputs: [4, 32], outputs: [5] }); });
});

describe("the 5V trap", () => {
  test("5V kills an ESP32 pin", () => { const sim = run(cpp(bench(ESP, [], ["b.VIN b.GPIO23"]), "void setup() {} void loop() {}"), 100); expect(sim.snapshot().dead).toEqual(["GPIO23"]); });
});
