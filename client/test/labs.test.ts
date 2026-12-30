import type { PinRef, ProjectDoc } from "@protolab/shared";
import { describe, expect, test } from "vitest";
import { coach } from "../src/circuit/coach";
import { buildNetlist, placePin } from "../src/circuit/netlist";
import { checkGoal, checkLab } from "../src/labs/check";
import { LABS, stepsOf, type Goal } from "../src/labs/labs";
import { show } from "../src/labs/show";
import { build, labDoc } from "../src/labs/start";
import { codeFor } from "../src/labs/wired";
import { TEMPLATES } from "../src/lib/templates";
import { defOf } from "../src/parts/registry";
import type { Language } from "../src/parts/types";

const BENCHES: [string, Language][] = [["arduino-uno", "cpp"], ["arduino-nano", "cpp"], ["raspberry-pi-pico", "python"], ["esp32-devkit", "cpp"], ["esp32-devkit", "python"], ["raspberry-pi-4", "python"]];
const code = (d: ProjectDoc, content: string): ProjectDoc => ({ ...d, files: [{ ...d.files[0], content }, ...d.files.slice(1)] });

describe.each(LABS.map((l) => [l.name, l] as const))("%s", (_n, lab) => {
  test.each(BENCHES)("on %s in %s: nothing is ticked at the start, and following the help finishes it", (board, language) => {
    let d = labDoc(lab.id, board, language);
    const steps = stepsOf(d); expect(new Set(steps.map((s) => s.id)).size).toBe(steps.length);
    expect(steps.map((s) => checkGoal(s.goal, d).ok), "at the start").toEqual(steps.map(() => false));
    for (const s of steps) {
      if ("on" in s.goal || s.goal.run === "dimmer") for (let i = 0; i < 12; i++) { const next = show(s.goal, d); if (!next || ("run" in s.goal && checkGoal(s.goal, d).ok)) break; d = next; }
      if (s.code) d = code(d, s.code);
      expect(checkGoal(s.goal, d), `${s.id}\n${JSON.stringify(d.wires.map((w) => `${w.from.part}.${w.from.pin} > ${w.to.part}.${w.to.pin}`))}`).toEqual({ ok: true });
    }
    expect(coach(d).filter((a) => a.rule !== "library-file").map((a) => a.title)).toEqual([]);
    for (const s of steps) if ("on" in s.goal) expect(checkGoal(s.goal, d).ok, `${s.id} still holds at the end`).toBe(true);
  }, 30_000);
});

const TEMPLATE = (name: string) => TEMPLATES.find((t) => t.name === name)!.doc();
describe("other right answers count too", () => {
  test.each<[string, string[]]>([
    ["Blink", ["lamp", "blinks"]], ["Pico blink", ["lamp", "blinks"]], ["ESP32 blink", ["lamp", "blinks"]], ["Pi blink", ["lamp", "blinks"]],
    ["Button and LED", ["lamp", "button", "press", "pressLights"]],
    ["Dimmer knob", ["lamp", "knob", "knobPower", "knobPin", "readsKnob", "knobDims"]], ["Pico dimmer", ["lamp", "knobPin", "readsKnob", "knobDims"]], ["Pi knob dimmer", ["lamp", "chip", "chipPower", "chipData", "knobPower", "knobPin", "readsKnob", "knobDims"]],
    ["Parking sensor", ["sonar", "sonarPower", "trig", "echo", "sound", "readsDistance", "beepsNear", "beepsFaster"]], ["Pi parking helper", ["sonar", "sonarPower", "trig", "echo", "sound", "readsDistance", "beepsNear", "beepsFaster"]], ["Safe distance sensor", ["trig", "echo", "readsDistance"]],
  ])("%s", (name, goals) => { const d = TEMPLATE(name); for (const g of goals) expect(checkGoal((/^(blinks|press[A-Z]|reads|beeps|knobDims)/.test(g) ? { run: g } : { on: g }) as Goal, d), g).toEqual({ ok: true }); });
});

