import type { ProjectDoc } from "@protolab/shared";
import { describe, expect, test } from "vitest";
import { coach } from "../src/circuit/coach";
import { readRig } from "../src/circuit/hardware";
import type { Show } from "../src/ta/chat/plan";
import { ask, screenKit as kit, showBrief as brief, showPhrases as cases, tiltPhrases } from "./benches";

const DONE = /I ran it on your circuit and it did just that/;

test("reads the screens and the tilt sensor, with their addresses and pins", () => {
  expect(readRig(kit("lcd-i2c"))).toMatchObject({ screens: [{ id: "scr", kind: "lcd-i2c", address: 0x3f }], tilts: [{ id: "tip", address: 0x68 }] });
  expect(readRig(kit("lcd-1602")).screens).toEqual([{ id: "scr", kind: "lcd", pins: [12, 11, 5, 4, 3, 2] }]);
  for (const s of ["lcd-i2c", "lcd-1602", "oled", "none"] as const) expect(coach(kit(s))).toEqual([]);
});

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
  test.each(tiltPhrases)("%s", (text, want) => { const r = ask(bench, text); expect(r.say).toMatch(DONE); expect(brief(r.memory.plan!.gadget as Show)).toBe(want); });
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
