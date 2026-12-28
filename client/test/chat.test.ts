import type { ProjectDoc } from "@protolab/shared";
import { describe, expect, test } from "vitest";
import { TEMPLATES } from "../src/lib/templates";
import { compile } from "../src/runtime/cpp/compile";
import { prove } from "../src/ta/chat/prove";
import { respond, type ChatMemory } from "../src/ta/chat/respond";
import { readRig } from "../src/circuit/hardware";
import { doc, part, wire } from "./fixtures";

/** Red on D9, green on D10, yellow on D11, blue (switched from the 5V side, so LOW lights it) on D6, button from D2 to GND. */
const rigged = (without: string[] = []): ProjectDoc => {
  const colors = [["red", "D9"], ["green", "D10"], ["yellow", "D11"]] as const;
  const d = doc(
    [part("uno", "arduino-uno", 0, 0), part("btn", "pushbutton", 90, 0),
      ...colors.flatMap(([c], i) => [part(`r-${c}`, "resistor", 40, i * 6, { ohms: 220 }), part(c, "led", 50, i * 6, { color: c })]),
      part("r-blue", "resistor", 40, 24, { ohms: 220 }), part("blue", "led", 50, 24, { color: "blue" })],
    [...colors.flatMap(([c, pin]) => [wire(`${c}1`, `uno.${pin}`, `r-${c}.1`), wire(`${c}2`, `r-${c}.2`, `${c}.A`), wire(`${c}3`, `${c}.K`, "uno.GND1")]),
      wire("blue1", "uno.5V", "r-blue.1"), wire("blue2", "r-blue.2", "blue.A"), wire("blue3", "blue.K", "uno.D6"),
      wire("b1", "uno.D2", "btn.1a"), wire("b2", "btn.2a", "uno.GND1")],
  );
  return { ...d, parts: d.parts.filter((p) => !without.includes(p.id)), wires: d.wires.filter((w) => !without.includes(w.id) && !without.includes(w.from.part) && !without.includes(w.to.part)) };
};
const ask = (d: ProjectDoc, ...lines: string[]) => { let memory: ChatMemory = { past: [] }, r!: ReturnType<typeof respond>; for (const l of lines) { r = respond(l, d, memory); memory = r.memory; } return r; };

test("reads which pin drives each part, and which way round", () => {
  const rig = readRig(rigged());
  expect(rig.lamps.map((l) => [l.id, l.pin, l.on])).toEqual([["red", 9, 1], ["green", 10, 1], ["yellow", 11, 1], ["blue", 6, 0]]);
  expect(rig.buttons).toMatchObject([{ id: "btn", pin: 2, mode: "input_pullup", pressed: 0 }]);
});

describe("every sketch it offers does what was asked", () => {
  test.each([
    "turn on red", "turn on blue", "blink blue", "blink red 3 times", "blink red twice then wait a second", "blink green for 4 seconds",
    "turn on the red led for 1 second and off for 2 seconds", "fade red", "fade blue slowly", "make the leds take turns", "traffic light",
    "turn on red for 2 seconds then blue for 1 second", "blink red and fade green", "blink red fast and blink blue slowly", "traffic light and blink blue",
    "blink red 3 times and turn on blue", "blink red twice then wait a second and fade green",
    "turn on red when I press the button", "turn on blue when I press the button", "blink red faster when I hold the button", "fade blue while I hold the button",
    "turn on red when I press the button, otherwise blue", "blink red, but turn it off when I hold the button", "blink the blue led 3 times when I press the button",
    "toggle the blue LED with the button", "toggle red with the button and blink green", "blink green and turn on red while the button is held",
    "when I hold the button make the leds take turns", 'print "hi" every second', "print hello", 'print "ouch" when I press the button', "print the button state",
    "blink red fast and green slow", "blink red 3 times every 5 seconds", "make the red light blink when the button is not pressed", "turn on red and green when I press the button",
    "blink red and print the button state", "turn everything off", "blink red every 20 seconds",
  ])("%s", (text) => {
    const r = ask(rigged(), text);
    expect(r.say).toMatch(/I ran it on your circuit/);
    expect(() => compile(r.sketch!.code)).not.toThrow();
    expect(r.sketch!.explain.length).toBeGreaterThan(0);
  });
  test("the proof really does fail for a sketch that does something else", () => {
    const d = rigged(), rig = readRig(d), plan = ask(d, "blink red").memory.plan!;
    const sketch = (body: string) => `void setup() { pinMode(9, OUTPUT); pinMode(10, OUTPUT); } void loop() { ${body} }`;
    expect(prove(d, rig, plan, sketch("digitalWrite(9, HIGH); delay(500); digitalWrite(9, LOW); delay(500);"))).toBeNull();
    for (const bad of ["digitalWrite(9, HIGH);", "digitalWrite(10, HIGH); delay(500); digitalWrite(10, LOW); delay(500);", "digitalWrite(9, HIGH); delay(700); digitalWrite(9, LOW); delay(300);", "digitalWrite(9, HIGH) delay(5);"])
      expect(prove(d, rig, plan, sketch(bad))).toBeTruthy();
  });
});

