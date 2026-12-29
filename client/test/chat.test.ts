import { describe, expect, test } from "vitest";
import { TEMPLATES } from "../src/lib/templates";
import { compile } from "../src/runtime/cpp/compile";
import { prove } from "../src/ta/chat/prove";
import { readRig } from "../src/circuit/hardware";
import { doc, part, wire } from "./fixtures";
import { ask, ledPhrases, rigged } from "./benches";

test("reads which pin drives each part, and which way round", () => {
  const rig = readRig(rigged());
  expect(rig.lamps.map((l) => [l.id, l.pin, l.on])).toEqual([["red", 9, 1], ["green", 10, 1], ["yellow", 11, 1], ["blue", 6, 0]]);
  expect(rig.buttons).toMatchObject([{ id: "btn", pin: 2, mode: "input_pullup", pressed: 0 }]);
});

describe("every sketch it offers does what was asked", () => {
  test.each(ledPhrases)("%s", (text) => {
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
