import type { ProjectDoc } from "@protolab/shared";
import { describe, expect, test } from "vitest";
import { codePins } from "../src/circuit/codePins";
import { coach } from "../src/circuit/coach";
import { readRig } from "../src/circuit/hardware";
import { checkCircuit } from "../src/circuit/rules";
import type { Motion, Show } from "../src/ta/chat/plan";
import { ask, counter, digitPhrases, gadgetBrief, gadgetKit, gadgetPhrases, ledPhrases, motionBrief, motionKit, motionPhrases, onPi, rigged, screenKit, showBrief, showPhrases, tiltPhrases } from "./benches";

const DONE = /I ran it on your circuit and it did just that/;
/** Runs one request, and checks what every answer with code has to live up to. */
const good = (d: ProjectDoc, text: string) => {
  const r = ask(d, text), { code, explain } = r.sketch ?? { code: "", explain: [] }, said = explain.join(" ");
  expect(r.say).toMatch(DONE); expect(explain.length).toBeGreaterThan(0);
  expect(`${r.say} ${said}`).not.toMatch(/sketch|loop\(\)|setup\(\)|digitalWrite|analog(?:Write|Read)|undefined|NaN/); expect(`${r.say} ${said} ${code}`).not.toMatch(/Pico|\bGP\d|\bA[0-24]\b|ESP32|machine|duty_u16|ticks_|sleep_ms|VBUS/);
  expect(codePins({ language: "python", content: code }, "bcm2711"), code).toMatchObject({ known: true });
  // Everything brought in is used.
  for (const n of [...code.matchAll(/^from [\w.]+ import (.+)$/gm)].flatMap((m) => m[1].split(", ")).concat([...code.matchAll(/^import (\w+)$/gm)].map((m) => m[1]))) expect(code.split("\n").filter((l) => !l.startsWith("from ") && !l.startsWith("import ")).join("\n"), `${n} in\n${code}`).toMatch(new RegExp(`\\b${n}\\b`));
  return r;
};
const withCode = (d: ProjectDoc, content: string): ProjectDoc => ({ ...d, files: [{ ...d.files[0], content }] });
const led = onPi(rigged()), gadgets = onPi(gadgetKit()), motion = onPi(motionKit()), digits = onPi(counter), screens = ["lcd-i2c", "lcd-1602", "oled"] as const;

test("the benches are wired right for a Pi", () => {
  for (const d of [led, gadgets, motion, digits, ...[...screens, "none" as const].map((s) => onPi(screenKit(s)))]) expect(checkCircuit(d).filter((f) => f.severity !== "info").map((f) => f.title)).toEqual([]);
  expect(readRig(led).lamps.map((l) => [l.id, l.pin, l.on])).toEqual([["red", 25, 1], ["green", 5, 1], ["yellow", 6, 1], ["blue", 18, 0]]);
});
describe("LEDs and buttons", () => { test.each(ledPhrases)("%s", (t) => { good(led, t); }); });
describe("knobs, sensors, sound and colour", () => { test.each(gadgetPhrases)("%s", (t, want) => expect(gadgetBrief(good(gadgets, t).memory.plan?.gadget)).toBe(want)); });
describe("wired the other way round", () => {
  test.each(["dim the LED with the knob", "turn on the LED when it's dark", "print the light level"])("%s", (t) => { good(onPi(gadgetKit({ flipped: true })), t); });
  test("a common anode LED and an active buzzer", () => { good(onPi(gadgetKit({ anode: true })), "make the RGB LED pink"); good(onPi(gadgetKit({ active: true })), "beep twice"); });
});
describe("digits", () => { test.each(digitPhrases)("%s", (t, want) => expect(gadgetBrief(good(digits, t).memory.plan?.gadget)).toBe(want)); });
describe("movement and sensors", () => { test.each(motionPhrases)("%s", (t, want) => expect(motionBrief(good(motion, t).memory.plan!.gadget as Motion)).toBe(want)); });
describe.each(screens)("on the %s", (kind) => { const bench = onPi(screenKit(kind)); test.each(showPhrases)("%s", (t, want) => expect(showBrief(good(bench, t).memory.plan!.gadget as Show)).toBe(want)); });
describe("tilt and addresses", () => { const bench = onPi(screenKit("none")); test.each(tiltPhrases)("%s", (t, want) => expect(showBrief(good(bench, t).memory.plan!.gadget as Show)).toBe(want)); });

