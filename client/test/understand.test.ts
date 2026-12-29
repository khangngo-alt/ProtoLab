import { describe, expect, test } from "vitest";
import type { Action, Plan } from "../src/ta/chat/plan";
import { understand, type Bench } from "../src/ta/chat/understand";

const bench: Bench = {
  lamps: [{ id: "red", color: "red", pin: 12 }, { id: "yellow", color: "yellow", pin: 11 }, { id: "green", color: "green", pin: 10 }],
  buttons: [{ id: "btn", pin: 2 }],
};
const act = (a: Action): string => a.do === "blink" ? `blink ${a.lamps} ${a.on}/${a.off}${a.times ? ` x${a.times}` : ""}${a.rest ? ` rest ${a.rest}` : ""}`
  : a.do === "fade" ? `fade ${a.lamps} ${a.ms}` : a.do === "chase" ? `chase ${a.steps.map((s) => `${s.lamps}:${s.ms}`).join(" ")}${a.rest ? ` rest ${a.rest}` : ""}`
  : a.do === "print" ? `print "${a.text}"${a.every ? ` every ${a.every}` : ""}` : a.do === "report" ? "report" : `${a.do} ${a.lamps}`;
const brief = (p: Plan) => p.tasks.map((t) => `${t.when === "always" ? "" : `${t.when}: `}${act(t.act)}${t.otherwise ? ` else ${act(t.otherwise)}` : ""}`).join(" + ");
const say = (text: string, last?: Plan, b = bench) => { const r = understand(text, b, last); return r.kind === "plan" ? brief(r.plan) : r.kind === "question" ? `? ${r.about}` : r.kind === "ask" ? `ask ${r.what}` : r.kind; };

