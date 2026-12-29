import type { Part, ProjectDoc, Wire } from "@protolab/shared";
import { describe, expect, test } from "vitest";
import { coach } from "../src/circuit/coach";
import { checkCircuit } from "../src/circuit/rules";
import { solveDoc } from "../src/circuit/solveDoc";
import { Simulation } from "../src/runtime/simulation";
import { doc, part, wire } from "./fixtures";

const uno = part("uno", "arduino-uno", 0, 0);
const rig = (parts: Part[], pairs: string[], code?: string): ProjectDoc => doc([uno, ...parts], pairs.map((p, i): Wire => { const [a, b] = p.split(" "); return wire(`w${i}`, a, b); }), code);
const run = (d: ProjectDoc, ms: number) => { const s = new Simulation(d); s.advance(ms); expect(s.error).toBeNull(); return s; };
const rules = (d: ProjectDoc) => checkCircuit(d).map((f) => f.rule);
const live = (s: Simulation) => s.snapshot().findings.map((f) => f.rule);
const last = (s: Simulation) => s.takeSerial().trim().split("\r\n").at(-1);

const servoOn = (pin: string, body: string, id = "sv") => ({ parts: [part(id, "servo", 40, 0)], wires: [`uno.${pin} ${id}.SIG`, `uno.5V ${id}.VCC`, `uno.GND1 ${id}.GND`], code: `#include <Servo.h>\nServo s;\nvoid setup(){ s.attach(${pin.slice(1)}); ${body} }\nvoid loop(){}` });
describe("servo", () => {
  test("takes real time to reach its angle, on the board's own 5V", () => {
    const r = servoOn("D9", "s.write(180);"), s = run(rig(r.parts, r.wires, r.code), 60);
    expect(s.snapshot().live.sv.angle).toBeGreaterThan(100); expect(s.snapshot().live.sv.angle).toBeLessThan(140);
    s.advance(200);
    expect(s.snapshot().live.sv.angle).toBeCloseTo(180, 0);
    expect(live(s)).toEqual([]); expect(s.snapshot().restarts).toBe(0);
  });
  test("reads back its angle, and stays put when detached", () => {
    const s = run(rig(servoOn("D6", "").parts, servoOn("D6", "").wires, "#include <Servo.h>\nServo s;\nvoid setup(){ Serial.begin(9600); s.attach(6); s.write(45); Serial.println(s.read()); delay(300); s.detach(); s.write(170); }\nvoid loop(){}"), 800);
    expect(last(s)).toBe("45"); expect(s.snapshot().live.sv.angle).toBeCloseTo(45, 0);
  });
  test("the signal wire has to be on the right pin, and the grounds joined", () => {
    const r = servoOn("D9", "s.write(0);");
    expect(run(rig(r.parts, ["uno.D8 sv.SIG", ...r.wires.slice(1)], r.code), 500).snapshot().live.sv.angle).toBe(90);
    const apart = rig([...r.parts, part("ps", "bench-supply", 60, 0, { volts: 5, amps: 1 })], ["uno.D9 sv.SIG", "ps.+ sv.VCC", "ps.- sv.GND"], r.code);
    expect(run(apart, 500).snapshot().live.sv.angle).toBe(90);
    expect(rules(apart)).toEqual(["ground-apart"]);
    const [a] = coach(apart);
    expect(a.moves).toHaveLength(1);
    expect(coach(a.moves[0].doc)).toEqual([]);
    expect(run(a.moves[0].doc, 500).snapshot().live.sv.angle).toBeCloseTo(0, 0);
  });
  test("pins 9 and 10 stop fading, and others don't", () => {
    const code = (pin: number) => `#include <Servo.h>\nServo s;\nvoid setup(){ s.attach(7); analogWrite(${pin}, 100); }\nvoid loop(){}`, r = servoOn("D7", "");
    const nine = run(rig(r.parts, r.wires, code(9)), 50), six = run(rig(r.parts, r.wires, code(6)), 50);
    expect(live(nine)).toEqual(["servo-pwm"]); expect(nine.snapshot().pins.D9.duty).toBeUndefined();
    expect(live(six)).toEqual([]); expect(six.snapshot().pins.D6.duty).toBeDefined();
  });
  test("can't take its power from a pin", () => {
    const d = rig([part("sv", "servo", 40, 0)], ["uno.D8 sv.VCC", "uno.GND1 sv.GND", "uno.D9 sv.SIG"]);
    expect(rules(d)).toEqual(["motor-on-pin"]);
  });
});