describe("talking about a Raspberry Pi", () => {
  test("gpiozero's own way, where it is simpler", () => {
    expect(ask(led, "blink red").sketch!.code).toBe("# Written by the Lab TA.\nfrom gpiozero import LED\nfrom signal import pause\n\nred_led = LED(25)\n\nred_led.blink(on_time=0.5, off_time=0.5)\n\npause()\n");
    expect(ask(led, "turn on red when I press the button").sketch!.code).toContain("button.when_pressed = red_led.on\nbutton.when_released = red_led.off"); expect(ask(gadgets, "dim the LED with the knob").sketch!.code).toContain(".source = knob");
  });
  test("which pins", () => { expect(ask(led, "which pin is the red led on?").say).toMatch(/red LED is on pin GPIO25/); expect(ask(gadgets, "what pins am I using?").say).toMatch(/knob is on CH0 of the analog chip/); });
  test("what is a pin doing?", () => { const d = withCode(led, ask(led, "blink red").sketch!.code); for (const t of ["what is GPIO25 doing?", "what is pin 25 doing?"]) expect(ask(d, t).say, t).toMatch(/Pin GPIO25 \(red LED\) goes HIGH for 500 ms, then LOW for 500 ms/); expect(ask(d, "what is A0 doing?").say).toMatch(/no pin/); });
  test("explains how to wire what is missing", () => {
    const bare = { ...led, parts: led.parts.filter((p) => ["pi", "red", "r-red"].includes(p.id)), wires: led.wires.filter((w) => w.id.startsWith("red")) }, no = (t: string) => { const r = ask(bare, t); expect(r.sketch).toBeUndefined(); return r.say; };
    expect(no("dim the LED with the knob")).toMatch(/middle leg to CH0 on an Analog chip \(MCP3008\)/); expect(no("print the distance")).toMatch(/5V.*1 kΩ.*2 kΩ/); expect(no("print the tilt")).toMatch(/SDA to GPIO2 and SCL to GPIO3/); expect(no("make the RGB purple")).toMatch(/GPIO22, GPIO23 and GPIO24/); expect(no("turn on the LED when I touch the pad")).toMatch(/can't feel a touch/);
    for (const t of ["dim the LED with the knob", "sweep the servo", "beep", "print the temperature", "write hello on the LCD", "turn on the LED when something moves"]) expect(no(t)).not.toMatch(/\bA[0-5]\b|undefined|VBUS/);
  });
  test("a knob straight on a pin", () => { const d = { ...gadgets, wires: gadgets.wires.map((w) => (w.from.pin === "W" ? { ...w, to: { part: "pi", pin: "GPIO21" } } : w.to.pin === "W" ? { ...w, from: { part: "pi", pin: "GPIO21" } } : w)) }, r = ask(d, "dim the LED with the knob"); expect(r.sketch).toBeUndefined(); expect(r.say).toMatch(/GPIO21 can't measure your knob/); });
  test("written code leaves the coach with nothing to add", () => { for (const [d, t] of [[led, "blink red"], [motion, "print the distance"], [gadgets, "dim the LED with the knob"], [onPi(screenKit("oled")), "show the weather on the screen"], [onPi(screenKit("lcd-1602")), "write hi on the screen"]] as const) expect(coach(withCode(d, ask(d, t).sketch!.code)).filter((a) => a.kind !== "next").map((a) => a.title), t).toEqual([]); });
});
