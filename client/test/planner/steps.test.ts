import type { ProjectDoc } from "@protolab/shared";
import { describe, expect, test } from "vitest";
import { boardPart } from "../../src/parts/registry";
import { checkGoal, checkLab } from "../../src/labs/check";
import { stepsOf } from "../../src/labs/labs";
import { show } from "../../src/labs/show";
import { codeFor } from "../../src/labs/wired";
import { emptyBench, fitTo, ideaOf, planId, type Idea } from "../../src/planner/ideas";
import { finished, planCode, stepByStep } from "../../src/planner/make";
import { ask } from "../../src/planner/steps";
import { speak } from "../../src/lib/starter";
import { setProp } from "../../src/workbench/edit";
import { respond } from "../../src/ta/chat/respond";
import { ideasOn } from "../../src/planner/ideas";
import { PAIRS } from "./shared";

const idea = (id: string): Idea => ideaOf(`plan-${id}`)!;
const done = (id: string, board = "arduino-uno"): ProjectDoc => ({ ...finished(idea(id), board), lab: { id: `plan-${id}`, done: [] } });
const code = (d: ProjectDoc, content: string): ProjectDoc => ({ ...d, files: [{ ...d.files[0], content }] });
const step = (d: ProjectDoc, id: string) => stepsOf(d).find((s) => s.id === id)!;
const judge = (d: ProjectDoc, content: string) => checkGoal(step(d, "code").goal, code(d, content));
const uno = (top: string, setup: string, loop: string) => `${top}\nvoid setup() { ${setup} }\nvoid loop() { ${loop} }`;