/** A finished lab on this board, with the program from one step. */
const finished = (id: string, board = "arduino-uno", language: Language = "cpp") => build(labDoc(id, board, language));
const saw = (d: ProjectDoc, run: string, program: string) => { const r = checkGoal({ run } as Goal, code(d, program)); expect(r.ok).toBe(false); return r.saw; };
const uno = (setup: string, loop: string) => `void setup() { ${setup} }\nvoid loop() { ${loop} }`;
describe("wrong attempts are explained, not ticked", () => {
  const SET = "pinMode(13, OUTPUT);";
  test.each([
    ["turnsOn", uno(SET, ""), /never came on/], ["turnsOn", uno("pinMode(12, OUTPUT);", "digitalWrite(12, HIGH);"), /pin in your code/], ["blinks", uno(SET, "digitalWrite(13, HIGH); delay(1000);"), /never went off/],
    ["blinks", uno(`${SET} digitalWrite(13, HIGH); delay(500); digitalWrite(13, LOW);`, ""), /once and then stopped/], ["blinks", uno(SET, "digitalWrite(13, HIGH); digitalWrite(13, LOW);"), /too fast/], ["blinks", uno(SET, "digitalWrite(13, HIGH); delay(1); digitalWrite(13, LOW); delay(1);"), /too fast/], ["blinks", uno(`${SET} digitalWrite(13, HIGH); delay(1500);`, "digitalWrite(13, HIGH); digitalWrite(13, LOW);"), /too fast|Add a short wait/], ["blinks", uno(SET, "analogWrite(13, 128);"), /never went off/],
    ["blinks", uno(SET, "digitalWrite(13, HIGH); delay(1000); digitalWrite(13, LOW);"), /./], ["blinksFast", uno(SET, "digitalWrite(13, HIGH); delay(1000); digitalWrite(13, LOW); delay(1000);"), /every 2\.0 seconds/], ["blinks", "void setup() { pinMode(13, OUTPUT) }\nvoid loop() {}", /line 1/],
  ])("%s: %s", (run, program, why) => expect(saw(finished("blink"), run, program)).toMatch(why), 15_000);
  test("a button that does nothing, or works backwards", () => {
    const d = finished("button"), read = (a: string, b: string) => uno(`${SET} pinMode(2, INPUT_PULLUP);`, `digitalWrite(13, digitalRead(2) == LOW ? ${a} : ${b});`);
    expect(saw(d, "pressLights", uno(SET, "digitalWrite(13, HIGH);"))).toMatch(/no difference.*stayed on/); expect(saw(d, "pressLights", read("LOW", "HIGH"))).toMatch(/wrong way round/); expect(saw(d, "pressDarkens", read("HIGH", "LOW"))).toMatch(/still comes on/);
    expect(checkGoal({ run: "pressLights" }, code(d, read("HIGH", "LOW")))).toEqual({ ok: true });
  });
  test("a knob that isn't read, or only switches", () => {
    const d = finished("knob"), S = "Serial.begin(9600); pinMode(9, OUTPUT);";
    expect(saw(d, "readsKnob", uno(S, "Serial.println(5); delay(50);"))).toMatch(/don't change/); expect(saw(d, "readsKnob", uno(S, "delay(50);"))).toMatch(/any numbers/);
    expect(saw(d, "knobDims", uno(S, "digitalWrite(9, analogRead(A0) > 500);"))).toMatch(/not smoothly/); expect(saw(d, "knobDims", uno(S, ""))).toMatch(/stays dark/); expect(saw(d, "knobDims", uno(S, "analogWrite(9, 100);"))).toMatch(/doesn't change/);
  });
  test("beeps that don't stop, come at the wrong time, or slow down", () => {
    const d = finished("parking"), k = stepsOf(d), near = k.find((s) => s.id === "beep")!.code!, fast = k.find((s) => s.id === "faster")!.code!;
    expect(saw(d, "beepsNear", near.replace("cm < 100", "cm > 100"))).toMatch(/wrong way round/); expect(saw(d, "beepsNear", near.replace("cm < 100", "cm < 1000"))).toMatch(/nothing is near/); expect(saw(d, "beepsFaster", near)).toMatch(/one long note/);
    expect(saw(d, "beepsFaster", fast.replace("cm * 5", "200"))).toMatch(/just as fast/); expect(saw(d, "beepsFaster", fast.replace("cm * 5", "600 - cm * 5"))).toMatch(/slower/); expect(saw(d, "readsDistance", near.replace("Serial.println(cm)", "Serial.println(7)"))).toMatch(/don't follow/);
  }, 20_000);
  test("wiring mistakes keep a step open", () => {
    const d = finished("light"), led = d.parts.find((p) => p.type === "led")!, ok = (g: Goal, x: ProjectDoc) => checkGoal(g, x).ok;
    const turned = { ...d, parts: d.parts.map((p) => (p === led ? { ...p, x: p.x + 1, rotation: 180 as const } : p)) }; expect(ok({ run: "lit" }, turned)).toBe(false);
    for (const w of d.wires) expect(ok({ run: "lit" }, { ...d, wires: d.wires.filter((x) => x !== w) })).toBe(false);
    expect(ok({ run: "lit" }, d)).toBe(true); expect(checkGoal({ run: "dimmer" }, d).saw).toMatch(/as bright as before/);
    const p = finished("parking", "raspberry-pi-pico", "python"), echo = p.parts.filter((x) => x.type === "resistor"); expect(ok({ on: "echo" }, p)).toBe(true);
    for (const r of echo) expect(ok({ on: "echo" }, { ...p, parts: p.parts.filter((x) => x !== r), wires: p.wires.filter((w) => w.from.part !== r.id && w.to.part !== r.id) })).toBe(false);
  });
  test("code that never waits is still checked in reasonable time", () => { const t = performance.now(); saw(finished("knob"), "readsKnob", uno("Serial.begin(9600);", "Serial.println(1);")); expect(performance.now() - t).toBeLessThan(7000); }, 10_000);
});

test("a drawn wire ends at the pin the step names", () => {
  for (const [board, language] of BENCHES) for (const lab of LABS) for (const w of finished(lab.id, board, language).wires) for (const r of [w.from, w.to]) expect(r.pin).not.toBe("IOREF");
  expect(finished("light").wires.some((w) => [w.from, w.to].some((r) => r.pin === "5V"))).toBe(true);
}, 30_000);

test("drawn wires never end under a part, where nobody could reach", () => {
  const under: string[] = [];
  for (const [board, language] of BENCHES) for (const lab of LABS) {
    const d = finished(lab.id, board, language), net = buildNetlist(d);
    for (const w of d.wires) for (const r of [w.from, w.to]) if (r.part === "breadboard") for (const p of d.parts) {
      const { box, isBreadboard } = defOf(p.type), at = net.pin(r.part, r.pin)!; if (isBreadboard) continue;
      const [a, b] = [[box.x, box.y], [box.x + box.w, box.y + box.h]].map(([x, y]) => placePin(p, { name: "", about: "", x, y }));
      if (at.x > Math.min(a.x, b.x) && at.x < Math.max(a.x, b.x) && at.y > Math.min(a.y, b.y) && at.y < Math.max(a.y, b.y)) under.push(`${board} ${lab.id}: ${r.pin} under ${p.type}`);
    }
  }
  expect([...new Set(under)]).toEqual([]);
}, 30_000);

test.each([
  ["arduino-uno", "cpp", { D13: "D12", D2: "D4", D8: "D7", D9: "D6", D10: "D5", A0: "A1" }],
  ["raspberry-pi-4", "python", { GPIO17: "GPIO22", GPIO25: "GPIO5", GPIO21: "GPIO20", GPIO12: "GPIO16", GPIO23: "GPIO26", GPIO24: "GPIO6" }],
] as [string, Language, Record<string, string>][])("on %s in %s, the finished code follows the student's own pins", (board, language, other) => {
  for (const lab of LABS) {
    const plain = finished(lab.id, board, language), own = plain.parts.find((p) => p.type === board)!.id, move = (r: PinRef) => (r.part === own ? { ...r, pin: other[r.pin] ?? r.pin } : r);
    const moved = { ...plain, wires: plain.wires.map((w) => ({ ...w, from: move(w.from), to: move(w.to) })) };
    for (const s of stepsOf(plain)) if (s.code) {
      expect(codeFor(plain, s.id), `${lab.id} ${s.id}`).toBe(s.code);
      const mine = codeFor(moved, s.id)!; expect(checkGoal(s.goal, code(moved, mine)), `${lab.id} ${s.id}\n${mine}`).toEqual({ ok: true });
    }
  }
}, 30_000);

describe("ticking a whole lab", () => {
  test("wiring ticks straight away, code only while the board runs, and one failure stops the rest", () => {
    const d = finished("blink"), slow = code(d, stepsOf(d)[2].code!);
    expect(checkLab(slow, false).done).toEqual(["pin"]); const r = checkLab(slow, true); expect(r.done).toEqual(["pin", "on", "blink"]); expect(r.saw).toMatchObject({ step: "fast" });
    expect(checkLab({ ...slow, lab: { id: "blink", done: ["pin", "on"] } }, true).done).toEqual(["pin", "on", "blink"]);
  });
  test("an unknown lab, or none, has no steps", () => { expect(checkLab({ ...finished("light"), lab: { id: "gone", done: [] } }, true)).toEqual({ done: [] }); });
  test("without a board nothing is ticked and nothing breaks", () => { const d = finished("light"), bare = { ...d, parts: d.parts.filter((p) => p.type !== "arduino-uno"), wires: [] }; expect(checkLab(bare, true).done).toEqual([]); expect(show({ on: "power" }, bare)).toBeNull(); });
});
