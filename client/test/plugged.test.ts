import type { PinRef, ProjectDoc } from "@protolab/shared";
import { describe, expect, test } from "vitest";
import { coach, type Advice } from "../src/circuit/coach";
import { checkCircuit } from "../src/circuit/rules";
import { TEMPLATES } from "../src/lib/templates";

/** A board plugged into a breadboard covers its own pins, so every wire goes in a hole beside them. */
const template = (name: string) => TEMPLATES.find((t) => t.name === name)!.doc();
const hole = (pin: string): PinRef => ({ part: "breadboard", pin });
const without = (d: ProjectDoc, ...ids: string[]): ProjectDoc => ({ ...d, parts: d.parts.filter((p) => !ids.includes(p.id)), wires: d.wires.filter((w) => ![w.from, w.to].some((r) => ids.includes(r.part))) });
const join = (d: ProjectDoc, a: string, b: string): ProjectDoc => ({ ...d, wires: [...d.wires, { id: `new-${a}`, from: hole(a), to: hole(b), color: "#fff", bends: [] }] });
const code = (d: ProjectDoc, from: string, to: string): ProjectDoc => ({ ...d, files: [{ ...d.files[0], content: d.files[0].content.replace(from, to) }] });
const move = (d: ProjectDoc, was: string, now: string): ProjectDoc => { const swap = (r: PinRef) => (r.part === "breadboard" && r.pin === was ? hole(now) : r); return { ...d, wires: d.wires.map((w) => ({ ...w, from: swap(w.from), to: swap(w.to) })) }; };
const settled = (a: Advice, labels: string[]) => {
  expect(a.moves.map((m) => m.label), a.message).toEqual(labels);
  for (const m of a.moves) {
    expect(checkCircuit(m.doc).filter((f) => f.severity !== "info"), m.label).toEqual([]);
    const ends = m.doc.wires.flatMap((w) => [w.from, w.to]).map((r) => `${r.part}.${r.pin}`);
    expect(ends.filter((e) => e.startsWith("pico.")), m.label).toEqual([]); expect(new Set(ends).size, m.label).toBe(ends.length);
  }
};

describe("fixes on a plugged-in Pico", () => {
  test("a 5V echo gets its two resistors", () => {
    const d = join(without(template("Safe distance sensor"), "r1", "r2"), "d26", "g26"), [a] = coach(d);
    expect(a.title).toBe("Stop! GP15 would get 5 V"); expect(a.wires.length).toBeGreaterThan(0); settled(a, ["Add the two resistors"]);
    // Pin 18 is the GND beside GP15.
    expect(a.moves[0].doc.wires.flatMap((w) => [w.from.pin, w.to.pin]).filter((p) => /^[f-j]18$/.test(p))).toHaveLength(2);
  });
  test("a sensor on 5V moves to 3.3V", () => { const [a] = coach(move(template("Pico weather screen"), "a5", "a1")); expect(a.rule).toBe("pin-overvolt"); settled(a, ["Move it to 3.3V"]); });
  test("the starter code lights the board's own LED instead", () => { const [a] = coach(code(template("Pico blink"), "Pin(15,", `Pin("LED",`)); expect(a.title).toMatch(/the board's own LED.*GP15/); settled(a, ["Change the code to GP15"]); });
  test("another number in the code offers both ways out", () => { const [a] = coach(code(template("Pico blink"), "Pin(15,", "Pin(13,")); expect(a.rule).toBe("code-pin"); settled(a, ["Move the wire to GP13", "Change the code to GP15"]); });
});
