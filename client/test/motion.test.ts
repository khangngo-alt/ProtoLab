import type { ProjectDoc } from "@protolab/shared";
import { describe, expect, test } from "vitest";
import { coach } from "../src/circuit/coach";
import { readRig } from "../src/circuit/hardware";
import { TEMPLATES } from "../src/lib/templates";
import { defOf } from "../src/parts/registry";
import type { Motion } from "../src/ta/chat/plan";
import { respond, type ChatMemory } from "../src/ta/chat/respond";
import { addPart, freeSpot } from "../src/workbench/edit";
import { doc, part, wire } from "./fixtures";

const ask = (d: ProjectDoc, ...lines: string[]) => { let memory: ChatMemory = { past: [] }, r!: ReturnType<typeof respond>; for (const l of lines) { r = respond(l, d, memory); memory = r.memory; } return r; };
interface Kit { without?: string[]; enable?: string; kind?: string; swapMotor?: boolean; jumper?: boolean }
/** Every moving and sensing part, wired up. Motor on a driver with its own battery. */
const kit = ({ without = [], enable = "D5", kind = "DHT11", swapMotor, jumper }: Kit = {}) => {
  const [m1, m2] = swapMotor ? ["fan.2", "fan.1"] : ["fan.1", "fan.2"];
  const d = doc([
    part("uno", "arduino-uno", 0, 0), part("r1", "resistor", 140, 0, { ohms: 220 }), part("led", "led", 150, 0, { color: "red" }), part("pot", "potentiometer", 160, 0, { ohms: 10_000, turn: 0.5 }), part("buz", "buzzer-passive", 170, 0), part("btn", "pushbutton", 180, 0),
    part("arm", "servo", 40, 0), part("eye", "hc-sr04", 60, 0), part("air", "dht", 80, 0, { kind }), part("r2", "resistor", 190, 0, { ohms: 10_000 }), part("pir", "pir", 100, 0), part("drv", "l298n", 40, 40, { ena: jumper ? "on" : "off", enb: "on" }), part("fan", "dc-motor", 80, 40), part("bat", "battery-9v", 100, 40),
  ], [
    wire("a", "uno.D9", "r1.1"), wire("b", "r1.2", "led.A"), wire("c", "led.K", "uno.GND1"), wire("d", "uno.GND1", "pot.1"), wire("e", "uno.5V", "pot.2"), wire("f", "pot.W", "uno.A0"), wire("g", "uno.D8", "buz.P"), wire("h", "buz.N", "uno.GND1"), wire("i", "uno.D10", "btn.1a"), wire("j", "btn.2a", "uno.GND1"),
    wire("k", "uno.D6", "arm.SIG"), wire("l", "uno.5V", "arm.VCC"), wire("m", "uno.GND1", "arm.GND"), wire("n", "uno.5V", "eye.VCC"), wire("o", "uno.GND1", "eye.GND"), wire("p", "uno.D12", "eye.TRIG"), wire("q", "uno.D11", "eye.ECHO"),
    wire("r", "uno.5V", "air.VCC"), wire("s", "uno.GND1", "air.GND"), wire("t", "uno.D2", "air.DATA"), wire("u", "uno.5V", "r2.1"), wire("v", "r2.2", "air.DATA"), wire("w", "uno.5V", "pir.VCC"), wire("x", "uno.GND1", "pir.GND"), wire("y", "uno.D3", "pir.OUT"),
    wire("z", "bat.+", "drv.12V"), wire("a2", "bat.-", "drv.GND"), wire("b2", "uno.GND1", "drv.GND"), wire("c2", "uno.D7", "drv.IN1"), wire("d2", "uno.D4", "drv.IN2"), ...(jumper ? [] : [wire("e2", `uno.${enable}`, "drv.ENA")]), wire("f2", "drv.OUT1", m1), wire("g2", "drv.OUT2", m2),
  ]);
  return { ...d, parts: d.parts.filter((p) => !without.includes(p.id)), wires: d.wires.filter((w) => !without.includes(w.id) && !without.includes(w.from.part) && !without.includes(w.to.part)) };
};

