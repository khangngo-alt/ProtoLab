import type { ProjectDoc } from "@protolab/shared";
import { describe, expect, test } from "vitest";
import { coach } from "../src/circuit/coach";
import { checkCircuit } from "../src/circuit/rules";
import { newProjectDoc, speak } from "../src/lib/starter";
import { Simulation } from "../src/runtime/simulation";

const ESP = "esp32-devkit";
type P = [id: string, type: string, props?: Record<string, string | number | boolean>];
/** `plugged` keeps the board in its breadboard and takes wires to the free hole beside each pin. */
const bench = (parts: P[], wires: string[], code = "void setup() {} void loop() {}", { plugged = false, board = ESP } = {}): ProjectDoc => {
  const doc = newProjectDoc(board), chip = doc.parts[0], bb = doc.parts[1].id;
  const pin = (name: string) => { if (!plugged) return { part: chip.id, pin: name }; const p = defPins.find((x) => x.name === name)!; return { part: bb, pin: `${p.y ? "j" : "a"}${p.x + first}` }; };
  const at = (r: string) => { const [part, leg] = r.split("."); return part === "b" ? pin(leg) : { part, pin: leg }; };
  return { ...doc, files: [{ name: "sketch.ino", language: "cpp", content: code }], parts: [chip, ...(plugged ? [doc.parts[1]] : []), ...parts.map(([id, type, props], i) => ({ id, type, x: 40, y: i * 12, rotation: 0 as const, props: props ?? {} }))], wires: wires.map((w, i) => { const [a, b] = w.split(" "); return { id: `w${i}`, from: at(a), to: at(b), color: "red" }; }) } as ProjectDoc;
};
import { defOf } from "../src/parts/registry";
import { buildNetlist } from "../src/circuit/netlist";
const defPins = defOf(ESP).pins;
const start = newProjectDoc(ESP), net = buildNetlist(start), first = Number(/\d+/.exec(net.pins.find((p) => p.ref.part === "breadboard" && net.touches(p.ref, "esp32", "VIN"))!.ref.pin)![0]);
const rules = (d: ProjectDoc) => checkCircuit(d).map((f) => f.rule), both = [["wired directly", false], ["in a breadboard", true]] as const;
const fix = (d: ProjectDoc, rule: string) => coach(d).find((a) => a.rule === rule)!.moves[0];
const LED: P[] = [["l", "led"], ["r", "resistor", { ohms: 220 }]], BTN: P[] = [["k", "pushbutton"]];

test("the board leaves one free hole beside each pin", () => { for (const [name, row] of [["VIN", "a"], ["3V3", "j"]]) expect(net.touches({ part: "breadboard", pin: `${row}${first}` }, "esp32", name)).toBe(true); });

describe.each(both)("pin traps, %s", (_n, plugged) => {
  const o = { plugged };
  test("an LED on a pin that can only read", () => {
    const at = (n: number) => bench(LED, [`b.GPIO${n} r.1`, "r.2 l.A", "l.K b.GND1"], `const int LED = ${n};\nvoid setup() { pinMode(LED, OUTPUT); }\nvoid loop() { digitalWrite(LED, HIGH); }`, o), doc = at(34);
    expect(rules(doc)).toEqual(["input-only"]); expect(rules(at(23))).toEqual([]);
    const m = fix(doc, "input-only"); expect(m.label).toBe("Move it to GPIO23, here and in the code"); expect(rules(m.doc)).toEqual([]); expect(m.doc.files[0].content).toContain("LED = 23");
    const sim = new Simulation(m.doc); sim.advance(100); expect(sim.snapshot().leds.l.brightness).toBeGreaterThan(0.1);
  });
  test("a button on a pin with no pull-up", () => {
    const at = (n: number) => bench(BTN, [`b.GPIO${n} k.1a`, "k.2a b.GND1"], `void setup() { pinMode(${n}, INPUT_PULLUP); }\nvoid loop() { digitalRead(${n}); }`, o), doc = at(35);
    expect(rules(doc)).toEqual(["no-pull"]); expect(rules(at(18))).toEqual([]);
    const m = fix(doc, "no-pull"); expect(rules(m.doc)).toEqual([]);
    const read = (d: ProjectDoc, pressed: boolean) => { const sim = new Simulation({ ...d, files: [{ ...d.files[0], content: "void setup() { Serial.begin(115200); pinMode(35, INPUT); }\nvoid loop() { Serial.print(digitalRead(35)); delay(5); }" }] }); sim.interact("k", { pressed }); sim.advance(60); return sim.takeSerial(); };
    expect(read(m.doc, false)).toMatch(/^1+$/); expect(read(m.doc, true)).toMatch(/^0+$/);
  });
  test("a button that goes to 3.3V needs its resistor on GND", () => { const doc = bench(BTN, ["b.GPIO34 k.1a", "k.2a b.3V3"], undefined, o), m = fix(doc, "no-pull"); expect(m).toBeDefined(); expect(rules(m.doc)).toEqual([]); });
  test("GPIO12 held HIGH as the board starts", () => {
    const pull: P[] = [...BTN, ["r", "resistor", { ohms: 10_000 }]], at = (n: number) => bench(pull, [`b.GPIO${n} k.1a`, "k.2a b.GND1", `b.GPIO${n} r.1`, "r.2 b.3V3"], `void setup() { pinMode(${n}, INPUT); }\nvoid loop() { digitalRead(${n}); }`, o), doc = at(12);
    expect(rules(doc)).toEqual(["boot-pin"]); expect(rules(at(14))).toEqual([]);
    expect(rules(bench(LED, ["b.GPIO12 r.1", "r.2 l.A", "l.K b.GND1"], undefined, o))).toEqual([]);
    const m = fix(doc, "boot-pin"); expect(m.label).toContain("here and in the code"); expect(rules(m.doc)).toEqual([]);
  });
  test("a touch pad on a pin that can't feel", () => {
    const at = (n: number) => bench([["t", "touch-pad"]], [`b.GPIO${n} t.PAD`], `const int PAD = ${n};\nvoid setup() { Serial.begin(115200); }\nvoid loop() { Serial.println(touchRead(PAD)); delay(20); }`, o), doc = at(23);
    expect(rules(doc)).toEqual(["touch-pin"]); expect(rules(at(4))).toEqual([]);
    const m = fix(doc, "touch-pin"); expect(m.label).toBe("Move it to GPIO4, here and in the code"); expect(rules(m.doc)).toEqual([]);
  });
});

