import { expect, test } from "vitest";
import { coach } from "../src/circuit/coach";
import { specOf } from "../src/circuit/board";
import { isStarter, speak } from "../src/lib/starter";
import { LEVELS, TEMPLATES } from "../src/lib/templates";
import { KEYS } from "../src/parts/remote";
import { DIGITS } from "../src/parts/lights";
import { lcdText } from "../src/runtime/lcd";
import type { OledView } from "../src/runtime/oled";
import { oledRead, petmeRead } from "../src/ta/chat/screens";
import { Simulation } from "../src/runtime/simulation";

const each = TEMPLATES.flatMap((t) => specOf(t.doc()).languages.map((l) => [t.name, l, t] as const));
test.each(each)("%s in %s runs its own code cleanly, and the coach has nothing to say", (name, l, t) => {
  const d = speak(t.doc(), l), s = new Simulation(d);
  s.advance(1500);
  expect(s.error).toBeNull();
  // The note about copying a library file onto a real Pico is meant to be there.
  expect(s.snapshot().findings.filter((f) => f.rule !== "library-file")).toEqual([]);
  expect(coach(d)).toEqual([]);
  expect(d.files[0].language).toBe(l);
  // A template without code in one language would fall back to the board's first program.
  if (name !== "Blink") expect(isStarter(d.files[0].content)).toBe(false);
});
const start = (name: string, language?: "cpp" | "python") => { const d = TEMPLATES.find((t) => t.name === name)!.doc(); return new Simulation(language ? speak(d, language) : d); };
test("the dimmer follows its knob", () => {
  const s = start("Dimmer knob"), at = (turn: number) => { s.interact("knob1", { turn }); s.advance(100); return s.snapshot().leds.led1.brightness; };
  expect(at(0)).toBeLessThan(0.05); expect(at(0.5)).toBeGreaterThan(0.4); expect(at(1)).toBeGreaterThan(0.8);
});
test("the night light comes on in the dark", () => {
  const s = start("Night light"), at = (light: number) => { s.interact("sensor1", { light }); s.advance(200); return s.snapshot().leds.led1.brightness > 0.5; };
  expect([at(0.5), at(0.05), at(1)]).toEqual([false, true, false]);
});
test("the counter shows each digit in turn", () => {
  const s = start("Digit counter");
  s.advance(500);
  for (const lit of [...DIGITS, DIGITS[0]]) { const { leds } = s.snapshot(); expect([..."abcdefg"].filter((x) => leds[`digit1.${x}`].brightness > 0.3).join("")).toBe(lit); s.advance(1000); }
});

test("the parking sensor beeps faster up close, and not at all from far away", () => {
  const s = start("Parking sensor"), beeps = (cm: number) => { s.interact("sonar1", { cm }); s.advance(700); let n = 0, was = false; for (let t = 0; t < 2000; t += 10) { s.advance(10); const now = "buzzer1" in s.snapshot().sounds; if (now && !was) n++; was = now; } return was && n === 1 ? Infinity : n; };
  const [far, mid, near, touching] = [300, 80, 20, 5].map(beeps);
  expect(far).toBe(0); expect(mid).toBeGreaterThan(2); expect(near).toBeGreaterThan(mid * 2); expect(touching).toBe(Infinity);
});
test("the servo follows the knob without upsetting the board", () => {
  const s = start("Knob-controlled servo"), at = (turn: number) => { s.interact("knob1", { turn }); s.advance(600); return s.snapshot().live.servo1.angle; };
  expect(at(0)).toBeCloseTo(0, 0); expect(at(0.5)).toBeGreaterThan(85); expect(at(1)).toBeGreaterThan(178); expect(s.snapshot().restarts).toBe(0);
});
test("the alarm goes off for a wave, then calms down", () => {
  const s = start("Motion alarm"); s.advance(5500);
  const lit = () => s.snapshot().leds.led1.brightness > 0.5;
  expect(lit()).toBe(false); s.interact("sensor1", { wave: true }); s.advance(400); expect(lit()).toBe(true); s.advance(4000); expect(lit()).toBe(false);
});
test("the fan runs only when it's hot", () => {
  const s = start("Temperature fan"), at = (temp: number) => { s.interact("climate1", { temp }); s.advance(4500); return s.snapshot().live.fan1.speed; };
  expect(at(22)).toBe(0); expect(at(30)).toBeGreaterThan(0.4); expect(at(20)).toBe(0); expect(s.snapshot().restarts).toBe(0);
});