describe("a program of your own", () => {
  const D = "pinMode(9, OUTPUT);";
  test.each<[string, string, string]>([
    ["dark-light", "another limit", uno("", D, "digitalWrite(9, analogRead(A0) < 150); delay(5);")],
    ["dark-light", "with if and a slow loop", uno("", D, "if (analogRead(A0) > 300) { digitalWrite(9, LOW); } else { digitalWrite(9, HIGH); } delay(200);")],
    ["near-light", "a far limit", uno("", `${D} pinMode(12, OUTPUT); pinMode(11, INPUT);`, "digitalWrite(12, HIGH); delayMicroseconds(10); digitalWrite(12, LOW); long cm = pulseIn(11, HIGH) / 58; digitalWrite(9, cm < 90); delay(50);")],
    ["pressed-arm", "its own angles", uno("#include <Servo.h>\nServo s;", "s.attach(6); pinMode(2, INPUT_PULLUP);", "s.write(digitalRead(2) == LOW ? 150 : 60); delay(20);")],
    ["knob-light", "the other way up", uno("", D, "analogWrite(9, 255 - analogRead(A0) / 4); delay(10);")],
    ["knob-arm", "half the range", uno("#include <Servo.h>\nServo s;", "s.attach(6);", "s.write(map(analogRead(A0), 0, 1023, 20, 100)); delay(20);")],
    ["knob-fan", "in fewer lines", uno("", "pinMode(7, OUTPUT); digitalWrite(7, HIGH); pinMode(4, OUTPUT);", "analogWrite(5, analogRead(A0) / 4); delay(10);")],
    ["temperature-screen", "a layout of its own", uno("#include <Wire.h>\n#include <Adafruit_GFX.h>\n#include <Adafruit_SSD1306.h>\n#include <DHT.h>\nAdafruit_SSD1306 o(128, 64, &Wire, -1);\nDHT dht(2, DHT11);", "o.begin(SSD1306_SWITCHCAPVCC, 0x3C); o.setTextColor(SSD1306_WHITE); dht.begin();", "o.clearDisplay(); o.setCursor(40, 50); o.print(dht.readTemperature()); o.display(); delay(2500);")],
  ])("%s: %s counts", (id, _n, own) => expect(judge(done(id), own)).toEqual({ ok: true }));
  test.each<[string, string, string, RegExp]>([
    ["dark-light", "always on", uno("", D, "digitalWrite(9, HIGH); delay(10);"), /tried the sensor both ways.*When it gets dark, the light comes on/], ["dark-light", "backwards", uno("", D, "digitalWrite(9, analogRead(A0) > 300); delay(5);"), /doesn't do this yet/],
    ["dark-light", "never goes off again", uno("bool on = false;", D, "if (analogRead(A0) < 100) on = true; digitalWrite(9, on); delay(5);"), /stop again/], ["dark-both", "only half of it", uno("", D, "digitalWrite(9, analogRead(A0) < 200); delay(5);"), /buzzer sounds/],
    ["dark-light", "the wrong pin", uno("", "pinMode(5, OUTPUT);", "digitalWrite(5, analogRead(A0) < 200); delay(5);"), /pin in your code/], ["knob-light", "only on or off", uno("", D, "analogWrite(9, 90); delay(5);"), /turned the knob/],
    ["temperature-screen", "a fixed text", uno("#include <Wire.h>\n#include <Adafruit_GFX.h>\n#include <Adafruit_SSD1306.h>\nAdafruit_SSD1306 o(128, 64, &Wire, -1);", "o.begin(SSD1306_SWITCHCAPVCC, 0x3C); o.setTextColor(SSD1306_WHITE); o.print(\"21\"); o.display();", "delay(50);"), /screen didn't follow/],
    ["dark-light", "a typing mistake", uno("", "pinMode(9, OUTPUT)", ""), /line \d/], ["dark-light", "no waiting at all", uno("", "", "while (true) {}"), /line \d|so busy|tried the sensor/],
  ])("%s: %s doesn't count, and says why", (id, _n, own, why) => { const r = judge(done(id), own); expect(r.ok).toBe(false); expect(r.saw).toMatch(why); }, 15_000);
});

describe("wiring of your own", () => {
  const swap = (d: ProjectDoc, pins: Record<string, string>): ProjectDoc => { const own = boardPart(d)!.id, m = (r: { part: string; pin: string }) => (r.part === own ? { ...r, pin: pins[r.pin] ?? r.pin } : r); return { ...d, wires: d.wires.map((w) => ({ ...w, from: m(w.from), to: m(w.to) })) }; };
  test.each<[string, Record<string, string>]>([["near-fan", { D12: "D3", D11: "D10", D7: "D13", D4: "D8" }], ["dark-both", { A0: "A3", D9: "D4", D8: "D12" }], ["knob-fan", { A0: "A2", D5: "D10", D7: "D3" }], ["moved-arm", { D2: "D12", D6: "D10" }]])("%s on other pins counts, and gets code for them", (id, pins) => {
    const d = swap(done(id), pins), c = codeFor(d, "code")!; expect(checkLab(code(d, c), true).done).toEqual(stepsOf(d).map((s) => s.id)); for (const p of Object.values(pins)) expect(c).toMatch(new RegExp(`= ${p.replace(/^D/, "")};|\\(${p.replace(/^D/, "")}\\)`));
  });
  test("a wire in the wrong place is moved, and not doubled", () => {
    const d = swap(done("dark-light"), { A0: "D3" }), s = step(d, "lightWires"); expect(checkGoal(s.goal, d).ok).toBe(false);
    const fixed = show(s.goal, d)!; expect(fixed.wires).toHaveLength(d.wires.length); expect(checkGoal(s.goal, fixed).ok).toBe(true);
  });
  test("two signals on one pin don't both count", () => { const d = swap(done("near-light"), { D11: "D12" }); expect(checkLab(d, false).done).not.toContain("echo"); });
  test("a knob for speed needs its jumper off, and Show me where takes it off", () => {
    const d = done("knob-fan"), on = setProp(d, d.parts.find((p) => p.type === "l298n")!.id, "ena", "on"), s = step(on, "fan"); expect(checkGoal(s.goal, on).ok).toBe(false); expect(checkGoal(s.goal, show(s.goal, on)!).ok).toBe(true);
  });
  test("a resistor straight from the parts list gets its value", () => {
    const d = done("dark-light"), r = d.parts.find((p) => p.props.ohms === 10_000)!, low = setProp(d, r.id, "ohms", 220), s = step(low, "light"); expect(checkGoal(s.goal, low).ok).toBe(false); expect(show(s.goal, low)!.parts.find((p) => p.id === r.id)!.props.ohms).toBe(10_000);
  });
  test("an active buzzer is as good as a passive one", () => { const d = done("dark-buzz"), own = { ...d, parts: d.parts.map((p) => (p.type === "buzzer-passive" ? { ...p, type: "buzzer-active" } : p)) }; expect(checkLab(code(own, codeFor(own, "code")!), true).done).toEqual(stepsOf(own).map((s) => s.id)); });
  test("a part that is already on the bench is used, wherever it is", () => {
    const start = stepByStep(idea("dark-fan"), "arduino-uno"), first = show(step(start, "fan").goal, start)!, moved = { ...first, parts: first.parts.map((p) => (p.type === "l298n" ? { ...p, x: 70, y: 20 } : p)) };
    let d = moved; for (const s of stepsOf(d)) for (let i = 0; "on" in s.goal && i < 14; i++) { const n = show(s.goal, d); if (!n) break; d = n; }
    expect(d.parts.filter((p) => p.type === "l298n")).toHaveLength(1); expect(checkLab(d, false).done).toEqual(stepsOf(d).map((s) => s.id).filter((s) => s !== "code"));
  });
});

test("changing the language or the board keeps the plan", () => {
  const d = stepByStep(idea("dark-light"), "esp32-devkit"), py = speak(d, "python"); expect(py.files[0].content).toMatch(/^# Your program goes here/); expect(stepsOf(py).map((s) => s.id)).toEqual(stepsOf(d).map((s) => s.id));
  const pad = stepByStep(idea("touched-light"), "esp32-devkit"), uno = { ...emptyBench(idea("touched-light"), "arduino-uno"), lab: pad.lab }; expect(step(uno, "pad").title).toMatch(/ESP32/); expect(checkLab(uno, true).done).toEqual([]); expect(() => show(step(uno, "pad").goal, uno)).not.toThrow();
});
test("ideas have short ids that survive saving, and odd ones are no plan", () => {
  for (const [b] of PAIRS) for (const i of ideasOn(b)) { expect(planId(i).length).toBeLessThanOrEqual(40); expect(ideaOf(planId(i))).toEqual(i); }
  for (const x of [undefined, "", "light", "plan-", "plan-dark", "plan-dark-screen", "plan-knob-buzz", "plan-toString-light", "plan-dark-light-x"]) expect(ideaOf(x), String(x)).toBeNull();
  expect(ideasOn("arduino-uno").some((i) => i.notice === "touched")).toBe(false); expect(fitTo({ notice: "touched", does: "fan" }, "arduino-uno")).toEqual({ notice: "pressed", does: "fan" }); expect(fitTo({ notice: "temperature", does: "fan" }, "arduino-uno").does).toBe("screen");
});
test("nothing is ready for code before it is wired", () => { const i = idea("dark-light"); expect(planCode(i, emptyBench(i, "arduino-uno"))).toBeUndefined(); expect(codeFor(stepByStep(i, "arduino-uno"), "code")).toBeUndefined(); });
test.each(ideasOn("esp32-devkit").map((i) => [ask(i), i] as const))("the hint \"%s\" works in the Terminal", (text, i) => { const d = finished(i, "esp32-devkit"), r = respond(text, d, { past: [] }); expect(r.say).toMatch(/did just that/); });
test("on an ESP32, both languages use the same wiring for every plan", () => { const ends = (i: Idea, l: "cpp" | "python") => { const d = finished(i, "esp32-devkit", l), kind = (r: { part: string; pin: string }) => `${d.parts.find((p) => p.id === r.part)!.type}.${r.pin}`; return d.wires.map((w) => [kind(w.from), kind(w.to)]); }; for (const i of ideasOn("esp32-devkit")) expect(ends(i, "python")).toEqual(ends(i, "cpp")); });
