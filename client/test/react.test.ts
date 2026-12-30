import { describe, expect, test } from "vitest";
import type { Motion } from "../src/ta/chat/plan";
import { ask, showBrief } from "./benches";
import { doc, part, wiring } from "./fixtures";

/** Light, soil and tilt sensors with everything they could switch, on an Uno. */
const bench = (without: string[] = []) => {
  const d = doc([
    part("uno", "arduino-uno", 0, 0), part("r1", "resistor", 40, 0, { ohms: 220 }), part("led", "led", 50, 0, { color: "red" }), part("ldr", "ldr", 70, 0), part("r2", "resistor", 80, 0, { ohms: 10_000 }), part("plant", "soil", 90, 0), part("tip", "mpu6050", 100, 0),
    part("buz", "buzzer-passive", 120, 0), part("arm", "servo", 140, 0), part("eye", "hc-sr04", 160, 0), part("btn", "pushbutton", 180, 0), part("drv", "l298n", 40, 40), part("fan", "dc-motor", 80, 40), part("bat", "battery-9v", 110, 40), part("scr", "oled", 140, 40, { address: "0x3C" }),
  ], wiring(...`uno.D9 r1.1,r1.2 led.A,led.K uno.GND1,uno.5V ldr.1,ldr.2 uno.A1,uno.A1 r2.1,r2.2 uno.GND1,uno.5V plant.VCC,uno.GND1 plant.GND,plant.AOUT uno.A0,uno.5V tip.VCC,uno.GND1 tip.GND,uno.A4 tip.SDA,uno.A5 tip.SCL,uno.D8 buz.P,buz.N uno.GND1,uno.5V arm.VCC,uno.GND1 arm.GND,uno.D6 arm.SIG,uno.5V eye.VCC,uno.GND1 eye.GND,uno.D12 eye.TRIG,uno.D11 eye.ECHO,uno.D2 btn.1a,btn.2a uno.GND1,bat.+ drv.12V,bat.- drv.GND,uno.GND1 drv.GND,uno.D7 drv.IN1,uno.D4 drv.IN2,drv.OUT1 fan.1,drv.OUT2 fan.2,uno.5V scr.VCC,uno.GND1 scr.GND,uno.A4 scr.SDA,uno.A5 scr.SCL`.split(",")));
  return { ...d, parts: d.parts.filter((p) => !without.includes(p.id)), wires: d.wires.filter((w) => !without.includes(w.from.part) && !without.includes(w.to.part)) };
};
// Two more parts than the Uno's 5V pin likes would only be in the way, so each phrase gets the parts it is about.
const all = bench();
describe("a sensor switches anything", () => test.each([
  ["turn on the LED when the soil is dry", "on dry: led"], ["light up the red LED when my plant is thirsty", "on dry: led"], ["turn on the light when the plant needs water", "on dry: led"], ["beep when the plant needs watering", "on dry: buz"], ["turn off the LED when the soil is wet", "off wet: led"],
  ["turn on the LED when it's dry", "on dry: led"], ["beep when the soil gets too dry", "on dry: buz"], ["turn on the fan when the soil is wet", "on wet: fan"], ["move the servo when the soil is dry", "on dry: arm"],
  ["beep when it's dark", "on dark: buz"], ["turn on the fan when it's bright", "on bright: fan"], ["move the servo when it gets dark", "on dark: arm"], ["turn on the LED and beep when it's dark", "on dark: led buz"], ["sound the alarm when it's bright", "on bright: buz"],
  ["turn on the fan when I tilt it", "on tilted: fan"], ["move the arm when it's tilted", "on tilted: arm"], ["turn on the LED when it's tilted", "on tilted: led"], ["beep when it tilts", "on tilted: buz"],
  ["move the servo when something is close", "on near: arm"], ["turn the servo when I press the button", "on pressed: arm"], ["swing the arm when something is closer than 30 cm", "on near: arm"],
] as const)("%s", (text, want) => { const r = ask(all, text); expect(r.say).toMatch(/did just that/); expect(showBrief(r.memory.plan!.gadget as Motion)).toBe(want); }));
describe("soil readings", () => test.each([["print the soil moisture", "readout"], ["plot the moisture sensor", "readout"], ["show me how wet the soil is", "readout"], ["show the soil moisture on the screen", "live"], ["show how wet the plant is on the OLED", "live"]])("%s", (text, job) => {
  const r = ask(all, text); expect(r.say).toMatch(/did just that/); expect(r.memory.plan!.gadget!.do).toBe(job); expect(JSON.stringify(r.memory.plan)).toMatch(/plant/);
}));
test("words that already meant something still do", () => {
  expect(ask(all, "turn on the LED when it's dark").memory.plan!.gadget!.do).toBe("sense"); expect(ask(all, "sweep the servo").memory.plan!.gadget!.do).toBe("sweep"); expect(ask(all, "set the servo to 90 degrees").memory.plan!.gadget!.do).toBe("angle");
});
test("says what is missing, and doesn't drop what it can't do", () => {
  expect(ask(bench(["plant"]), "beep when the soil is dry").say).toMatch(/Soil moisture sensor.*Aout/); expect(ask(bench(["arm"]), "move the servo when it's dark").say).toMatch(/servo/);
  for (const t of ["turn on the LED when the soil is dry and it's dark", "beep when the soil is not dry", "turn on the LED unless the soil is wet"]) expect(ask(all, t).sketch, t).toBeUndefined();
});