const screen = (s: Simulation, id: string) => { const v = s.snapshot().screens[id]; return v.kind === "lcd" ? lcdText(v) : ""; };
test("the weather screen shows both readings and follows them", () => {
  const s = start("Weather screen"), at = (temp: number, humid: number) => { s.interact("climate1", { temp, humid }); s.advance(4500); return screen(s, "lcd1"); };
  expect(at(22, 50)).toBe("Temp: 22.0°C\nHumidity: 50%"); expect(at(8, 80)).toBe("Temp: 8.0°C\nHumidity: 80%");
});
test("the distance display shows a number and a bar that grows", () => {
  const s = start("Distance display"), at = (cm: number) => { s.interact("sonar1", { cm }); s.advance(500); const v = s.snapshot().screens.screen1 as OledView; return { text: oledRead(v.bits, 0, 0, 4), bar: Array.from({ length: 128 }, (_, x) => (v.bits[x + 6 * 128] >> 4) & 1).filter(Boolean).length }; };
  const near = at(20), far = at(150); expect(near.text).toMatch(/^(19|20)/); expect(far.text).toMatch(/^1(49|50)/); expect(far.bar).toBeGreaterThan(near.bar * 4);
});
test("the bubble floats to the high side, and says when it is level", () => {
  const s = start("Tilt level"), at = (tiltX: number, tiltY: number) => { s.interact("sensor1", { tiltX, tiltY }); s.advance(400); const { bits } = s.snapshot().screens.screen1 as OledView; return { dot: (x: number, y: number) => (bits[x + (y >> 3) * 128] >> (y & 7)) & 1, text: oledRead(bits, 49, 52, 1) }; };
  const flat = at(0, 0); expect(flat.dot(64, 32)).toBe(1); expect(flat.text).toMatch(/^Level/);
  const right = at(45, 0); expect([right.dot(64, 32), right.dot(30, 32)]).toEqual([0, 1]); expect(right.text).not.toMatch(/Level/);
  expect(at(0, 45).dot(64, 48)).toBe(1);
});
test("the reaction game times a press, and catches one that comes too soon", () => {
  const s = start("Reaction game"), press = (ms = 60) => { s.interact("button1", { pressed: true }); s.advance(ms); s.interact("button1", { pressed: false }); s.advance(60); };
  s.advance(300); expect(screen(s, "lcd1")).toBe("Press to start\n");
  press(); expect(screen(s, "lcd1")).toBe("Wait for it...\n"); press(); expect(screen(s, "lcd1")).toBe("Too soon!\n"); s.advance(1700); expect(screen(s, "lcd1")).toBe("Press to start\n");
  press(); for (let t = 0; t < 5000 && !screen(s, "lcd1").startsWith("NOW!"); t += 10) s.advance(10);
  s.advance(250); press(); const ms = Number(/^Your time:\n(\d+) ms$/.exec(screen(s, "lcd1"))?.[1]); expect(ms).toBeGreaterThan(245); expect(ms).toBeLessThan(290);
});
test("the transistor fan starts and stops by itself, on battery power", () => {
  const s = start("Transistor fan"), seen: number[] = []; for (let t = 0; t < 9000; t += 100) { s.advance(100); seen.push(s.snapshot().live.fan1.speed); }
  expect(Math.max(...seen)).toBeGreaterThan(0.5); expect(seen.slice(20).some((v) => v < 0.02)).toBe(true); expect(s.snapshot().restarts).toBe(0);
});
const key = (s: Simulation, name: string, id = "remote1") => { s.interact(id, { key: KEYS.find((k) => k.name === name)!.code }); s.advance(80); s.interact(id, { key: -1 }); s.advance(300); };
test.each(["cpp", "python"] as const)("the remote switches and dims the light in %s", (l) => {
  const s = start("Remote-controlled light", l), glow = () => s.snapshot().leds.led1.brightness; s.advance(300); expect(glow()).toBeLessThan(0.02);
  key(s, "power"); const half = glow(); expect(half).toBeGreaterThan(0.1); key(s, "volume up"); const more = glow(); expect(more).toBeGreaterThan(half + 0.03); key(s, "volume down"); key(s, "volume down"); expect(glow()).toBeLessThan(half - 0.03);
  key(s, "5"); key(s, "power"); expect(glow()).toBeLessThan(0.02);
});
test("the stepper dial points at the number you press, and comes back", () => {
  const s = start("Stepper dial"), at = (n: string) => { key(s, n); s.advance(5500); return s.snapshot().live.dial1.angle; }; s.advance(300);
  expect(at("5")).toBeCloseTo(180, 0); expect(at("2")).toBeCloseTo(72, 0); expect(at("0")).toBeCloseTo(0, 0); expect(s.snapshot().restarts).toBe(0);
});
test("every template has a level that matches how much there is to wire", () => {
  const wires = (l: string) => TEMPLATES.filter((t) => t.level === l).map((t) => t.doc().wires.length), mean = (n: number[]) => n.reduce((a, b) => a + b, 0) / n.length;
  for (const { level } of LEVELS) expect(wires(level).length).toBeGreaterThanOrEqual(3);
  expect(Math.max(...wires("Beginner"))).toBeLessThanOrEqual(7); expect(mean(wires("Beginner"))).toBeLessThan(mean(wires("Intermediate"))); expect(mean(wires("Intermediate"))).toBeLessThan(mean(wires("Advanced")));
});

