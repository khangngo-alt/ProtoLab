import type { ProjectDoc } from "@protolab/shared";
import { describe, expect, test } from "vitest";
import { coach } from "../src/circuit/coach";
import { readRig } from "../src/circuit/hardware";
import type { Show } from "../src/ta/chat/plan";
import { respond, type ChatMemory } from "../src/ta/chat/respond";
import { doc, part, wire } from "./fixtures";

const ask = (d: ProjectDoc, ...lines: string[]) => { let memory: ChatMemory = { past: [] }, r!: ReturnType<typeof respond>; for (const l of lines) { r = respond(l, d, memory); memory = r.memory; } return r; };
const w = (list: string) => list.trim().split(/\s*,\s*/).map((s, i) => { const [a, b] = s.split(" "); return wire(`w${i}${a}`, a, b); });
type Screen = "lcd-i2c" | "lcd-1602" | "oled" | "none";
/** A screen of one kind with every part it could show, all wired up. */
const kit = (screen: Screen, without: string[] = [], props: Record<string, string | number> = {}) => {
  const parts = [
    part("uno", "arduino-uno", 0, 0), part("air", "dht", 80, 0, { kind: "DHT11" }), part("r2", "resistor", 190, 0, { ohms: 10_000 }), part("eye", "hc-sr04", 60, 0), part("pot", "potentiometer", 160, 0, { ohms: 10_000, turn: 0.5 }), part("tip", "mpu6050", 100, 0),
    part("r1", "resistor", 140, 0, { ohms: 220 }), part("led", "led", 150, 0, { color: "red" }), part("buz", "buzzer-passive", 170, 0), part("ldr", "ldr", 210, 0), part("r3", "resistor", 220, 0, { ohms: 10_000 }),
    ...(screen === "none" ? [] : [part("scr", screen, 40, 60, { ...(screen === "lcd-i2c" ? { address: "0x3F", contrast: 0.6 } : screen === "oled" ? { address: "0x3C" } : {}), ...props })]), ...(screen === "lcd-1602" ? [part("r4", "resistor", 240, 0, { ohms: 220 }), part("cr", "potentiometer", 260, 0, { ohms: 10_000, turn: 0.95 })] : []),
  ];
  const wires = w(`uno.5V air.VCC, uno.GND1 air.GND, uno.D7 air.DATA, uno.5V r2.1, r2.2 air.DATA, uno.5V eye.VCC, uno.GND1 eye.GND, uno.D9 eye.TRIG, uno.D10 eye.ECHO, uno.GND1 pot.1, uno.5V pot.2, pot.W uno.A0, uno.5V tip.VCC, uno.GND1 tip.GND, uno.A4 tip.SDA, uno.A5 tip.SCL,
    uno.D8 r1.1, r1.2 led.A, led.K uno.GND1, uno.D6 buz.P, buz.N uno.GND1, uno.5V ldr.1, ldr.2 uno.A1, uno.A1 r3.1, r3.2 uno.GND1${screen === "lcd-i2c" || screen === "oled" ? ", uno.5V scr.VCC, uno.GND1 scr.GND, uno.A4 scr.SDA, uno.A5 scr.SCL"
    : screen === "lcd-1602" ? ", uno.GND1 scr.VSS, uno.5V scr.VDD, uno.D12 scr.RS, uno.GND1 scr.RW, uno.D11 scr.E, uno.D5 scr.D4, uno.D4 scr.D5, uno.D3 scr.D6, uno.D2 scr.D7, uno.5V r4.1, r4.2 scr.A, scr.K uno.GND1, uno.5V cr.1, uno.GND1 cr.2, cr.W scr.V0" : ""}`);
  return doc(parts.filter((p) => !without.includes(p.id)), wires.filter((x) => !without.includes(x.from.part) && !without.includes(x.to.part)));
};
const brief = (g: Show) => g.do === "words" ? `${g.scroll ? "scroll" : "write"} ${g.text}` : g.do === "live" ? `live ${g.what}` : g.do === "lean" ? `${g.off ? "off" : "on"} tilted: ${[...g.lamps, g.buzzer].filter(Boolean).join(" ")}` : g.do;
const DONE = /I ran it on your circuit and it did just that/;

test("reads the screens and the tilt sensor, with their addresses and pins", () => {
  expect(readRig(kit("lcd-i2c"))).toMatchObject({ screens: [{ id: "scr", kind: "lcd-i2c", address: 0x3f }], tilts: [{ id: "tip", address: 0x68 }] });
  expect(readRig(kit("lcd-1602")).screens).toEqual([{ id: "scr", kind: "lcd", pins: [12, 11, 5, 4, 3, 2] }]);
  for (const s of ["lcd-i2c", "lcd-1602", "oled", "none"] as const) expect(coach(kit(s))).toEqual([]);
});

