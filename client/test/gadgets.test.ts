import { describe, expect, test } from "vitest";
import { readRig } from "../src/circuit/hardware";
import { compile } from "../src/runtime/cpp/compile";
import { doc, part } from "./fixtures";
import { ask, counter, digitPhrases, gadgetBrief as brief, gadgetKit as kit, gadgetPhrases as cases } from "./benches";


test("reads every part and which way round it is wired", () => {
  const rig = readRig(kit());
  expect(rig.dials.map((d) => [d.id, d.kind, d.pin, d.rising])).toEqual([["pot", "knob", 14, true], ["ldr", "ldr", 15, true]]);
  expect(readRig(kit({ flipped: true })).dials.map((d) => d.rising)).toEqual([false, false]);
  expect(rig.buzzers).toEqual([{ id: "buz", pin: 8, active: false, on: 1 }]);
  expect(rig.switches).toMatchObject([{ id: "sw", pin: 12, pressed: 1 }]);
  expect(rig.rgbs).toEqual([{ id: "rgb", pins: { red: 3, green: 5, blue: 6 }, on: 1 }]);
  expect(readRig(kit({ anode: true })).rgbs[0].on).toBe(0);
  expect(readRig(counter).digits).toEqual([{ id: "digit1", pins: { a: 2, b: 3, c: 4, d: 5, e: 6, f: 7, g: 8 }, on: 1 }]);
});

describe("requests are understood, written and proved", () => {
  test.each(cases)("%s", (text, want) => {
    const r = ask(kit(), text);
    expect(r.say).toMatch(/I ran it on your circuit and it did just that/);
    expect(brief(r.memory.plan?.gadget)).toBe(want);
    expect(() => compile(r.sketch!.code)).not.toThrow();
    expect(r.sketch!.explain.length).toBeGreaterThan(0);
  });
  test.each(digitPhrases)("%s", (text, want) => { const r = ask(counter, text); expect(r.say).toMatch(/did just that/); expect(brief(r.memory.plan?.gadget)).toBe(want); });
});
describe("wiring variations", () => {
  test.each(["dim the LED with the knob", "turn on the LED when it's dark", "dim the LED with the light sensor", "print the light level"])("backwards supply: %s", (t) => expect(ask(kit({ flipped: true }), t).say).toMatch(/did just that/));
  test("a common anode LED", () => { const r = ask(kit({ anode: true }), "make the RGB LED pink"); expect(r.say).toMatch(/did just that/); expect(r.sketch!.explain.join(" ")).toMatch(/upside down/); });
  test("an active buzzer uses HIGH and a passive one uses tone()", () => {
    expect(ask(kit({ active: true }), "beep twice").sketch!.code).not.toMatch(/tone/);
    expect(ask(kit(), "beep twice").sketch!.code).toMatch(/tone\(BUZZER, 880\)/);
  });
});
test("follow-ups change the speed, and undo goes back", () => {
  expect(brief(ask(counter, "count from 0 to 9", "faster").memory.plan?.gadget)).toBe("count 0-9 500");
  expect(brief(ask(kit(), "beep every 2 seconds", "slower").memory.plan?.gadget)).toBe("beep every 4000");
  expect(ask(kit(), "blink the LED", "beep twice", "undo").memory.plan?.tasks).toHaveLength(1);
});
describe("honest about what it can't do", () => {
  const bare = doc([part("uno", "arduino-uno", 0, 0)], []);
  test.each([["dim the LED with the knob", /Potentiometer/], ["turn on the LED when it's dark", /Light sensor/], ["beep", /buzzer/], ["make the RGB purple", /RGB LED/], ["count from 0 to 9", /7-segment/], ["turn on the LED when the switch is on", /slide switch/]])("no part for %s", (t, want) => { const r = ask(bare, t); expect(r.say).toMatch(want); expect(r.sketch).toBeUndefined(); });
  test.each([["beep and count from 0 to 9"], ["beep unless I press the button"], ["dim the LED with the knob wildly"], ["count from 0 to 50"], ["turn on the LED when it's dark and it's hot"]])("%s", (t) => expect(ask(t.includes("50") ? counter : kit(), t).sketch).toBeUndefined());
  test("a part that isn't wired gets its wiring advice", () => {
    const d = kit(); d.wires = d.wires.filter((w) => w.id !== "f");
    expect(ask(d, "print the knob").say).toMatch(/isn't ready.*middle leg/);
  });
  test("a pin that can't fade", () => {
    const d = kit(); d.wires.find((w) => w.id === "a")!.from.pin = "D7";
    expect(ask(d, "dim the LED with the knob").say).toMatch(/pin 7 can't/);
  });
});
test("answers questions about the new parts", () => {
  expect(ask(kit(), "which pins am I using?").say).toMatch(/knob is on pin A0.*light sensor is on pin A1.*buzzer is on pin 8.*pin 3 for red/);
  expect(ask(counter, "what does this code do?").say).toMatch(/display shows 0, 1, 2, 3, 4/);
});
