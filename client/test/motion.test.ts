import { describe, expect, test } from "vitest";
import { coach } from "../src/circuit/coach";
import { readRig } from "../src/circuit/hardware";
import { TEMPLATES } from "../src/lib/templates";
import { defOf } from "../src/parts/registry";
import type { Motion } from "../src/ta/chat/plan";
import { addPart, freeSpot } from "../src/workbench/edit";
import { ask, motionBrief as brief, motionKit as kit, motionPhrases as cases, type MotionKit as Kit } from "./benches";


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