describe("the touch pad", () => {
  const values = (d: ProjectDoc, pressed: boolean) => { const sim = new Simulation(d); sim.interact("t", { pressed }); sim.advance(200); expect(sim.error).toBeNull(); return { n: sim.takeSerial().trim().split(/\s+/).map(Number), found: sim.snapshot().findings.map((f) => f.rule) }; };
  const code = "void setup() { Serial.begin(115200); }\nvoid loop() { Serial.println(touchRead(T0)); delay(20); }", doc = bench([["t", "touch-pad"]], ["b.GPIO4 t.PAD"], code);
  test("the reading drops under a finger", () => { const away = values(doc, false), on = values(doc, true); expect(Math.min(...away.n)).toBeGreaterThan(50); expect(Math.max(...on.n)).toBeLessThan(20); expect(on.found).toEqual([]); });
  test("Python counts in bigger numbers", () => { const p = speak(doc, "python"), d = { ...p, files: [{ ...p.files[0], content: "from machine import TouchPad, Pin\nimport time\npad = TouchPad(Pin(4))\nwhile True:\n    print(pad.read())\n    time.sleep_ms(20)\n" }] }; expect(Math.min(...values(d, false).n)).toBeGreaterThan(350); expect(Math.max(...values(d, true).n)).toBeLessThan(150); });
  test("another part on the pin drowns it out", () => { const d = bench([["t", "touch-pad"], ["r", "resistor"]], ["b.GPIO4 t.PAD", "b.GPIO4 r.1", "r.2 b.GND1"], code), v = values(d, false); expect(Math.max(...v.n)).toBeLessThan(5); expect(v.found).toEqual(["touch-loaded"]); });
  test("an Uno has no touch pins", () => { const d = bench([["t", "touch-pad"]], ["b.D4 t.PAD"], undefined, { board: "arduino-uno" }), [f] = checkCircuit(d); expect(f).toMatchObject({ rule: "touch-pin" }); expect(f.message).toContain("An Uno has no touch pins"); expect(fix(d, "touch-pin")).toBeUndefined(); });
});
test("a pin beside the radio gives a tip, not an error", () => {
  const found = (n: number) => { const sim = new Simulation(bench([["k", "potentiometer"]], ["b.3V3 k.1", "b.GND1 k.2", `b.GPIO${n} k.W`], `void setup() { analogRead(${n}); } void loop() {}`)); sim.advance(50); return sim.snapshot().findings.map((f) => `${f.rule} ${f.severity}`); };
  expect(found(26)).toEqual(["adc-wifi info"]); expect(found(34)).toEqual([]);
});
test("a 9V battery may feed VIN, and VIN may never reach a pin", () => {
  expect(rules(bench([["v", "battery-9v"]], ["v.+ b.VIN", "v.- b.GND1"]))).toEqual([]);
  const doc = bench([["k", "potentiometer"]], ["b.VIN k.1", "b.GND1 k.2", "b.GPIO34 k.W"]); expect(rules(doc)).toEqual(["pin-overvolt"]); expect(fix(doc, "pin-overvolt").label).toBe("Move it to 3.3V");
});