describe("requests", () => {
  test.each([
    ["turn on the red LED", "on red"],
    ["Can you please switch the green light on?", "on green"],
    ["light up the yellow one", "on yellow"],
    ["turn everything off", "off red,yellow,green"],
    ["turn on all the LEDs", "on red,yellow,green"],
    ["blink the red LED", "blink red 500/500"],
    ["make the red led flash quickly", "blink red 150/150"],
    ["blnk the yelow led", "blink yellow 500/500"],
    ["blink red and green together", "blink red,green 500/500"],
    ["blink the red LED every 2 seconds", "blink red 1000/1000"],
    ["blink red 5 times per second", "blink red 100/100"],
    ["blink the red led 3 times", "blink red 500/500 x3"],
    ["blink the red LED twice, then wait a second", "blink red 500/500 x2 rest 1000"],
    ["blink red for 4 seconds", "blink red 500/500 x4"],
    ["turn the red LED on and off", "blink red 500/500"],
    ["turn the red led on for 1 second and off for 2 seconds", "blink red 1000/2000"],
    ["turn on red, wait half a second, turn it off, wait 1 second", "blink red 500/1000"],
    ["turn on the green led for 2 seconds", "blink green 2000/200 x1"],
    ["fade the green LED in and out", "fade green 1000"],
    ["make red breathe slowly", "fade red 2500"],
    ["fade green over 3 seconds", "fade green 3000"],
    ["make the lights take turns", "chase red:500 yellow:500 green:500"],
    ["alternate red and green every 200ms", "chase red:200 green:200"],
    ["turn on red for 2 seconds then green for 1 second", "chase red:2000 green:1000"],
    ["make a traffic light", "chase green:3000 yellow:1000 red:3000"],
    ["blink red and fade green", "blink red 500/500 + fade green 1000"],
    ["turn on the LED on pin 11", "on yellow"],
    ["blink red and turn on the others", "blink red 500/500 + on yellow,green"],
    ['print "hello there" every second', 'print "hello there" every 1000'],
    ["print hello", 'print "hello"'],
  ])("%s", (text, want) => expect(say(text)).toBe(want));
});
describe("buttons", () => {
  test.each([
    ["turn on the red led when I press the button", "hold: on red"],
    ["when the button is pressed, turn on green", "hold: on green"],
    ["while I hold the button blink red", "hold: blink red 500/500"],
    ["hold the button to fade the green led", "hold: fade green 1000"],
    ["the button should turn on the yellow LED", "hold: on yellow"],
    ["make the red LED blink faster when I hold the button", "hold: blink red 150/150 else blink red 500/500"],
    ["turn on red when I press the button, otherwise green", "hold: on red else on green"],
    ["blink red, but turn it off when I hold the button", "hold: off red else blink red 500/500"],
    ["blink the red led 3 times when i press the button", "hold: blink red 500/500 x3"],
    ["toggle the red LED with the button", "toggle: on red"],
    ["press the button once to turn on red and again to turn it off", "toggle: on red"],
    ["blink green and turn on red while the button is held", "blink green 500/500 + hold: on red"],
    ['print "ouch" when I press the button', 'hold: print "ouch"'],
    ["print the button state", "report"],
    ["tell me when the button is pressed", "report"],
  ])("%s", (text, want) => expect(say(text)).toBe(want));
});
describe("follow-ups", () => {
  const blink = understand("blink red", bench), last = blink.kind === "plan" ? blink.plan : undefined;
  test.each([
    ["faster", "blink red 250/250"], ["slower please", "blink red 1000/1000"], ["much faster", "blink red 125/125"],
    ["make it 2 seconds", "blink red 2000/2000"], ["every 3 seconds", "blink red 1500/1500"],
    ["the green one instead", "blink green 500/500"], ["do the green one too", "blink red,green 500/500"],
    ["now fade it", "fade red 1000"], ["only 3 times", "blink red 500/500 x3"],
    ["also turn on green", "blink red 500/500 + on green"],
    ["faster when I hold the button", "hold: blink red 150/150 else blink red 500/500"],
    ["blink green", "blink green 500/500"],
  ])("%s", (text, want) => expect(say(text, last)).toBe(want));
  test("make no sense without something to follow", () => { expect(say("faster")).toBe("unknown"); expect(say("make it 2 seconds")).toBe("unknown"); });
  test("faster means nothing for a light that just stays on", () => {
    const on = understand("turn on red", bench);
    expect(say("faster", on.kind === "plan" ? on.plan : undefined)).toBe("unknown");
  });
});
describe("questions", () => {
  test.each([
    ["what's wrong?", "? wrong"], ["why isn't it lit?", "? wrong"], ["check my wiring", "? wrong"], ["it doesn't work", "? wrong"],
    ["what does this code do?", "? code"], ["explain the sketch", "? code"], ["help", "? help"], ["what can you do?", "? help"],
    ["which pin is the red LED on?", "? pins"], ["hi", "? hello"], ["thanks!", "? thanks"], ["undo", "undo"], ["go back", "undo"],
  ])("%s", (text, want) => expect(say(text)).toBe(want));
});
describe("phrasings that were once misread", () => {
  test.each([
    ["blink red fast and green slow", "blink red 150/150 + blink green 1000/1000"],
    ["blink red 3 times every 5 seconds", "blink red 500/500 x3 rest 2000"],
    ["blink red 10 times every 5 seconds", "blink red 200/200 x10 rest 1000"],
    ["hold the button for 2 seconds to turn on red", "unknown"],
    ["turn on red and green when I press the button", "hold: on red,green"],
    ["flash red, yellow and green one after another", "chase red:500 yellow:500 green:500"],
    ["make the red light blink when the button is not pressed", "hold: off red else blink red 500/500"],
    ["turn off the red led when I press the button", "hold: off red else on red"],
    ["switch between red and green", "chase red:500 green:500"],
    ["turn on red when I press the button and green otherwise", "hold: on red else on green"],
    ["turn on pin 10", "on green"], ["light the red one up", "on red"],
    ["blink the red LED and the green LED", "blink red,green 500/500"],
    ["when I press the button turn on red and when I let go turn on green", "hold: on red else on green"],
  ])("%s", (text, want) => expect(say(text)).toBe(want));
  const b = understand("blink red", bench), last = b.kind === "plan" ? b.plan : undefined;
  test.each([
    ["twice as fast", "blink red 250/250"], ["half as fast", "blink red 1000/1000"], ["5 times faster", "blink red 100/100"], ["longer", "blink red 1000/1000"],
    ["and yellow", "blink red,yellow 500/500"], ["add green", "blink red,green 500/500"], ["make it green", "blink green 500/500"],
    ["turn it off when I press the button", "hold: off red else blink red 500/500"],
    ["only when I press the button", "hold: blink red 500/500"], ["now do it when I press the button", "hold: blink red 500/500"],
  ])("after a blink: %s", (text, want) => expect(say(text, last)).toBe(want));
  test("a question it can't answer isn't blamed on a word", () => expect(understand("what is a resistor", bench)).toMatchObject({ kind: "unknown", why: expect.stringContaining("question") }));
});
describe("never guesses", () => {
  test.each([
    ["blink the LED", "ask lamp"], ["blink the purple LED", "missing"], ["blink the blue LED", "missing"],
    ["spin the servo", "missing"], ["play a song", "unknown"], ["blink red randomly", "unknown"], ["don't blink red", "unknown"],
    ["blink red unless the button is pressed", "unknown"], ["blink red twice then blink green twice", "unknown"], ["blink red and fade red", "unknown"],
    ["blink red every 5 minutes", "unknown"], ["asdfgh", "unknown"], ["", "unknown"], ["why do I need a resistor?", "unknown"], ["blink", "ask lamp"],
    ["turn the red LED to the right", "unknown"],
  ])("%s", (text, want) => expect(say(text)).toBe(want));
  test("says which word it didn't know", () => expect(understand("blink red randomly", bench)).toMatchObject({ why: expect.stringContaining("randomly") }));
  test("one LED needs no question; a second red one does", () => {
    expect(say("blink the LED", undefined, { lamps: [bench.lamps[0]], buttons: [] })).toBe("blink red 500/500");
    expect(say("blink red", undefined, { lamps: [...bench.lamps, { id: "red2", color: "red", pin: 9 }], buttons: [] })).toBe("ask lamp");
  });
  test("needs a button, and asks which when there are two", () => {
    expect(say("turn on red when I press the button", undefined, { ...bench, buttons: [] })).toBe("missing");
    const two = { ...bench, buttons: [{ id: "a", pin: 2 }, { id: "b", pin: 3 }] };
    expect(say("turn on red when I press the button", undefined, two)).toBe("ask button");
    expect(say("turn on red when I press the button on pin 3", undefined, two)).toBe("hold: on red");
  });
});
