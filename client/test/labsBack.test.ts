import type { ProjectDoc } from "@protolab/shared";
import { describe, expect, test } from "vitest";
import { checkGoal, checkLab, isBlank } from "../src/labs/check";
import { labStart } from "../src/labs/code";
import { LABS, stepsOf } from "../src/labs/labs";
import { missing } from "../src/labs/missing";
import { show } from "../src/labs/show";
import { build, labDoc } from "../src/labs/start";
import type { Language } from "../src/parts/types";
import { boardPart } from "../src/parts/registry";
import { removeItems, setProp } from "../src/workbench/edit";

const BENCHES: [string, Language][] = [["arduino-uno", "cpp"], ["arduino-nano", "cpp"], ["raspberry-pi-pico", "python"], ["esp32-devkit", "cpp"], ["esp32-devkit", "python"], ["raspberry-pi-4", "python"]];
const ids = (d: ProjectDoc) => stepsOf(d).map((s) => s.id);
const holding = (d: ProjectDoc, done: string[], finished?: boolean): ProjectDoc => ({ ...d, lab: { id: d.lab!.id, done, ...(finished && { finished }) } });
const code = (d: ProjectDoc, content: string): ProjectDoc => ({ ...d, files: [{ ...d.files[0], content }, ...d.files.slice(1)] });
const from = (d: ProjectDoc, step: string) => code(d, stepsOf(d).find((s) => s.id === step)!.code!);
/** The finished circuit with its last program, one tick short of the end so that it isn't a finished lab yet. */
const nearly = (lab: string, board = "arduino-uno", language: Language = "cpp") => {
  let d = build(labDoc(lab, board, language)); const last = stepsOf(d).at(-1)!;
  if (last.code) d = code(d, last.code); else d = setProp(d, d.parts.find((p) => p.type === "resistor")!.id, "ohms", 1000);
  return holding(d, ids(d).slice(0, -1));
};

describe.each(LABS.map((l) => [l.name, l.id] as const))("%s: losing any part or wire", (_n, lab) => {
  test.each(BENCHES)("on %s in %s goes back to that wiring, and the help and one Run finish it again", (board, language) => {
    const whole = nearly(lab, board, language), steps = stepsOf(whole);
    for (const id of [...whole.parts.map((p) => p.id), ...whole.wires.map((w) => w.id)]) {
      if (id === boardPart(whole)!.id) continue;
      let d = removeItems(whole, [id]); const { done } = checkLab(d, false), first = steps.find((s) => !done.includes(s.id))!;
      expect("on" in first.goal, `${id} reopens wiring, not ${first.id}`).toBe(true);
      for (const s of steps.slice(steps.indexOf(first))) if ("run" in s.goal) expect(done, `${id} reopens ${s.id}`).not.toContain(s.id);
      const said = missing(first.goal, d); expect(said).toMatch(/^(The .+ (is missing|isn't joined up right|has a different value now)|Nothing joins .+ to .+)\.$/); expect(said).not.toMatch(/undefined|GND\d|GPIO\d+ leg/);
      d = holding(d, done);
      for (const s of steps) if ("on" in s.goal) for (let i = 0; i < 12; i++) { const next = checkGoal(s.goal, d).ok ? null : show(s.goal, d); if (!next) break; d = next; }
      const dim = steps.find((s) => s.id === "dimmer"); if (dim) d = show(dim.goal, d) ?? d; // A new resistor starts at 220 again.
      expect(checkLab(d, true).done, `after putting ${id} back`).toEqual(ids(whole));
    }
  }, 60_000);
});

describe("where a lab goes back to", () => {
  test("the note names what is gone", () => {
    const d = nearly("light"), without = (id: string) => { const x = removeItems(d, [id]), { done } = checkLab(x, false); return missing(stepsOf(x).find((s) => !done.includes(s.id))!.goal, x); };
    expect(without(d.parts.find((p) => p.type === "led")!.id)).toBe("The LED is missing."); expect(without(d.parts.find((p) => p.type === "resistor")!.id)).toBe("The resistor is missing."); expect(without("breadboard")).toBe("The breadboard is missing."); expect(d.wires.map((w) => without(w.id)).sort()).toEqual(["Nothing joins the LED's short leg to GND.", "Nothing joins the resistor to 5V."]);
  });
  test("other wiring that is still right keeps its tick", () => {
    const d = nearly("knob"), led = d.parts.find((p) => p.type === "led")!; expect(checkLab(removeItems(d, [led.id]), false).done).toEqual(["knob", "knobPower", "knobPin"]);
  });
  test("with nothing changed, stopping, editing and reopening keep every tick", () => {
    const d = nearly("blink"); expect(checkLab(d, false).done).toEqual(["pin", "on", "blink"]); expect(checkLab(code(d, "void setup() { int x = 1; }\nvoid loop() {}"), false).done).toEqual(["pin", "on", "blink"]);
  });
  test("code that does less goes back to what it still does", () => {
    const d = holding(from(nearly("blink"), "on"), ["pin", "on", "blink"]), r = checkLab(d, true); expect(r.done).toEqual(["pin", "on"]); expect(r.saw).toEqual({ step: "blink", text: expect.stringMatching(/never went off/) });
    const none = checkLab(code(d, "void setup() { pinMode(13, OUTPUT); }\nvoid loop() {}"), true); expect(none.done).toEqual(["pin"]); expect(none.saw).toMatchObject({ step: "on" });
  });
  test("a step that turns an earlier one around doesn't undo it", () => {
    const d = nearly("button"); expect(checkLab(d, true).done).toEqual(ids(d)); expect(checkLab(from(d, "press"), true).done).toEqual(ids(d).slice(0, -1));
  });
  test("code that stops with an error, or never waits, loses nothing", () => {
    const d = nearly("blink"), bad = checkLab(code(d, "void setup() { pinMode(13, OUTPUT) }\nvoid loop() {}"), true); expect(bad.done).toEqual(["pin", "on", "blink"]); expect(bad.saw).toEqual({ step: "fast", text: expect.stringMatching(/line 1/) });
    expect(checkLab(code(d, "void setup() { pinMode(13, OUTPUT); }\nvoid loop() { digitalWrite(13, HIGH); digitalWrite(13, LOW); }"), true).done).toEqual(["pin", "on", "blink"]);
  }, 30_000);
  test("emptied code goes back at once, except in the lab without code", () => {
    const d = nearly("blink"); for (const c of ["", labStart(2, "cpp"), "// digitalWrite(13, HIGH);\nvoid setup(){}\nvoid loop() { /* later */ }"]) expect(checkLab(code(d, c), false).done).toEqual(["pin"]);
    expect(checkLab(nearly("light"), false).done).toContain("lit"); expect(isBlank(labStart(2, "python"), "python")).toBe(true); expect(isBlank("led.on()", "python")).toBe(false);
  });
  test("a finished lab only goes back for wiring", () => {
    const d = holding(nearly("blink"), ids(nearly("blink")), true); expect(checkLab(code(d, "void setup() {}\nvoid loop() {}"), true).done).toEqual(ids(d));
    expect(checkLab(removeItems(d, [d.wires[0].id]), true).done).toEqual(["on", "blink", "fast"]);
  });
});
