import { describe, expect, test } from "vitest";
import { TEMPLATES } from "../src/lib/templates";
import { respond } from "../src/ta/chat/respond";
import { understandSignal } from "../src/ta/chat/signals";
import { blinkDoc, doc, part, wire } from "./fixtures";

const ask = (d: ReturnType<typeof doc>, text: string) => respond(text, d, { past: [] }).say;
const t = (name: string) => TEMPLATES.find((x) => x.name === name)!.doc();
describe("asking about a signal", () => {
  test.each([
    ["what is pin 9 doing?", 9], ["What's pin 13 doing", 13], ["what's happening on pin 6?", 6], ["what does pin 9 do", 9], ["explain the signal on pin 3", 3], ["is pin 5 high or low?", 5], ["how fast is pin 9 switching?", 9],
    ["what is A0 doing", 14], ["what is pin A2 doing", 16], ["is pin 9 using pwm", 9], ["why is pin 7 floating?", 7], ["show me the signal on pin 9", 9], ["tell me what pin 10 is doing", 10], ["what is the serial pin sending?", "serial"],
    ["is anything on the I2C wires?", "bus"], ["what's happening on the i2c bus", "bus"], ["what is SDA doing?", "bus"], ["is anything answering on i2c", "bus"], ["what is being sent over I2C?", "bus"],
  ])("%s", (text, pin) => expect(understandSignal(text)).toEqual({ pin }));
  test.each(["blink pin 9", "turn on the LED on pin 9", "what pin is the LED on?", "which pin is the red LED on?", "find the I2C address", "what's wrong?", "what does this code do?", "show the temperature on the LCD", "beep when pin 2 is low", "print the value of A0", "is the red LED on?", "make pin 9 pulse", "what is a resistor"])
    ("leaves alone: %s", (text) => expect(understandSignal(text)).toBeNull());
});
describe("the answer", () => {
  test.each([
    ["PWM explorer", "what is pin 9 doing?", /Pin 9 \(yellow LED\) uses PWM: it switches HIGH and LOW 490 times a second, and is HIGH between 25% and 50% of the time\./],
    ["Fading LED", "what is pin 9 doing?", /between 0% and 100%/],
    ["Knob-controlled servo", "what is pin 9 doing?", /servo a pulse of 1\.\d+ ms, 50 times a second/],
    ["Parking sensor", "what is pin 9 doing?", /\(Trig, distance sensor\) goes HIGH (\d+ times, )?for (about )?1\d µs/],
    ["Parking sensor", "what is pin 1 doing?", /sends Serial text at 9600 bits a second/],
    ["Weather screen", "what is pin 2 doing?", /goes HIGH \d+ times, for between 2\d µs and/], ["Reaction game", "what is pin 11 doing?", /goes HIGH \d+ times right at the start, then stays LOW/],
    ["Button and LED", "what is pin 2 doing?", /\(button\) stays HIGH\. While you hold the button, it stays LOW\./],
    ["Tilt level", "is anything on the I2C wires?", /0x3C and 0x68 answer\./],
    ["I2C detective", "what is A4 doing?", /one of the two I2C wires.*0x27 and 0x68 answer\. The sketch also calls 124 addresses/],
    ["Blink", "is anything on the I2C wires?", /silent/], ["Blink", "what is pin 5 doing?", /Nothing is wired to pin 5/], ["Blink", "what is pin 40 doing?", /no pin 40/],
  ])("%s, %s", (name, text, want) => expect(ask(t(name), text)).toMatch(want));
  // Each one runs its own simulation, so together they came close to the time one test may take.
  const uno = part("uno", "arduino-uno", 0, 0);
  test("a blink", () => expect(ask(blinkDoc(), "what is pin 13 doing?")).toMatch(/Pin 13 \(red LED\) goes HIGH for 1 s, then LOW for 1 s, over and over\./));
  test("a tone", () => expect(ask(doc([uno], [], "void setup(){ tone(8, 440); } void loop(){ digitalRead(3); }"), "what is pin 8 doing?")).toMatch(/plays a tone: it goes HIGH and LOW 440 times a second/));
  test("a loose pin", () => expect(ask(doc([uno], [], "void setup(){} void loop(){ digitalRead(3); }"), "what is pin 3 doing?")).toMatch(/is floating/));
  test("a broken sketch", () => expect(ask(doc([uno], [], "void setup(){ oops } void loop(){}"), "what is pin 3 doing?")).toMatch(/Line 1/));
  test("I2C with a wrong address, and with a wire on GND", () => {
    const L = `#include <LiquidCrystal_I2C.h>\nLiquidCrystal_I2C lcd(0x3F, 16, 2);\nvoid setup(){ lcd.init(); }\nvoid loop(){}`, parts = [part("uno", "arduino-uno", 0, 0), part("x", "lcd-i2c", 60, 0, { address: "0x27", contrast: 0.6 })];
    const wires = [wire("1", "uno.5V", "x.VCC"), wire("2", "uno.GND1", "x.GND"), wire("3", "uno.A4", "x.SDA"), wire("4", "uno.A5", "x.SCL")];
    expect(ask(doc(parts, wires, L), "is anything on the i2c wires?")).toMatch(/Nobody answers\. The sketch calls 0x3F, but nobody is there/);
    expect(ask(doc(parts, [...wires, wire("5", "uno.A5", "uno.GND2")], L), "is anything on the i2c wires?")).toMatch(/held LOW/);
  });
});