describe("the bench comes first", () => {
  test("an LED that can't light gets advice, not code", () => {
    const r = ask(rigged(["red3"]), "blink red");
    expect(r.sketch).toBeUndefined();
    expect(r.say).toMatch(/red LED/); expect(r.say).toMatch(/GND/);
  });
  test("a missing resistor gets advice, not code", () => {
    const d = rigged(["r-red"]); d.wires.push(wire("x", "uno.D9", "red.A"));
    const r = ask(d, "blink red");
    expect(r.sketch).toBeUndefined(); expect(r.say).toMatch(/resistor/);
  });
  test("a half-wired part that isn't needed doesn't get in the way", () => expect(ask(rigged(["red3"]), "blink green").sketch).toBeDefined());
  test("fading needs a PWM pin", () => {
    const d = rigged(["red1"]); d.wires.push(wire("x", "uno.D13", "r-red.1"));
    const r = ask(d, "fade red");
    expect(r.sketch).toBeUndefined(); expect(r.say).toMatch(/pin 13/); expect(r.say).toMatch(/3, 5, 6, 9, 10 or 11/);
  });
  test("LEDs sharing a pin always light together, and it says so", () => {
    const d = rigged(["green1"]); d.wires.push(wire("x", "uno.D9", "r-green.1"));
    for (const p of d.parts) if (p.type === "resistor") p.props.ohms = 470; // two at 220 would overload the pin
    const r = ask(d, "blink red");
    expect(r.sketch).toBeDefined(); expect(r.say).toMatch(/share/);
  });
  test("an empty bench or no board", () => {
    expect(ask(doc([part("uno", "arduino-uno", 0, 0)], []), "blink red").say).toMatch(/don't see/);
    expect(ask(doc([], []), "blink red").say).toMatch(/Arduino Uno/);
  });
});

describe("conversation", () => {
  test("asks which LED, then finishes the job", () => {
    const q = ask(rigged(), "blink the led twice then wait a second");
    expect(q.say).toMatch(/Which/); expect(q.sketch).toBeUndefined();
    const r = ask(rigged(), "blink the led twice then wait a second", "the green one");
    expect(r.sketch!.code).toContain("GREEN_LED = 10");
    expect(r.memory.plan!.tasks[0].act).toMatchObject({ lamps: ["green"], times: 2, rest: 1000 });
  });
  test("a new request drops the open question", () => expect(ask(rigged(), "blink the led", "fade red").memory.plan!.tasks[0].act.do).toBe("fade"));
  test("follow-ups build on the last sketch, and undo steps back", () => {
    expect(ask(rigged(), "blink red", "faster").sketch!.code).toContain("delay(250)");
    const r = ask(rigged(), "blink red", "faster", "undo");
    expect(r.undo).toBe(true); expect(r.memory.plan!.tasks[0].act).toMatchObject({ on: 500 });
  });
  test("a misunderstanding doesn't lose the thread", () => expect(ask(rigged(), "blink red", "play a song", "faster").sketch!.code).toContain("delay(250)"));
  test("what's wrong? passes on the coach's advice", () => {
    expect(ask(rigged(["red3"]), "what's wrong?").say).toMatch(/GND/);
    const t = TEMPLATES[0].doc();
    expect(ask(t, "what's wrong?").say).toMatch(/wiring looks right/);
  });
  test("why isn't it lit? notices when the code is the reason", () => {
    const d = TEMPLATES[0].doc(); d.files[0].content = "void setup() { pinMode(13, OUTPUT); }\nvoid loop() { }";
    expect(ask(d, "why isn't it lit?").say).toMatch(/code never turns it on/i);
    d.files[0].content = "void setup() {\n  pinMode(13, OUTPUT)\n}\nvoid loop() { }";
    expect(ask(d, "what's wrong?").say).toMatch(/[Ll]ine 2/);
  });
  test("what does this code do? reports what it saw", () => {
    expect(ask(TEMPLATES[0].doc(), "what does this code do?").say).toMatch(/red LED.*on for 1 second.*off for 1 second[^]*"on"/);
    expect(ask(TEMPLATES[1].doc(), "what does this code do?").say).toMatch(/green LED[^]*hold/);
    expect(ask(TEMPLATES[2].doc(), "what does this code do?").say).toMatch(/blue LED.*fades/);
  });
  test("which pin?", () => expect(ask(rigged(), "which pin is the red led on?").say).toMatch(/red LED.*pin 9/));
  test("answers quickly enough to feel like a conversation", () => {
    const t = performance.now(); ask(rigged(), "traffic light and blink blue");
    expect(performance.now() - t).toBeLessThan(2500);
  });
});
