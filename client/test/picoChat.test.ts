import type { ProjectDoc } from "@protolab/shared";
import { describe, expect, test } from "vitest";
import { codePins } from "../src/circuit/codePins";
import { coach } from "../src/circuit/coach";
import { checkCircuit } from "../src/circuit/rules";
import { readRig } from "../src/circuit/hardware";
import type { Motion, Show } from "../src/ta/chat/plan";
import { ask, counter, digitPhrases, gadgetBrief, gadgetKit, gadgetPhrases, ledPhrases, motionBrief, motionKit, motionPhrases, onPico, rigged, screenKit, showBrief, showPhrases, tiltPhrases } from "./benches";

const DONE = /I ran it on your circuit and it did just that/;
/** Runs one request, and checks what every answer with code has to live up to. */
const good = (d: ProjectDoc, text: string) => {
  const r = ask(d, text);
  expect(r.say).toMatch(DONE); expect(r.say).not.toMatch(/sketch|pin \d/); expect(r.sketch!.explain.length).toBeGreaterThan(0);
  expect(r.sketch!.explain.join(" ")).not.toMatch(/sketch|loop\(\)|setup\(\)|digitalWrite|analogWrite|analogRead/);
  const { code } = r.sketch!, pins = codePins({ language: "python", content: code });
  expect(pins, code).toMatchObject({ known: true });
  // Everything brought in is used.
  for (const n of [...code.matchAll(/^from \w+ import (.+)$/gm)].flatMap((m) => m[1].split(", ")).concat([...code.matchAll(/^import (\w+)$/gm)].map((m) => m[1]))) expect(code.match(new RegExp(`\\b${n}\\b`, "g"))!.length, `${n} in\n${code}`).toBeGreaterThan(1);
  return r;
};
const led = onPico(rigged()), gadgets = onPico(gadgetKit()), motion = onPico(motionKit()), digits = onPico(counter);

test("the benches are wired right for 3.3V", () => {
  for (const d of [led, gadgets, motion, digits, ...(["lcd-i2c", "lcd-1602", "oled", "none"] as const).map((s) => onPico(screenKit(s)))]) expect(checkCircuit(d).map((f) => f.title)).toEqual([]);
  expect(readRig(led).lamps.map((l) => [l.id, l.pin, l.on])).toEqual([["red", 9, 1], ["green", 10, 1], ["yellow", 11, 1], ["blue", 6, 0]]);
});
describe("LEDs and buttons", () => { test.each(ledPhrases)("%s", (t) => { good(led, t); }); });
describe("knobs, sensors, sound and colour", () => { test.each(gadgetPhrases)("%s", (t, want) => expect(gadgetBrief(good(gadgets, t).memory.plan?.gadget)).toBe(want)); });
describe("wired the other way round", () => {
  test.each(["dim the LED with the knob", "turn on the LED when it's dark", "print the light level"])("%s", (t) => { good(onPico(gadgetKit({ flipped: true })), t); });
  test("a common anode LED and an active buzzer", () => { good(onPico(gadgetKit({ anode: true })), "make the RGB LED pink"); good(onPico(gadgetKit({ active: true })), "beep twice"); });
});
describe("digits", () => { test.each(digitPhrases)("%s", (t, want) => expect(gadgetBrief(good(digits, t).memory.plan?.gadget)).toBe(want)); });
describe("movement and sensors", () => { test.each(motionPhrases)("%s", (t, want) => expect(motionBrief(good(motion, t).memory.plan!.gadget as Motion)).toBe(want)); });
describe.each(["lcd-i2c", "lcd-1602", "oled"] as const)("on the %s", (kind) => {
  const bench = onPico(screenKit(kind));
  test.each(showPhrases)("%s", (t, want) => expect(showBrief(good(bench, t).memory.plan!.gadget as Show)).toBe(want));
});
describe("tilt and addresses", () => { const bench = onPico(screenKit("none")); test.each(tiltPhrases)("%s", (t, want) => expect(showBrief(good(bench, t).memory.plan!.gadget as Show)).toBe(want)); });

describe("talking about a Pico", () => {
  const withCode = (d: ProjectDoc, content: string): ProjectDoc => ({ ...d, files: [{ ...d.files[0], content }] });
  test("which pins, by their Pico names", () => {
    expect(ask(led, "which pin is the red led on?").say).toMatch(/red LED is on pin GP9/);
    expect(ask(onPico(screenKit("oled")), "what pins am I using?").say).toMatch(/GP20 for SDA and GP21 for SCL/);
    expect(ask(motion, "what pins am I using?").say).toMatch(/Trig on pin GP12 and Echo on pin GP11/);
  });
  test("what is a pin doing?", () => {
    const d = withCode(led, ask(led, "blink red").sketch!.code);
    for (const t of ["what is GP9 doing?", "what is pin 9 doing?", "what is pin GP9 doing"]) expect(ask(d, t).say, t).toMatch(/Pin GP9 \(red LED\) goes HIGH for 500 ms, then LOW for 500 ms/);
    expect(ask(d, "what is GP24 doing?").say).toMatch(/no pin/); expect(ask(d, "what does this code do?").say).toMatch(/red LED blinks/);
  });
  test("asks which LED, and takes a Pico name for an answer", () => { const r = ask(led, "blink the led", "GP10"); expect(r.say).toMatch(DONE); expect(r.memory.plan!.tasks[0].act).toMatchObject({ lamps: ["green"] }); });
  test("explains how to wire what is missing, for 3.3V", () => {
    const bare = { ...led, parts: led.parts.filter((p) => ["pico", "red", "r-red"].includes(p.id)), wires: led.wires.filter((w) => w.id.startsWith("red")) }, no = (t: string) => { const r = ask(bare, t); expect(r.sketch).toBeUndefined(); return r.say; };
    expect(no("dim the LED with the knob")).toMatch(/to 3\.3V and GND, and its middle leg to GP26/); expect(no("print the distance")).toMatch(/VBUS \(5V\).*1 kΩ.*2 kΩ/); expect(no("write hello on the LCD")).toMatch(/GP4 and SCL to GP5.*OLED/); expect(no("print the tilt")).toMatch(/VCC to 3\.3V/);
    for (const t of ["dim the LED with the knob", "sweep the servo", "beep", "make the RGB purple", "print the temperature", "find the I2C address", "turn on the LED when something moves"]) expect(no(t)).not.toMatch(/\bA[0-5]\b|pin 9|5V,? and GND, and its/);
  });
  test("danger comes before code", () => { const d = { ...gadgets, wires: gadgets.wires.map((w) => (w.from.pin === "3V3" && w.to.part === "pot" ? { ...w, from: { part: "pico", pin: "VBUS" } } : w)) }; const r = ask(d, "dim the LED with the knob"); expect(r.sketch).toBeUndefined(); expect(r.say).toMatch(/make the circuit safe.*3\.3/s); });
  test("written code leaves the coach with nothing to add", () => { for (const [d, t] of [[led, "blink red"], [motion, "print the distance"], [onPico(screenKit("oled")), "show the weather on the screen"], [onPico(screenKit("lcd-i2c")), "write hi on the screen"]] as const) expect(coach(withCode(d, ask(d, t).sketch!.code)).filter((a) => !["led-dark", "button-idle"].includes(a.rule)).map((a) => a.title), t).toEqual([]); });
});