const three = (move: string) => rig([1, 2, 3].map((n) => part(`s${n}`, "servo", 40 * n, 0)), [1, 2, 3].flatMap((n) => [`uno.D${n + 2} s${n}.SIG`, `uno.5V s${n}.VCC`, `uno.GND1 s${n}.GND`]),
  `#include <Servo.h>\nServo a, b, c;\nvoid setup(){ Serial.begin(9600); Serial.println("start"); a.attach(3); b.attach(4); c.attach(5); }\nvoid loop(){ ${move} }`);
describe("overload", () => {
  test("three servos moving together restart the board; one after another they don't", () => {
    const s = run(three("a.write(0); b.write(0); c.write(0); delay(500); a.write(180); b.write(180); c.write(180); delay(500);"), 3000), t = s.snapshot();
    expect(t.restarts).toBeGreaterThan(0); expect(live(s)).toEqual(["supply-overload"]); expect(t.halted).toBe(false);
    expect(s.takeSerial().split("start").length - 1).toBeGreaterThan(1);
    expect(run(three("a.write(0); delay(400); b.write(0); delay(400); c.write(0); delay(400); a.write(90); delay(400); b.write(90); delay(400); c.write(90); delay(400);"), 5000).snapshot().restarts).toBe(0);
  });
  test("a restart clears the clock, the pins and the variables", () => {
    const s = run(rig([part("m", "dc-motor", 40, 0), part("sw", "pushbutton", 60, 0)], ["uno.5V sw.1a", "sw.2a m.1", "uno.GND1 m.2"], "int n = 0;\nvoid setup(){ Serial.begin(9600); pinMode(13, OUTPUT); digitalWrite(13, HIGH); }\nvoid loop(){ n++; Serial.println(millis()); delay(100); }"), 2000);
    expect(Number(last(s))).toBeGreaterThan(1500);
    s.interact("sw", { pressed: true }); s.advance(100);
    expect(s.snapshot().starting).toBe(true); expect(s.snapshot().pins.D13).toBeUndefined();
    s.interact("sw", { pressed: false }); s.takeSerial(); s.advance(1500);
    expect(s.snapshot().starting).toBe(false); expect(Number(last(s))).toBeLessThan(700); expect(s.snapshot().restarts).toBe(1);
  });
  test("a motor on 5V is an overload, but a wire across it is still a short", () => {
    const motor = rig([part("m", "dc-motor", 40, 0)], ["uno.5V m.1", "uno.GND1 m.2"]);
    expect(rules(motor)).toEqual(["supply-overload"]);
    const s = run({ ...motor, wires: [...motor.wires, wire("x", "uno.5V", "uno.GND2")] }, 100);
    expect(s.halted).toBe(true); expect(live(s)).toEqual(["short-circuit"]);
  });
  test("a motor on a pin is called out", () => {
    const d = rig([part("m", "dc-motor", 40, 0)], ["uno.D9 m.1", "uno.GND1 m.2"]);
    expect(rules(d)).toEqual(["motor-on-pin"]);
  });
});