test("the PWM explorer steps through four widths", () => {
  const s = start("PWM explorer"); s.record(); s.advance(8000);
  expect(s.recorder!.pins.D9.flatMap((e) => (e.k === "pwm" ? [Math.round(e.duty * 100)] : e.k === "level" && e.v === 1 ? [100] : []))).toEqual([25, 50, 75, 100]);
});
test("the I2C detective finds both parts, then shows the tilt", () => {
  const s = start("I2C detective"); s.advance(1500);
  expect(s.takeSerial()).toBe("Looking for parts...\r\nFound one at 0x27\r\nFound one at 0x68\r\n"); expect(screen(s, "lcd1")).toBe("Right: 0°\nBack:  0°");
  s.interact("sensor1", { tiltX: 30, tiltY: 0 }); s.advance(600); expect(screen(s, "lcd1")).toBe("Right: 30°\nBack:  0°");
});

test("the Pico dimmer follows its knob", () => {
  const s = start("Pico dimmer"), at = (turn: number) => { s.interact("knob1", { turn }); s.advance(100); return s.snapshot().leds.led1.brightness; }, [a, b, c] = [0, 0.5, 1].map(at);
  expect(a).toBeLessThan(0.05); expect(b).toBeGreaterThan(a + 0.2); expect(c).toBeGreaterThan(b + 0.1);
});
test("the safe distance sensor warns up close, and its divider keeps every pin alive", () => {
  const s = start("Safe distance sensor"), at = (cm: number) => { s.interact("sonar1", { cm }); s.takeSerial(); s.advance(500); return [s.snapshot().leds.led1.brightness > 0.2, Number(s.takeSerial().trim().split("\n").at(-1))] as const; };
  const [near, n] = at(10), [far, f] = at(150); expect([near, far]).toEqual([true, false]); expect(Math.abs(n - 10)).toBeLessThan(2); expect(Math.abs(f - 150)).toBeLessThan(4); expect(s.snapshot().dead).toEqual([]);
});
test("the Pico weather screen follows the sliders", () => {
  const s = start("Pico weather screen"); s.interact("climate1", { temp: 31, humid: 64 }); s.advance(4600);
  const { bits } = s.snapshot().screens.screen1 as OledView; expect([petmeRead(bits, 0, 0), petmeRead(bits, 0, 34)]).toEqual(["Temp: 31 C", "Humidity: 64%"]);
});