const cases: [string, string][] = [
  ["write hello on the screen", "write hello"], ["print Hello World on the display", "write Hello World"], [`write "Hi there!" on the screen`, "write Hi there!"], ["show the words good morning on the screen", "write good morning"], ["make the screen say welcome", "write welcome"], ["put my name is Sam onto the screen", "write my name is Sam"], ["can you write Hello on my screen please", "write Hello"],
  ["scroll welcome across the screen", "scroll welcome"], ["scroll hello world on the screen", "scroll hello world"], ["make hello scroll across the screen", "scroll hello"],
  ["show the temperature on the screen", "live temperature"], ["display the temperature on the screen", "live temperature"], ["what's the temperature? show it on the screen", "live temperature"], ["put the humidity on the display", "live humidity"], ["show the temperature and humidity on the screen", "live weather"], ["show the weather on the screen", "live weather"],
  ["show the distance on the screen", "live distance"], ["print how far away something is on the screen", "live distance"], ["show the knob on the screen", "live knob"], ["show the knob value on the display", "live knob"], ["show the light level on the screen", "live light"],
  ["count seconds on the screen", "live seconds"], ["show a timer on the screen", "live seconds"], ["count the seconds on the display", "live seconds"], ["show the tilt on the screen", "live tilt"], ["draw a smiley on the screen", "smile"], ["draw a smiley", "smile"], ["show a smiley face on the display", "smile"],
];
describe.each(["lcd-i2c", "lcd-1602", "oled"] as const)("on the %s", (kind) => {
  const bench = kit(kind);
  test.each(cases)("%s", (text, want) => { const r = ask(bench, text); expect(r.say).toMatch(DONE); expect(brief(r.memory.plan!.gadget as Show)).toBe(want); expect(r.sketch!.explain.length).toBeGreaterThan(0); });
  test("the finished code brings no complaints from the coach", () => { for (const t of ["write hi on the screen", "show the weather on the screen"]) { const d = { ...bench, files: [{ ...bench.files[0], content: ask(bench, t).sketch!.code }] }; expect(coach(d)).toEqual([]); } });
  test("reads the screen back when asked about the code", () => {
    const d = { ...bench, files: [{ ...bench.files[0], content: ask(bench, "write hello on the screen").sketch!.code }] };
    expect(ask(d, "what does this code do?").say).toMatch(kind === "oled" ? /OLED screen shows a picture or text/ : /LCD shows "hello"/);
  });
});
test("the names LCD and OLED work, and pick the right one", () => {
  expect(ask(kit("oled"), "write hi on the OLED").say).toMatch(DONE); expect(ask(kit("lcd-i2c"), "write hi on the LCD").say).toMatch(DONE);
  expect(ask(kit("oled"), "write hi on the LCD").say).toMatch(/don't see a screen/); expect(ask(kit("lcd-i2c"), "write hi on the OLED").say).toMatch(/don't see an OLED/);
});
test("the sketch uses the part's own address", () => { expect(ask(kit("lcd-i2c"), "write hi on the screen").sketch!.code).toContain("lcd(0x3F, 16, 2)"); expect(ask(kit("oled", [], { address: "0x3D" }), "write hi on the screen").sketch!.code).toContain("0x3D"); });

describe("tilt and addresses", () => {
  const bench = kit("none");
  test.each([
    ["print the tilt", "tilts"], ["show me the tilt angle", "tilts"], ["read the tilt sensor", "tilts"], ["plot the accelerometer", "tilts"], ["turn on the LED when it's tilted", "on tilted: led"], ["turn on the red LED when I tilt it", "on tilted: led"], ["light the LED if the sensor tips over", "on tilted: led"], ["beep when it tilts", "on tilted: buz"], ["sound the alarm when it is tilted", "on tilted: buz"], ["turn off the LED when it's tilted", "off tilted: led"],
    ["find the I2C address", "scan"], ["what's my I2C address?", "scan"], ["scan for I2C addresses", "scan"], ["run an I2C scanner", "scan"],
  ])("%s", (text, want) => { const r = ask(bench, text); expect(r.say).toMatch(DONE); expect(brief(r.memory.plan!.gadget as Show)).toBe(want); });
});

test("says what is missing, or not wired yet", () => {
  const no = (d: ProjectDoc, t: string, re: RegExp) => { const r = ask(d, t); expect(r.say).toMatch(re); expect(r.sketch).toBeUndefined(); };
  no(kit("none"), "write hello on the LCD", /Add an LCD screen/); no(kit("none"), "draw a smiley", /Add one, wire VCC/); no(kit("oled", ["tip"]), "print the tilt", /don't see a tilt sensor/); no(kit("oled", ["air"]), "show the temperature on the screen", /don't see a temperature sensor/);
  const bare = kit("oled"); bare.wires = bare.wires.filter((x) => x.to.pin !== "SDA" || x.to.part !== "scr"); no(bare, "write hello on the screen", /isn't ready for it yet.*SDA/s);
  no(kit("lcd-i2c"), "write this message is much too long for a little screen on the screen", /two rows of 16/); no(kit("lcd-i2c"), "write hello on the screen when it's hot", /only when something happens/);
  no(kit("oled"), "write hello on the screen then blink the LED", /two/); no(kit("oled"), `write "hello" on the screen and dance`, /dance/);
});
test("other questions and the serial monitor keep working", () => {
  expect(ask(kit("oled"), "what pins am I using?").say).toMatch(/OLED screen \(address 0x3C\) and the tilt sensor \(address 0x68\) share the I2C pins/i);
  expect(ask(kit("lcd-1602"), "which pin is the screen on?").say).toMatch(/RS on pin 12/);
  expect(ask(kit("none"), `print "hello"`).sketch!.code).toContain("Serial.println"); expect(ask(kit("oled"), "print the distance").sketch!.code).toContain("Serial.println"); expect(ask(kit("oled"), "print the temperature").sketch!.code).toContain("Serial.println");
  expect(ask(kit("oled", [], { address: "0x3D" }), "why is my screen blank?").say).toMatch(/wiring looks right|address/);
});