const driven = (code: string, extra: string[] = [], props = { ena: "off", enb: "on" }) => rig([part("bat", "battery-9v", 60, 40), part("d", "l298n", 30, 40, props), part("m", "dc-motor", 20, 40)],
  ["bat.+ d.12V", "bat.- d.GND", "uno.GND2 d.GND", "uno.D7 d.IN1", "uno.D8 d.IN2", "d.OUT1 m.1", "d.OUT2 m.2", ...(props.ena === "off" ? ["uno.D9 d.ENA"] : []), ...extra], code);
const go = (a: number, b: number, pwm: string) => `void setup(){ pinMode(7, OUTPUT); pinMode(8, OUTPUT); pinMode(9, OUTPUT); digitalWrite(7, ${a}); digitalWrite(8, ${b}); ${pwm} }\nvoid loop(){}`;
describe("motor and driver", () => {
  test("a battery alone turns a motor, either way round", () => {
    const only = (a: string, b: string) => { const s = new Simulation(doc([part("bat", "battery-9v", 0, 0), part("m", "dc-motor", 20, 0)], [wire("a", "bat.+", a), wire("b", "bat.-", b)])); s.advance(1000); return s.snapshot().live.m.speed; };
    expect(only("m.1", "m.2")).toBeGreaterThan(0.8); expect(only("m.2", "m.1")).toBeLessThan(-0.8);
  });
  test("speed follows PWM and direction follows IN1 and IN2", () => {
    const speed = (a: number, b: number, pwm: string) => run(driven(go(a, b, pwm)), 1200).snapshot().live.m.speed;
    const full = speed(1, 0, "analogWrite(9, 255);"), half = speed(1, 0, "analogWrite(9, 128);");
    expect(full).toBeGreaterThan(0.7); expect(half).toBeGreaterThan(0.15); expect(half).toBeLessThan(full * 0.7);
    expect(speed(0, 1, "analogWrite(9, 255);")).toBeCloseTo(-full, 1);
    expect(speed(1, 0, "")).toBe(0); expect(speed(1, 1, "analogWrite(9, 255);")).toBe(0);
  });
  test("correct wiring brings no complaints", () => {
    const d = driven(go(1, 0, "analogWrite(9, 200);"));
    expect(rules(d)).toEqual([]); expect(coach(d)).toEqual([]);
    const s = run(d, 1500); expect(live(s)).toEqual([]); expect(s.snapshot().restarts).toBe(0);
  });
  test("without a shared GND the inputs mean nothing", () => {
    const d = driven(go(1, 0, "analogWrite(9, 255);")); d.wires = d.wires.filter((w) => w.id !== "w2");
    expect(rules(d)).toEqual(["ground-apart"]);
    expect(run(d, 500).snapshot().live.m.speed).toBe(0);
    expect(coach(coach(d)[0].moves[0].doc)).toEqual([]);
  });
  test("no battery, the jumper, and the board's 5V", () => {
    const d = driven(go(1, 0, "analogWrite(9, 255);")), bare = { ...d, wires: d.wires.filter((w) => w.id !== "w0") };
    expect(rules(bare)).toEqual(["part-unpowered"]);
    const jumper = driven(go(1, 0, "analogWrite(9, 128);"), ["uno.D9 d.ENA"], { ena: "on", enb: "on" });
    expect(rules(jumper)).toEqual(["jumper-on"]);
    expect(rules(coach(jumper)[0].moves[0].doc)).toEqual([]);
    const five = rig([part("d", "l298n", 30, 40), part("m", "dc-motor", 20, 40)], ["uno.5V d.12V", "uno.GND1 d.GND", "uno.D7 d.IN1", "uno.D8 d.IN2", "d.OUT1 m.1", "d.OUT2 m.2"]);
    expect(rules(five)).toContain("motor-on-board");
  });
  test("makes its own 5V", () => expect(solveDoc(driven("void setup(){} void loop(){}")).voltage("d", "5V")).toBeCloseTo(5, 1));
});

