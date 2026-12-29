import type { ProjectDoc } from "@protolab/shared";
import { describe, expect, test } from "vitest";
import { codePins } from "../src/circuit/codePins";
import { coach } from "../src/circuit/coach";
import { readRig } from "../src/circuit/hardware";
import { checkCircuit } from "../src/circuit/rules";
import type { Motion, Show } from "../src/ta/chat/plan";
import { ask, counter, digitPhrases, gadgetBrief, gadgetKit, gadgetPhrases, ledPhrases, motionBrief, motionKit, motionPhrases, onEsp, rigged, screenKit, showBrief, showPhrases, tiltPhrases, touchKit, touchPhrases } from "./benches";

const DONE = /I ran it on your circuit and it did just that/;
const withCode = (d: ProjectDoc, content: string): ProjectDoc => ({ ...d, files: [{ ...d.files[0], content }, ...d.files.slice(1)] });

describe.each([["C++", "cpp"], ["Python", "python"]] as const)("on an ESP32 in %s", (_n, language) => {
  const python = language === "python", on = (d: ProjectDoc) => onEsp(d, language);
  /** Runs one request, and checks what every answer with code has to live up to. */
  const good = (d: ProjectDoc, text: string) => {
    const r = ask(d, text), { code, explain } = r.sketch ?? { code: "", explain: [] }, said = explain.join(" ");
    expect(r.say).toMatch(DONE); expect(explain.length).toBeGreaterThan(0);
    expect(`${r.say} ${said} ${code}`).not.toMatch(/Pico|\bGP\d|\bA\d\b|1023|\(5 ?V\)|<Servo\.h>|undefined|NaN/);
    if (python) expect(`${r.say} ${said}`).not.toMatch(/sketch|loop\(\)|setup\(\)|digitalWrite|analogWrite|analogRead|touchRead/); else expect(code).not.toMatch(/GPIO\d/);
    if (!code.includes("PINS[i]")) expect(codePins({ language, content: code }, "esp32"), code).toMatchObject({ known: true });
    return r;
  };
  const led = on(rigged()), gadgets = on(gadgetKit()), motion = on(motionKit()), digits = on(counter), touch = touchKit(language);

  test("the benches are wired right for 3.3V", () => {
    for (const d of [led, gadgets, motion, digits, touch, ...(["lcd-i2c", "lcd-1602", "oled", "none"] as const).map((s) => on(screenKit(s)))]) expect(checkCircuit(d).filter((f) => f.severity !== "info").map((f) => f.title)).toEqual([]);
    expect(readRig(led).lamps.map((l) => [l.id, l.pin, l.on])).toEqual([["red", 25, 1], ["green", 26, 1], ["yellow", 27, 1], ["blue", 18, 0]]);
  });
  describe("LEDs and buttons", () => { test.each(ledPhrases)("%s", (t) => { good(led, t); }); });
  describe("knobs, sensors, sound and colour", () => { test.each(gadgetPhrases)("%s", (t, want) => expect(gadgetBrief(good(gadgets, t).memory.plan?.gadget)).toBe(want)); });
  test("wired the other way round", () => {
    for (const t of ["dim the LED with the knob", "turn on the LED when it's dark", "print the light level"]) good(on(gadgetKit({ flipped: true })), t);
    good(on(gadgetKit({ anode: true })), "make the RGB LED pink"); good(on(gadgetKit({ active: true })), "beep twice");
  });
  describe("digits", () => { test.each(digitPhrases)("%s", (t, want) => expect(gadgetBrief(good(digits, t).memory.plan?.gadget)).toBe(want)); });
  describe("movement and sensors", () => { test.each(motionPhrases)("%s", (t, want) => expect(motionBrief(good(motion, t).memory.plan!.gadget as Motion)).toBe(want)); });
  describe.each(["lcd-i2c", "lcd-1602", "oled"] as const)("on the %s", (kind) => { const bench = on(screenKit(kind)); test.each(showPhrases)("%s", (t, want) => expect(showBrief(good(bench, t).memory.plan!.gadget as Show)).toBe(want)); });
  describe("tilt and addresses", () => { const bench = on(screenKit("none")); test.each(tiltPhrases)("%s", (t, want) => expect(showBrief(good(bench, t).memory.plan!.gadget as Show)).toBe(want)); });
  describe("the touch pad", () => { test.each(touchPhrases)("%s", (t, want) => expect(motionBrief(good(touch, t).memory.plan!.gadget as Motion)).toBe(want)); });

  test("pins go by their names on the board", () => {
    expect(ask(led, "which pin is the red led on?").say).toMatch(/red LED is on pin GPIO25/); expect(ask(touch, "what pins am I using?").say).toMatch(/touch pad is on pin GPIO4/);
    const d = withCode(led, ask(led, "blink red").sketch!.code);
    for (const t of ["what is GPIO25 doing?", "what is pin 25 doing?"]) expect(ask(d, t).say, t).toMatch(/Pin GPIO25 \(red LED\) goes HIGH for 500 ms, then LOW for 500 ms/);
    expect(ask(led, "blink the led", "GPIO26").memory.plan!.tasks[0].act).toMatchObject({ lamps: ["green"] });
  });
  test("a screen on two other pins", () => {
    const d = on(screenKit("oled")), moved = { ...d, wires: d.wires.map((w) => { const end = (r: typeof w.from) => (r.part !== "esp" ? r : r.pin === "GPIO21" ? { ...r, pin: "GPIO33" } : r.pin === "GPIO22" ? { ...r, pin: "GPIO4" } : r); return { ...w, from: end(w.from), to: end(w.to) }; }) };
    const r = good(moved, "write hi on the screen"); expect(r.sketch!.code).toMatch(python ? /sda=Pin\(33\), scl=Pin\(4\)/ : /Wire\.begin\(33, 4\);/); good(moved, "find the I2C address"); good(moved, "print the tilt");
  });
  test("a button with its own resistor on a pin with no pull-up", () => {
    const base = on(rigged()), at = (r: { part: string; pin: string }) => (r.part === "esp" && r.pin === "GPIO13" ? { ...r, pin: "GPIO34" } : r);
    const d = { ...base, parts: [...base.parts, { id: "up", type: "resistor", x: 400, y: 0, rotation: 0 as const, props: { ohms: 10_000 } }], wires: [...base.wires.map((w) => ({ ...w, from: at(w.from), to: at(w.to) })), { ...base.wires[0], id: "u1", from: { part: "esp", pin: "3V3" }, to: { part: "up", pin: "1" } }, { ...base.wires[0], id: "u2", from: { part: "up", pin: "2" }, to: { part: "esp", pin: "GPIO34" } }] };
    expect(good(d, "turn on red when I press the button").sketch!.code).not.toMatch(/PULL/);
  });
  test("explains how to wire what is missing", () => {
    const bare = { ...led, parts: led.parts.filter((p) => ["esp", "red", "r-red"].includes(p.id)), wires: led.wires.filter((w) => w.id.startsWith("red")) }, no = (t: string) => { const r = ask(bare, t); expect(r.sketch).toBeUndefined(); return r.say; };
    expect(no("dim the LED with the knob")).toMatch(/to 3\.3V and GND, and its middle leg to GPIO34/); expect(no("print the distance")).toMatch(/VIN.*1 kΩ.*2 kΩ/); expect(no("write hello on the OLED")).toMatch(python ? /GPIO19 and SCL to GPIO18/ : /GPIO21 and SCL to GPIO22/);
    expect(no("turn on the LED when I touch the pad")).toMatch(/Touch pad.*GPIO4/); expect(no("make the RGB purple")).toMatch(/GPIO25, GPIO26 and GPIO27/);
  });
  test("written code leaves the coach with nothing to add", () => { for (const [d, t] of [[led, "blink red"], [motion, "print the distance"], [on(screenKit("oled")), "show the weather on the screen"], [on(screenKit("lcd-i2c")), "write hi on the screen"], [gadgets, "dim the LED with the knob"], [touch, "toggle the LED with the touch pad"]] as const) expect(coach(withCode(d, ask(d, t).sketch!.code)).filter((a) => !["led-dark", "button-idle"].includes(a.rule)).map((a) => a.title), t).toEqual([]); });
});
test("a touch pad asks for an ESP32 when the board can't feel one", () => {
  expect(ask(rigged(), "turn on the red LED when I touch the pad").say).toMatch(/An Uno can't feel a touch.*ESP32/);
});
