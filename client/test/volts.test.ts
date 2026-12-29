import { describe, expect, test } from "vitest";
import type { Part, ProjectDoc } from "@protolab/shared";
import { coach } from "../src/circuit/coach";
import { checkCircuit } from "../src/circuit/rules";
import { Simulation } from "../src/runtime/simulation";
import { doc, part, picoDoc, wiring } from "./fixtures";

const CODE = "from machine import Pin, time_pulse_us\nimport time\nt = Pin(3, Pin.OUT)\ne = Pin(2, Pin.IN)\nwhile True:\n    t.on(); time.sleep_us(10); t.off()\n    print(time_pulse_us(e, 1, 30000))\n    time.sleep(0.1)";
const ohms = (id: string, x: number, n: number) => part(id, "resistor", x, 0, { ohms: n });
const rules = (d: ProjectDoc) => checkCircuit(d).map((f) => f.rule), volt = (d: ProjectDoc) => rules(d).filter((r) => r === "pin-overvolt" || r === "signal-weak");
const sonar = (parts: Part[], ...wires: string[]) => picoDoc(CODE, [part("s", "hc-sr04", 40, 0), ...parts], wiring("pico.VBUS s.VCC", "pico.GND1 s.GND", "pico.GP3 s.TRIG", ...wires));
const bare = sonar([], "s.ECHO pico.GP2"), divided = (a: number, b: number) => sonar([ohms("a", 60, a), ohms("b", 70, b)], "s.ECHO a.1", "a.2 pico.GP2", "a.2 b.1", "b.2 pico.GND2");
const measured = (d: ProjectDoc) => Number(/^[\d.]+/.exec(checkCircuit(d).find((f) => f.rule === "pin-overvolt" || f.rule === "signal-weak")!.measured!)![0]);
/** Every offered fix ends the danger without starting another. */
const fixed = (d: ProjectDoc) => { const a = coach(d).find((x) => x.rule === "pin-overvolt" || x.rule === "signal-weak")!; expect(a.moves.length, a.message).toBeGreaterThan(0); for (const m of a.moves) expect(rules(m.doc)).toEqual([]); return a.moves[0]; };