const PING = `void setup(){ Serial.begin(9600); pinMode(7, OUTPUT); pinMode(8, INPUT); }
void loop(){ digitalWrite(7, LOW); delayMicroseconds(2); digitalWrite(7, HIGH); delayMicroseconds(10); digitalWrite(7, LOW); long us = pulseIn(8, HIGH, 30000); Serial.println(us); delay(60); }`;
const sonar = (code = PING, wires = ["uno.5V us.VCC", "uno.GND1 us.GND", "uno.D7 us.TRIG", "uno.D8 us.ECHO"]) => rig([part("us", "hc-sr04", 40, 0)], wires, code);
describe("distance sensor", () => {
  test("the echo lasts as long as the distance says", () => {
    const s = new Simulation(sonar());
    for (const cm of [2, 20, 100, 400]) { s.interact("us", { cm }); s.advance(200); s.takeSerial(); s.advance(200); const us = Number(last(s)); expect(Math.abs(us - cm * 58.3)).toBeLessThan(12); }
    s.interact("us", { cm: 500 }); s.advance(200); s.takeSerial(); s.advance(200);
    expect(last(s)).toBe("0"); expect(live(s)).toEqual([]);
  });
  test("waiting a full second for nothing doesn't freeze the page or skip ahead", () => {
    const s = new Simulation(sonar("void setup(){ Serial.begin(9600); pinMode(8, INPUT); }\nvoid loop(){ Serial.println(pulseIn(8, HIGH)); }")), t = performance.now();
    for (let i = 0; i < 30; i++) { s.advance(16); expect(s.timeMs).toBeLessThan(16 * (i + 1) + 1); }
    expect(s.takeSerial()).toBe(""); s.advance(700); expect(s.takeSerial()).toContain("0");
    expect(performance.now() - t).toBeLessThan(700);
  });
  test("pulseIn times PWM as well", () => {
    const s = run(rig([], ["uno.D9 uno.D8"], "void setup(){ Serial.begin(9600); pinMode(8, INPUT); analogWrite(9, 64); }\nvoid loop(){ Serial.println(pulseIn(8, HIGH)); delay(20); }"), 200);
    expect(Math.abs(Number(last(s)) - (64 / 255) * (1e6 / 490))).toBeLessThan(5);
  });
  test("swapped, unpowered and underpowered wiring", () => {
    expect(rules(sonar())).toEqual([]); expect(coach(sonar())).toEqual([]);
    const swapped = sonar(PING, ["uno.5V us.VCC", "uno.GND1 us.GND", "uno.D8 us.TRIG", "uno.D7 us.ECHO"]);
    expect(rules(swapped)).toEqual(["echo-swapped"]);
    const fixed = coach(swapped)[0].moves[0].doc;
    expect(rules(fixed)).toEqual([]); expect(Number(last(run(fixed, 300)))).toBeGreaterThan(2000);
    expect(rules(sonar(PING, ["uno.5V us.VCC", "uno.D7 us.TRIG", "uno.D8 us.ECHO"]))).toEqual(["part-unpowered"]);
    expect(rules(sonar(PING, ["uno.3V3 us.VCC", "uno.GND1 us.GND", "uno.D7 us.TRIG", "uno.D8 us.ECHO"]))).toEqual(["part-undervolt"]);
    expect(rules(sonar(PING, ["uno.GND2 us.VCC", "uno.5V us.GND", "uno.D7 us.TRIG", "uno.D8 us.ECHO"]))).toContain("part-backwards");
    expect(rules(doc([part("bat", "battery-9v", 0, 0), part("us", "hc-sr04", 40, 0)], [wire("a", "bat.+", "us.VCC"), wire("b", "bat.-", "us.GND")]))).toEqual(["part-overvolt"]);
  });
});

const climate = (type: string, kind: string, wait = 2000, extra: string[] = ["uno.5V r.1", "r.2 t.DATA"]) => rig([part("t", "dht", 40, 0, { kind }), part("r", "resistor", 50, 0, { ohms: 10_000 })], ["uno.5V t.VCC", "uno.GND1 t.GND", "uno.D2 t.DATA", ...extra],
  `#include <DHT.h>\nDHT dht(2, ${type});\nvoid setup(){ Serial.begin(9600); dht.begin(); }\nvoid loop(){ float t = dht.readTemperature(); Serial.print(t); Serial.print(" "); Serial.println(dht.readHumidity()); delay(${wait}); }`);