test("reads which pins each part is on", () => {
  const rig = readRig(kit());
  expect(rig.servos).toEqual([{ id: "arm", pin: 6 }]);
  expect(rig.sonars).toEqual([{ id: "eye", trig: 12, echo: 11 }]);
  expect(rig.climates).toEqual([{ id: "air", pin: 2, kind: "DHT11" }]);
  expect(rig.motions).toEqual([{ id: "pir", pin: 3 }]);
  expect(rig.motors).toEqual([{ id: "fan", a: 7, b: 4, side: "ENA", speed: 5, jumper: false }]);
  expect(readRig(kit({ swapMotor: true })).motors).toMatchObject([{ a: 4, b: 7 }]);
  expect(readRig(kit({ without: ["l", "n", "z"] }))).toMatchObject({ servos: [], sonars: [], motors: [] });
  expect(coach(kit())).toEqual([]);
});

const brief = (g: Motion) => g.do === "sweep" ? `sweep ${g.from}-${g.to} ${g.ms}` : g.do === "angle" ? `angle ${g.angle}` : g.do === "steer" ? `steer ${g.kind}` : g.do === "measure" ? `distance ${g.every}` : g.do === "weather" ? `${g.what} ${g.every}`
  : g.do === "spin" ? `spin ${g.speed}` : g.do === "throttle" ? `throttle ${g.kind}` : `${g.off ? "off" : "on"} ${g.on}${["near", "hot", "cold"].includes(g.on) ? ` ${g.limit}` : ""}: ${[...g.lamps, g.buzzer, g.motor].filter(Boolean).join(" ")}`;
