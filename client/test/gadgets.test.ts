import type { ProjectDoc } from "@protolab/shared";
import { describe, expect, test } from "vitest";
import { readRig } from "../src/circuit/hardware";
import { TEMPLATES } from "../src/lib/templates";
import { compile } from "../src/runtime/cpp/compile";
import { respond, type ChatMemory } from "../src/ta/chat/respond";
import type { Gadget, Job } from "../src/ta/chat/plan";
import { doc, part, wire } from "./fixtures";

const ask = (d: ProjectDoc, ...lines: string[]) => { let memory: ChatMemory = { past: [] }, r!: ReturnType<typeof respond>; for (const l of lines) { r = respond(l, d, memory); memory = r.memory; } return r; };
interface Kit { anode?: boolean; flipped?: boolean; active?: boolean }
/** One of everything: red LED on 9, knob on A0, light sensor on A1, buzzer on 8, button on 2, switch on 12, RGB LED on 3, 5 and 6. */
const kit = ({ anode, flipped, active }: Kit = {}) => {
  const [hi, lo] = flipped ? ["uno.GND1", "uno.5V"] : ["uno.5V", "uno.GND1"];
  return doc([
    part("uno", "arduino-uno", 0, 0), part("r1", "resistor", 40, 0, { ohms: 220 }), part("led", "led", 50, 0, { color: "red" }), part("pot", "potentiometer", 60, 0, { ohms: 10_000, turn: 0.5 }),
    part("ldr", "ldr", 70, 0), part("r2", "resistor", 80, 0, { ohms: 10_000 }), part("buz", active ? "buzzer-active" : "buzzer-passive", 90, 0), part("btn", "pushbutton", 100, 0), part("sw", "slide-switch", 110, 0, { side: 1 }),
    part("rgb", "rgb-led", 120, 0, { common: anode ? "anode" : "cathode" }), ...["R", "G", "B"].map((c, i) => part(`r${c}`, "resistor", 130, i * 4, { ohms: 220 })),
  ], [
    wire("a", "uno.D9", "r1.1"), wire("b", "r1.2", "led.A"), wire("c", "led.K", "uno.GND1"), wire("d", lo, "pot.1"), wire("e", hi, "pot.2"), wire("f", "pot.W", "uno.A0"),
    wire("g", hi, "ldr.1"), wire("h", "ldr.2", "uno.A1"), wire("i", "uno.A1", "r2.1"), wire("j", "r2.2", lo), wire("k", "uno.D8", "buz.P"), wire("l", "buz.N", "uno.GND1"),
    wire("m", "uno.D2", "btn.1a"), wire("n", "btn.2a", "uno.GND1"), wire("o", "uno.5V", "sw.2"), wire("p", "uno.GND1", "sw.1"), wire("q", "sw.C", "uno.D12"),
    wire("r", anode ? "uno.5V" : "uno.GND1", "rgb.COM"), ...(["R:D3", "G:D5", "B:D6"].flatMap((x) => { const [c, p] = x.split(":"); return [wire(`${c}1`, `uno.${p}`, `r${c}.1`), wire(`${c}2`, `r${c}.2`, `rgb.${c}`)]; })),
  ]);
};
const counter = TEMPLATES.find((t) => t.name === "Digit counter")!.doc();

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

const brief = (job?: Job, g = job as Gadget | undefined) => !g ? "none" : g.do === "dim" ? `dim ${g.kind}` : g.do === "readout" ? `print ${g.kind} ${g.every}` : g.do === "sense" ? `on when ${g.on}` : g.do === "follow" ? "switch" : g.do === "beep" ? `beep${g.button ? ` ${g.button}` : ""}${g.every ? ` every ${g.every}` : ""}${g.times ? ` x${g.times}` : ""}`
  : g.do === "color" ? g.name : g.do === "count" ? `count ${g.from}-${g.to} ${g.ms}` : `show ${g.n}`;
const cases: [string, string][] = [
  ["dim the light with the knob", "dim knob"], ["dim the LED with the potentiometer", "dim knob"], ["use the knob to control the brightness of the red LED", "dim knob"], ["the knob should set the LED brightness", "dim knob"],
  ["make the LED brighter when I turn the knob", "dim knob"], ["turn the knob to dim the light", "dim knob"], ["control the led with the pot", "dim knob"], ["dim the LED with the light sensor", "dim ldr"],
  ["print the knob", "print knob 100"], ["show me the knob position", "print knob 100"], ["read the potentiometer and print it every second", "print knob 1000"], ["plot the knob value", "print knob 100"],
  ["print the light level", "print ldr 100"], ["print the light sensor every 500 ms", "print ldr 500"], ["graph the light level", "print ldr 100"],
  ["turn on the LED when it's dark", "on when dark"], ["light up the red LED when it gets dark", "on when dark"], ["turn the light on at night", "on when dark"], ["when it's dark, turn on the LED", "on when dark"], ["turn off the LED when it's bright", "on when dark"], ["turn on the LED when it's bright", "on when bright"], ["turn the LED off when it is dark", "on when bright"],
  ["beep when I press the button", "beep btn"], ["sound the buzzer while I hold the button", "beep btn"], ["when the button is pressed, beep", "beep btn"], ["make a noise when I push the button", "beep btn"],
  ["beep", "beep x1"], ["beep twice", "beep x2"], ["beep three times", "beep x3"], ["beep every 2 seconds", "beep every 2000"], ["make the buzzer beep every second", "beep every 1000"], ["beep when the switch is on", "beep sw"],
  ["turn on the LED when the switch is on", "switch"], ["control the LED with the switch", "switch"],
  ["make the RGB purple", "purple"], ["make the RGB LED orange", "orange"], ["turn the rgb light blue", "blue"], ["set the RGB LED to white", "white"], ["make it purple", "purple"],
];
describe("requests are understood, written and proved", () => {
  test.each(cases)("%s", (text, want) => {
    const r = ask(kit(), text);
    expect(r.say).toMatch(/I ran it on your circuit and it did just that/);
    expect(brief(r.memory.plan?.gadget)).toBe(want);
    expect(() => compile(r.sketch!.code)).not.toThrow();
    expect(r.sketch!.explain.length).toBeGreaterThan(0);
  });
  test.each([
    ["count from 0 to 9", "count 0-9 1000"], ["count up", "count 0-9 1000"], ["count down from 9 to 0", "count 9-0 1000"], ["count from 1 to 5 every half second", "count 1-5 500"], ["count to 7 on the display", "count 0-7 1000"],
    ["show 5 on the display", "show 5"], ["display the number 3", "show 3"], ["show 8 on the 7 segment display", "show 8"],
  ])("%s", (text, want) => { const r = ask(counter, text); expect(r.say).toMatch(/did just that/); expect(brief(r.memory.plan?.gadget)).toBe(want); });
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
  test.each([["beep and count from 0 to 9"], ["beep unless I press the button"], ["dim the LED with the knob wildly"], ["count from 0 to 50"], ["turn on the LED when it's dark and beep"]])("%s", (t) => expect(ask(t.includes("50") ? counter : kit(), t).sketch).toBeUndefined());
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