describe("temperature sensor", () => {
  test.each([["DHT11", "22.00 45.00"], ["DHT22", "22.00 45.00"]])("%s", (k, text) => { const s = run(climate(k, k), 2500); expect(last(s)).toBe(text); expect(live(s)).toEqual([]); expect(checkCircuit(climate(k, k))).toEqual([]); });
  test("each keeps to its own range and precision", () => {
    const at = (k: string, temp: number) => { const s = new Simulation(climate(k, k)); s.interact("t", { temp, humid: 45 }); s.advance(100); return last(s)!.split(" ")[0]; };
    expect(at("DHT11", 24.6)).toBe("25.00"); expect(at("DHT22", 24.6)).toBe("24.60"); expect(at("DHT11", -10)).toBe("0.00"); expect(at("DHT22", -10)).toBe("-10.00");
  });
  test("the wrong type in the code gives nonsense, and says why", () => { const s = run(climate("DHT11", "DHT22"), 100); expect(last(s)).not.toBe("22.00 45.00"); expect(live(s)).toEqual(["dht-type"]); });
  test("miswired gives nan", () => { const d = climate("DHT11", "DHT11"); d.wires = d.wires.filter((w) => w.id !== "w2"); expect(last(run(d, 100))).toBe("nan nan"); });
  test("asked too often it repeats itself; no pull-up is only a tip", () => {
    expect(live(run(climate("DHT11", "DHT11", 100), 1500))).toEqual(["dht-fast"]);
    const tip = run(climate("DHT11", "DHT11", 2000, []), 100); expect(live(tip)).toEqual(["dht-pullup"]); expect(last(tip)).toBe("22.00 45.00");
  });
});

const motion = (wait: number) => rig([part("p", "pir", 40, 0)], ["uno.5V p.VCC", "uno.GND1 p.GND", "uno.D4 p.OUT"], `void setup(){ Serial.begin(9600); pinMode(4, INPUT); delay(${wait}); }\nvoid loop(){ Serial.println(digitalRead(4)); delay(50); }`);
describe("motion sensor", () => {
  test("warms up, sees a wave, then lets go", () => {
    const s = run(motion(5000), 5500);
    expect(last(s)).toBe("0"); expect(live(s)).toEqual([]);
    s.interact("p", { wave: true }); s.advance(200); expect(last(s)).toBe("1");
    s.advance(2500); expect(last(s)).toBe("1"); s.advance(700); expect(last(s)).toBe("0");
  });
  test("a sketch that doesn't wait is told about the warm-up", () => {
    const s = run(motion(0), 1500); expect(last(s)).toBe("1"); expect(live(s)).toEqual(["pir-warming"]);
    s.interact("p", { wave: true }); s.advance(1500); expect(last(s)).toBe("0");
  });
  test("without power it senses nothing", () => { const d = motion(0); d.wires = d.wires.filter((w) => w.id !== "w0"); expect(rules(d)).toEqual(["part-unpowered"]); });
});
test("motors and distance loops run faster than real time", () => {
  const speed = (d: ProjectDoc) => Math.min(...[0, 1, 2].map(() => { const s = new Simulation(d), t = performance.now(); s.advance(1000); return performance.now() - t; }));
  expect(speed(sonar())).toBeLessThan(700);
  expect(speed(driven("int v = 0;\nvoid setup(){ digitalWrite(7, HIGH); pinMode(7, OUTPUT); pinMode(8, OUTPUT); }\nvoid loop(){ analogWrite(9, v); v = (v + 5) % 256; delay(10); }"))).toBeLessThan(700);
}, 15_000);