const cases: [string, string][] = [
  ["sweep the servo", "sweep 0-180 2000"], ["make the servo go back and forth", "sweep 0-180 2000"], ["sweep the servo slowly", "sweep 0-180 4000"], ["move the servo from 45 to 135 degrees", "sweep 45-135 2000"], ["swing the servo motor from side to side", "sweep 0-180 2000"], ["sweep the servo in 3 seconds", "sweep 0-180 3000"],
  ["set the servo to 90 degrees", "angle 90"], ["turn the servo to 45", "angle 45"], ["move the servo to the middle", "angle 90"], ["point the arm at 120 degrees", "angle 120"], ["put the servo at 0°", "angle 0"],
  ["turn the servo with the knob", "steer knob"], ["control the servo with the potentiometer", "steer knob"], ["the servo should follow the knob", "steer knob"], ["use the knob to move the servo", "steer knob"],
  ["print the distance", "distance 200"], ["show me how far away it is", "distance 200"], ["what's the distance?", "distance 200"], ["read the ultrasonic sensor every second", "distance 1000"], ["measure the distance", "distance 200"],
  ["print the temperature", "temperature 2000"], ["print the humidity", "humidity 2000"], ["show the temperature and humidity", "both 2000"], ["print the temperature every 5 seconds", "temperature 5000"], ["read the DHT11", "both 2000"], ["what is the temperature", "temperature 2000"],
  ["beep when something is close", "on near 20: buz"], ["beep if something is closer than 10 cm", "on near 10: buz"], ["sound the alarm when something gets near", "on near 20: buz"], ["turn on the LED when something is within 30cm", "on near 30: led"], ["turn on the led when the distance is less than 15 cm", "on near 15: led"], ["stop the motor when something is close", "off near 20: fan"],
  ["turn on the LED when something moves", "on moved: led"], ["light the red LED when there is motion", "on moved: led"], ["beep when someone walks past", "on moved: buz"], ["set off the alarm when something moves", "on moved: buz"], ["when motion is detected, turn on the light", "on moved: led"], ["beep and turn on the LED when something moves", "on moved: led buz"],
  ["turn on the motor when it's hot", "on hot 28: fan"], ["start the fan when the temperature is above 30 degrees", "on hot 30: fan"], ["run the fan if it gets hotter than 25", "on hot 25: fan"], ["turn on the LED when it's cold", "on cold 18: led"], ["turn off the fan when it's cold", "off cold 18: fan"], ["turn on the LED when the temperature goes below 10 degrees", "on cold 10: led"], ["start the fan when it is over 86 F", "on hot 30: fan"],
  ["spin the motor", "spin 100"], ["spin the motor at half speed", "spin 50"], ["run the motor at 75%", "spin 75"], ["spin the motor backwards", "spin -100"], ["turn on the fan", "spin 100"], ["stop the motor", "spin 0"], ["run the motor slowly", "spin 40"],
  ["control the motor with the knob", "throttle knob"], ["set the motor speed with the knob", "throttle knob"], ["turn the knob to change the fan speed", "throttle knob"], ["turn on the motor when I press the button", "on pressed: fan"],
];
const whole = kit();
describe("requests are understood, written and proved", () => {
  test.each(cases)("%s", (text, want) => {
    const r = ask(whole, text);
    expect(r.say).toMatch(/I ran it on your circuit and it did just that/);
    expect(brief(r.memory.plan!.gadget as Motion)).toBe(want);
    expect(r.sketch!.explain.length).toBeGreaterThan(0);
  });
  test("follow-ups adjust the last request", () => {
    const g = (...l: string[]) => brief(ask(whole, ...l).memory.plan!.gadget as Motion);
    expect(g("sweep the servo", "slower")).toBe("sweep 0-180 4000"); expect(g("spin the motor at half speed", "faster")).toBe("spin 75"); expect(g("spin the motor", "reverse it")).toBe("spin -100");
  });
  test("a DHT22 and a motor wired the other way round", () => {
    expect(ask(kit({ kind: "DHT22" }), "print the temperature").sketch!.code).toContain("DHT dht(2, DHT22);");
    expect(ask(kit({ swapMotor: true }), "spin the motor").say).toMatch(/did just that/);
  });
});
describe("says what is in the way", () => {
  test.each<[string, Kit, string, RegExp]>([
    ["no servo", { without: ["arm"] }, "sweep the servo", /don't see a servo/], ["no sensor", { without: ["pir"] }, "turn on the LED when something moves", /don't see a motion sensor/],
    ["unpowered servo", { without: ["l"] }, "sweep the servo", /servo isn't ready/], ["echo missing", { without: ["q"] }, "print the distance", /distance sensor isn't ready/], ["no driver", { without: ["drv"] }, "spin the motor", /motor isn't ready/],
    ["enable jumper", { jumper: true }, "spin the motor at half speed", /ENA jumper to Off/], ["slow pin", { enable: "D13" }, "control the motor with the knob", /pin 13 can't/],
    ["angle", {}, "set the servo to 270", /0 to 180/], ["speed", {}, "spin the motor at 150%", /0 to 100/], ["two jobs", {}, "sweep the servo when something moves", /mixes two jobs/], ["negation", {}, "don't spin the motor", /can't work with/], ["odd word", {}, "sweep the servo diagonally", /"diagonally"/], ["no job", {}, "servo", /What should the servo do/], ["too close", {}, "beep when something is closer than 1 cm", /4 cm to 300/],
  ])("%s", (_, k, text, want) => { const r = ask(kit(k), text); expect(r.say).toMatch(want); expect(r.sketch).toBeUndefined(); });
  test("full speed is fine with the jumper on", () => expect(ask(kit({ jumper: true }), "spin the motor").say).toMatch(/did just that/));
});
test("older phrases still mean what they did", () => {
  const job = (t: string) => { const p = ask(whole, t).memory.plan!; return p.gadget?.do ?? p.tasks[0].act.do; };
  expect(job("dim the LED with the knob")).toBe("dim"); expect(job("beep twice")).toBe("beep"); expect(job("beep when I press the button")).toBe("beep"); expect(job("blink the LED")).toBe("blink"); expect(job("turn on the LED when I press the button")).toBe("on");
});
test("explains pins and what a sketch does", () => {
  const pins = ask(whole, "which pins am I using?").say;
  expect(pins).toMatch(/Trig on pin 12 and Echo on pin 11/); expect(pins).toMatch(/servo is on pin 6/); expect(pins).toMatch(/direction is set by pins 7 and 4, and its speed by pin 5/);
  const knob = TEMPLATES.find((t) => t.name === "Knob-controlled servo")!.doc();
  expect(ask(knob, "what does this code do?").say).toMatch(/servo sits at 9\d degrees|servo sits at 8\d degrees/);
});
test("new parts never land on top of anything", () => {
  let d = TEMPLATES[0].doc();
  const box = (id: string) => { const p = d.parts.find((x) => x.id === id)!, b = defOf(p.type).box; return [p.x + b.x, p.y + b.y, p.x + b.x + b.w, p.y + b.y + b.h]; };
  for (const type of ["servo", "dc-motor", "l298n", "hc-sr04", "dht", "pir", "breadboard-full", "led", "servo"].filter((t) => { try { defOf(t); return true; } catch { return false; } })) {
    const at = freeSpot(d, type), r = addPart(d, type, at.x, at.y); d = r.doc;
    const a = box(r.id);
    for (const p of d.parts) if (p.id !== r.id) { const b = box(p.id); expect(a[0] >= b[2] || a[2] <= b[0] || a[1] >= b[3] || a[3] <= b[1], `${r.id} covers ${p.id}`).toBe(true); }
  }
});
