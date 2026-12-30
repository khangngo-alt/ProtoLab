import { expect, test } from "vitest";
import { ask, counter, digitPhrases, gadgetKit, gadgetPhrases, ledPhrases, motionKit, motionPhrases, rigged, screenKit, showPhrases, tiltPhrases } from "../benches";
import { TEMPLATES } from "../../src/lib/templates";

const lit = TEMPLATES.find((t) => t.name === "Button and LED")!.doc();
test.each(["play the star wars theme on the LED", "blink morse code for SOS", "blink the LED unless the button is pressed", "make the LED flicker like a candle", "make the LED dance", "make a sandwich", "blink the LED for 3 hours"])("\"%s\" is too much, so Gemini is offered", (t) => { const r = ask(lit, t); expect(r.stuck).toBe(true); expect(r.sketch).toBeUndefined(); });
test.each(["blink the LED", "help", "what's wrong?", "what does this code do?", "what is a resistor?", "undo", "hello", "thanks", "which pins am I using?", "???", "sweep the servo", "print the distance", "I want to make a night light", "how do I build an alarm?", "what can I build?", "is anything on the I2C wires?"])("\"%s\" has an answer here, so it isn't", (t) => expect(ask(lit, t).stuck).toBeUndefined());
const groups = [["LED", ledPhrases, rigged()], ["gadget", gadgetPhrases, gadgetKit()], ["digit", digitPhrases, counter], ["motion", motionPhrases, motionKit()], ["screen", showPhrases, screenKit("oled")], ["tilt", tiltPhrases, screenKit("oled")]] as const;
test.each(groups)("every %s phrase that got code still does, without the button", (_n, phrases, d) => { let made = 0; for (const x of phrases) { const p = typeof x === "string" ? x : x[0]; const r = ask(d, p); if (r.sketch) { made++; expect(r.stuck, p).toBeUndefined(); } } expect(made).toBeGreaterThan(0); }, 60_000);