test("the ESP32 blink is the same in both languages", () => {
  const d = TEMPLATES.find((t) => t.name === "ESP32 blink")!.doc(), seen = (["cpp", "python"] as const).map((l) => { const one = speak(d, l), s = new Simulation(one); expect(one.files[0].language).toBe(l); expect(coach(one)).toEqual([]); const lit = [500, 1000, 1000].map((ms) => { s.advance(ms); return s.snapshot().leds.led1.brightness > 0.05; }); return [lit, s.takeSerial().split(/\r?\n/).filter(Boolean)]; });
  expect(seen[0]).toEqual([[true, false, true], ["on", "off", "on"]]); expect(seen[1]).toEqual(seen[0]);
});
const touch = (s: Simulation, ms = 200) => { s.interact("pad1", { pressed: true }); s.advance(ms); s.interact("pad1", { pressed: false }); s.advance(200); };
test.each(["cpp", "python"] as const)("each touch flips the touch lamp once, however long it lasts (%s)", (l) => {
  const s = start("Touch lamp", l), lit = () => s.snapshot().leds.led1.brightness > 0.3; s.advance(200); expect(lit()).toBe(false);
  touch(s); expect(lit()).toBe(true); touch(s, 1500); expect(lit()).toBe(false);
});
test.each(["cpp", "python"] as const)("the smart night light brightens as it gets darker, until it is touched (%s)", (l) => {
  const s = start("Smart night light", l), at = (light: number) => { s.interact("sensor1", { light }); s.advance(200); return s.snapshot().leds.led1.brightness; }, [day, dusk, night] = [0.8, 0.4, 0.02].map(at);
  expect(day).toBeLessThan(0.02); expect(dusk).toBeGreaterThan(0.1); expect(night).toBeGreaterThan(dusk + 0.15); touch(s); expect(at(0.02)).toBeLessThan(0.02); touch(s); expect(at(0.02)).toBeCloseTo(night, 1);
});
test.each(["cpp", "python"] as const)("the plant helper asks for water when the soil is dry (%s)", (l) => {
  const s = start("Plant helper", l), at = (wet: number) => { s.interact("plant1", { wet }); s.advance(500); s.takeSerial(); s.advance(500); const { leds } = s.snapshot(); return [leds.red.brightness > 0.1, leds.green.brightness > 0.1, Math.abs(Number(/moisture:(-?\d+)/.exec(s.takeSerial())![1]) - wet) < 3]; };
  expect(at(70)).toEqual([false, true, true]); expect(at(10)).toEqual([true, false, true]); expect(at(45)).toEqual([false, true, true]);
});
test.each(["cpp", "python"] as const)("the climate alarm beeps only when it is too hot, and says so (%s)", (l) => {
  const s = start("Climate alarm", l), at = (temp: number) => { s.interact("climate1", { temp, humid: 55 }); s.advance(4600); let heard = false; for (let t = 0; t < 1000; t += 20) { s.advance(20); heard ||= "buzzer1" in s.snapshot().sounds; } const { bits } = s.snapshot().screens.screen1 as OledView; return l === "cpp" ? [heard, oledRead(bits, 0, 0, 1), oledRead(bits, 0, 10, 2).slice(0, 2), oledRead(bits, 0, 44, 2).slice(0, 2)] : [heard, petmeRead(bits, 0, 0), petmeRead(bits, 0, 12).slice(0, 2), petmeRead(bits, 0, 46).slice(0, 2)]; };
  expect(at(22)).toEqual([false, "Temperature", "22", "55"]); expect(at(33)).toEqual([true, "TOO HOT!", "33", "55"]); expect(at(20)[0]).toBe(false);
});

test("the Pi blink keeps blinking in the background", () => { const s = start("Pi blink"), lit = [500, 1000, 1000].map((ms) => { s.advance(ms); return s.snapshot().leds.led1.brightness > 0.3; }); expect(lit).toEqual([true, false, true]); });
test("the Pi traffic light stops the cars for a press, then lets them go", () => {
  const s = start("Pi traffic light"), lit = () => { const { leds } = s.snapshot(); return ["red", "yellow", "green"].filter((c) => leds[c].brightness > 0.2).join(); };
  s.advance(5000); expect(lit()).toBe("green"); s.interact("button1", { pressed: true }); s.advance(100); s.interact("button1", { pressed: false }); expect(lit()).toBe("yellow"); s.advance(1200); expect(lit()).toBe("red"); s.advance(3000); expect(lit()).toBe("green");
});
test("the Pi parking helper beeps faster up close, and its divider keeps every pin alive", () => {
  const s = start("Pi parking helper"), beeps = (cm: number) => { s.interact("sonar1", { cm }); s.advance(1500); let n = 0, was = false, on = 0; for (let t = 0; t < 2000; t += 10) { s.advance(10); const now = "buzzer1" in s.snapshot().sounds; if (now && !was) n++; if (now) on++; was = now; } return on === 200 ? Infinity : n; };
  const [far, mid, near, touching] = [300, 80, 20, 5].map(beeps); expect(far).toBe(0); expect(mid).toBeGreaterThan(1); expect(near).toBeGreaterThan(mid * 2); expect(touching).toBe(Infinity); expect(s.snapshot().dead).toEqual([]);
});
test("the Pi knob dimmer follows its knob through the chip", () => {
  const s = start("Pi knob dimmer"), at = (turn: number) => { s.interact("knob1", { turn }); s.takeSerial(); s.advance(200); return [s.snapshot().leds.led1.brightness, Number(s.takeSerial().trim().split("\n").at(-1))]; }, [a, b, c] = [0, 0.5, 1].map(at);
  expect(a).toEqual([0, 0]); expect(b[0]).toBeGreaterThan(0.1); expect(b[1]).toBeCloseTo(511, -1); expect(c[0]).toBeGreaterThan(b[0] + 0.05); expect(c[1]).toBe(1023);
});
