import { describe, expect, test } from "vitest";
import { askedAbout } from "../../src/explain/ask";
import { newProjectDoc } from "../../src/lib/starter";
import { PARTS } from "../../src/parts/registry";
import { respond } from "../../src/ta/chat/respond";
import { part } from "../fixtures";

const uno = newProjectDoc("arduino-uno"), pico = newProjectDoc("raspberry-pi-pico"), empty = { ...uno, parts: [], wires: [] };
const ask = (t: string, d = uno) => respond(t, d, { past: [] });
describe("questions about parts", () => {
  test.each<[string, string, "what" | "wire"]>([
    ["what is a capacitor?", "capacitor", "what"], ["What's an LED?", "led", "what"], ["what are resistors", "resistor", "what"], ["how does a servo work?", "servo", "what"], ["what does a potentiometer do", "potentiometer", "what"], ["explain the breadboard", "breadboard-half", "what"],
    ["tell me about the pir", "pir", "what"], ["what is an ultrasonic sensor", "hc-sr04", "what"], ["what is a DHT11", "dht", "what"], ["what is a raspberry pi", "raspberry-pi-4", "what"], ["what is an oled", "oled", "what"], ["what is a 7-segment display?", "seven-segment", "what"],
    ["how do I wire a servo?", "servo", "wire"], ["what is a transistor", "npn", "what"], ["how do I wire the stepper motor", "stepper", "wire"], ["what is a uln2003", "uln2003", "what"], ["what does the remote do", "ir-receiver", "what"], ["how do I connect the buck converter", "buck", "wire"], ["what is a battery pack", "battery-aa", "what"], ["how to connect a button", "pushbutton", "wire"], ["how do i hook up the motor driver", "l298n", "wire"], ["how can I use a light sensor", "ldr", "wire"], ["where does the resistor go", "resistor", "wire"], ["how do I wire up an LCD screen (16 pins)", "lcd-1602", "wire"], ["how do I plug in a buzzer", "buzzer-active", "wire"],
  ])("%s", (text, type, how) => expect(askedAbout(text, uno)).toEqual({ type, how }));
  test.each(PARTS.map((p) => [p.name, p.type]))("knows %s by name", (name, type) => { for (const q of [`what is a ${name}?`, `how do I wire a ${name}?`]) expect(askedAbout(q, uno)?.type, q).toBe(type); });
  test("the one on the bench wins when a name fits several", () => { const d = { ...uno, parts: [...uno.parts, part("s", "lcd-1602", 0, 0)] }; expect(askedAbout("what is an lcd", d)!.type).toBe("lcd-1602"); expect(askedAbout("what is an lcd", uno)!.type).toBe("lcd-i2c"); });
  test("answers for the board on the bench, and offers the page", () => {
    const r = ask("how do I wire a potentiometer?", pico); expect(r.page).toBe("potentiometer"); expect(r.sketch).toBeUndefined(); expect(r.say).toMatch(/3\.3V/); expect(r.say).toMatch(/GP26/); expect(r.say).not.toMatch(/5V/);
    expect(ask("how do I wire a potentiometer?").say).toMatch(/One outer leg: 5V[^]*A0/); expect(ask("what is a resistor?", empty).say).toMatch(/holds back current/);
  });
  test("the job in hand isn't forgotten", () => { const past = { past: [], plan: { tasks: [] } }; expect(respond("what is an LED", uno, past).memory).toBe(past); });
});
test.each(["what is the temperature", "print the temperature", "what is the distance", "what is pin 9 doing", "what is GPIO25 doing?", "what does this code do?", "what's wrong?", "what pins am I using?", "which pin is the red led on?", "explain this code", "why isn't the LED on?", "blink the LED", "show the temperature on the screen", "what can you do", "how does this work", "sweep the servo", "what is a banana", "how do I wire a rocket", "what is the light level", "what is i2c", "how do I use this"])("isn't about a part: %s", (t) => expect(askedAbout(t, uno)).toBeNull());