describe("before Run", () => {
  test("a 5V echo straight into a pin", () => { expect(rules(bare)).toEqual(["pin-overvolt"]); const [f] = checkCircuit(bare); expect(f.severity).toBe("danger"); expect(f.wires).toEqual(["w3"]); expect(f.message).toContain("1 kΩ from Echo to GP2, and 2 kΩ from GP2 to GND"); expect(measured(bare)).toBe(5); });
  // By hand, with the sensor's own 300 Ω in the row: 5 × 2000 / 3300 = 3.03 and 5 × 1000 / 2300 = 2.17.
  test.each([[1000, 2000], [1000, 1000], [2200, 4700]])("a divider of %i and %i passes", (a, b) => expect(volt(divided(a, b))).toEqual([]));
  test("one too weak to protect doesn't: 5 × 10000 / 10520 = 4.8", () => { expect(volt(divided(220, 10_000))).toEqual(["pin-overvolt"]); expect(measured(divided(220, 10_000))).toBeCloseTo(4.75, 1); });
  test("one the wrong way round is safe but unreadable: 5 × 1000 / 3300 = 1.5", () => { const d = divided(2000, 1000); expect(volt(d)).toEqual(["signal-weak"]); expect(measured(d)).toBe(1.5); expect(fixed(d).label).toBe("Swap the two resistors"); });
  test("a single resistor in the way is no protection", () => expect(volt(sonar([ohms("a", 60, 1000)], "s.ECHO a.1", "a.2 pico.GP2"))).toEqual(["pin-overvolt"]));
  test("adding the divider for them", () => {
    const m = fixed(bare); expect(m.label).toBe("Add the two resistors");
    const sim = new Simulation(m.doc); sim.advance(300); expect(sim.snapshot().dead).toEqual([]); expect(Number(sim.takeSerial().split("\n")[1])).toBeCloseTo(50 * 58.3, -2);
  });
  test("a knob on 5V, even when it is turned down now", () => { const d = picoDoc("", [part("k", "potentiometer", 40, 0, { turn: 0 })], wiring("pico.VBUS k.1", "k.W pico.GP26", "k.2 pico.GND1")); expect(volt(d)).toEqual(["pin-overvolt"]); expect(fixed(d).label).toBe("Move it to 3.3V"); });
  test("a button that would pass 5V on when pressed", () => { const d = picoDoc("", [part("b", "pushbutton", 40, 0)], wiring("pico.VBUS b.1a", "b.2a pico.GP14")); expect(volt(d)).toEqual(["pin-overvolt"]); fixed(d); });
  test("screens and sensors on 5V, and the same on 3.3V", () => {
    for (const [type, a, b] of [["oled", "SDA", "SCL"], ["mpu6050", "SDA", "SCL"], ["dht", "DATA", ""]]) {
      const at = (rail: string) => picoDoc("", [part("p", type, 40, 0)], wiring(`pico.${rail} p.VCC`, "pico.GND1 p.GND", `p.${a} pico.GP4`, ...(b ? [`p.${b} pico.GP5`] : [])));
      expect(volt(at("VBUS")), type).toEqual(["pin-overvolt"]); expect(volt(at("3V3")), type).toEqual([]); expect(fixed(at("VBUS")).label).toBe("Move it to 3.3V");
    }
  });
  test("a character screen gets two resistors", () => {
    const d = picoDoc("from machine import Pin, I2C\nprint(I2C(0, sda=Pin(4), scl=Pin(5)).scan())", [part("l", "lcd-i2c", 40, 0, { address: "0x27", contrast: 0.6 })], wiring("pico.VBUS l.VCC", "pico.GND1 l.GND", "l.SDA pico.GP4", "l.SCL pico.GP5"));
    expect(volt(d)).toEqual(["pin-overvolt"]); expect(checkCircuit(d)[0].title).toContain("GP4 and GP5");
    const sim = new Simulation(fixed(d).doc); sim.advance(200); expect(sim.takeSerial()).toBe("[39]\n"); expect(sim.snapshot().dead).toEqual([]);
  });
  test("the classic screen on 5V is fine, since it only listens", () => expect(volt(picoDoc("", [part("l", "lcd-1602", 40, 0)], wiring("pico.VBUS l.VDD", "pico.GND1 l.VSS", "l.VSS l.RW", "l.VSS l.V0", "pico.GP16 l.RS", "pico.GP17 l.E", "pico.GP18 l.D4", "pico.GP19 l.D5", "pico.GP20 l.D6", "pico.GP21 l.D7")))).toEqual([]));
  test("a wire from 5V to a pin", () => { const d = picoDoc("", [], wiring("pico.VBUS pico.GP7")); expect(volt(d)).toEqual(["pin-overvolt"]); });
  test("a sensor on 5V beside others: only its own wire moves", () => {
    const d = picoDoc("", [part("bb", "breadboard-half", 30, 20), part("s", "hc-sr04", 60, 0), part("o", "oled", 80, 0), ohms("a", 100, 1000), ohms("b", 110, 2000)], wiring("pico.VBUS bb.tp1", "pico.GND1 bb.tn1", "bb.tp3 s.VCC", "bb.tn3 s.GND", "bb.tp5 o.VCC", "bb.tn5 o.GND", "o.SDA pico.GP4", "o.SCL pico.GP5", "pico.GP3 s.TRIG", "s.ECHO a.1", "a.2 pico.GP2", "a.2 b.1", "b.2 bb.tn7"));
    expect(volt(d)).toEqual(["pin-overvolt"]); fixed(d);
  });
  test("an Uno's pins take 5V, so none of this applies", () => expect(rules(doc([part("uno", "arduino-uno", 0, 0), part("s", "hc-sr04", 80, 0)], wiring("uno.5V s.VCC", "uno.GND1 s.GND", "uno.D3 s.TRIG", "uno.D2 s.ECHO")))).toEqual([]));
});

describe("run anyway", () => {
  test("the pin dies when 5V arrives, reads 0 from then on, and works again next time", () => {
    const sim = new Simulation(bare); sim.record(); sim.advance(5000);
    const s = sim.snapshot(); expect(sim.error).toBeNull(); expect(s.halted).toBe(false); expect(s.dead).toEqual(["GP2"]); expect(s.findings.map((f) => f.rule)).toEqual(["pin-damaged"]);
    const lines = sim.takeSerial().trim().split("\n"); expect(new Set(lines.slice(1))).toEqual(new Set(["-2"]));
    expect(new Simulation(bare).snapshot().dead).toEqual([]);
    const next = new Simulation(divided(1000, 2000)); next.advance(1000); expect(next.snapshot().dead).toEqual([]);
  });
  test("other pins keep working", () => { const sim = new Simulation(picoDoc("from machine import Pin\nPin(15, Pin.OUT).on()\nprint(Pin(7, Pin.IN).value())", [], wiring("pico.VBUS pico.GP7"))); sim.advance(100); expect(sim.takeSerial()).toBe("0\n"); expect(sim.snapshot().pins.GP15).toMatchObject({ mode: "output", level: 1 }); });
  test("dead I2C pins find nobody", () => { const sim = new Simulation(picoDoc("from machine import Pin, I2C\nimport time\ni = I2C(0, sda=Pin(4), scl=Pin(5))\ntime.sleep(0.1)\nprint(i.scan())", [part("o", "oled", 40, 0, { address: "0x3C" })], wiring("pico.VBUS o.VCC", "pico.GND1 o.GND", "o.SDA pico.GP4", "o.SCL pico.GP5"))); sim.advance(500); expect(sim.snapshot().dead).toEqual(["GP4", "GP5"]); expect(sim.takeSerial()).toBe("[]\n"); });
});
