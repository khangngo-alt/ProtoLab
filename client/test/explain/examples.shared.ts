import type { ProjectDoc } from "@protolab/shared";
import { describe, expect, test } from "vitest";
import { coach } from "../../src/circuit/coach";
import { buildNetlist } from "../../src/circuit/netlist";
import { example } from "../../src/explain/examples";
import { exampleBoard } from "../../src/explain/pages";
import { wiringFor } from "../../src/explain/wiring";
import { boardPart, boardSpec, defOf, PARTS } from "../../src/parts/registry";
import type { Language } from "../../src/parts/types";
import { Simulation } from "../../src/runtime/simulation";

const id = (d: ProjectDoc, type: string) => d.parts.find((p) => p.type === type)!.id;
/** Runs for a while in small steps, and keeps what `look` saw. */
function watch<T>(sim: Simulation, ms: number, look: (s: ReturnType<Simulation["snapshot"]>) => T): T[] {
  const seen: T[] = [];
  for (let t = 0; t < ms; t += 50) { sim.advance(50); seen.push(look(sim.snapshot())); }
  return seen;
}
type Sim = Simulation;
const led = (s: ReturnType<Sim["snapshot"]>) => Object.values(s.leds)[0]?.brightness ?? 0;
const changes = (sim: Sim, ms = 3000) => { const on = watch(sim, ms, (s) => led(s) > 0.05); expect(on).toContain(true); expect(on).toContain(false); };
const beeps = (sim: Sim) => { const on = watch(sim, 3000, (s) => Object.keys(s.sounds).length > 0); expect(on).toContain(true); expect(on).toContain(false); };
const lit = (sim: Sim) => { sim.advance(300); expect(led(sim.snapshot())).toBeGreaterThan(0.2); };
const dark = (sim: Sim) => { sim.advance(400); expect(led(sim.snapshot())).toBeLessThan(0.05); };
const text = (sim: Sim) => { sim.advance(3000); expect(JSON.stringify(sim.snapshot().screens)).not.toBe("{}"); };
/** What each page promises under "Try it", checked on the running circuit. */
const DOES: Record<string, (sim: Sim, d: ProjectDoc) => void> = {
  "battery-9v": lit, "bench-supply": lit, "breadboard-half": lit, "breadboard-full": lit, led: (s) => changes(s),
  resistor: (sim, d) => { sim.advance(300); const b = d.parts.filter((p) => p.type === "led").map((p) => sim.snapshot().leds[p.id].brightness); expect(b[0]).toBeGreaterThan(b[1] * 1.4); expect(b[1]).toBeGreaterThan(0.1); },
  capacitor: (sim, d) => {
    dark(sim); sim.interact(id(d, "pushbutton"), { pressed: true }); lit(sim); const on = led(sim.snapshot());
    sim.interact(id(d, "pushbutton"), { pressed: false }); sim.advance(200); const soon = led(sim.snapshot()); expect(soon).toBeGreaterThan(0.05); expect(soon).toBeLessThan(on + 0.01);
    sim.advance(9000); expect(led(sim.snapshot())).toBeLessThan(soon / 3);
  },
  pushbutton: (sim, d) => { lit(sim); sim.interact(id(d, "pushbutton"), { pressed: true }); dark(sim); },
  "touch-pad": (sim, d) => { const pad = id(d, "touch-pad"); sim.advance(1500); const was = led(sim.snapshot()) > 0.05; sim.interact(pad, { touched: true, pressed: true }); sim.advance(600); expect(led(sim.snapshot()) > 0.05).toBe(!was); },
  "slide-switch": (sim, d) => { dark(sim); sim.interact(id(d, "slide-switch"), { side: 1 }); lit(sim); },
  potentiometer: knob, mcp3008: knob,
  ldr: (sim, d) => { sim.interact(id(d, "ldr"), { light: 1 }); dark(sim); sim.interact(id(d, "ldr"), { light: 0 }); lit(sim); },
  soil: (sim, d) => { sim.interact(id(d, "soil"), { wet: 80 }); dark(sim); sim.interact(id(d, "soil"), { wet: 5 }); lit(sim); },
  "hc-sr04": (sim, d) => {
    const count = (cm: number) => { sim.interact(id(d, "hc-sr04"), { cm }); sim.advance(1500); const on = watch(sim, 4000, (s) => Object.keys(s.sounds).length > 0); return on.filter((x, i) => x && !on[i - 1]).length; };
    const far = count(90), near = count(30); expect(near).toBeGreaterThan(far); expect(far).toBeGreaterThan(0);
  },
  dht: (sim, d) => { sim.interact(id(d, "dht"), { temp: 31 }); sim.advance(5000); expect(sim.takeSerial()).toMatch(/31/); },
  pir: (sim, d) => { sim.advance(5500); dark(sim); sim.interact(id(d, "pir"), { wave: true }); lit(sim); },
  mpu6050: (sim, d) => { sim.interact(id(d, "mpu6050"), { tiltX: 30 }); sim.advance(2500); expect(sim.takeSerial()).toMatch(/\b(29|30|31)/); },
  "rgb-led": (sim, d) => { sim.advance(300); const l = sim.snapshot().leds, r = id(d, "rgb-led"); expect(l[`${r}.red`].brightness).toBeGreaterThan(0.05); expect(l[`${r}.blue`].brightness).toBeGreaterThan(0.05); expect(l[`${r}.green`]?.brightness ?? 0).toBeLessThan(0.02); },
  "seven-segment": (sim) => { const seen = new Set(watch(sim, 12000, (s) => Object.entries(s.leds).filter(([, l]) => l.brightness > 0.05).map(([k]) => k).sort().join())); expect(seen.size).toBeGreaterThanOrEqual(10); },
  "buzzer-active": beeps, "buzzer-passive": beeps,
  servo: (sim, d) => { const a = watch(sim, 9000, (s) => s.live[id(d, "servo")].angle); expect(Math.max(...a) - Math.min(...a)).toBeGreaterThan(120); },
  "dc-motor": turns, l298n: turns, npn: turns, "battery-aa": lit, buck: lit, stepper: steps, uln2003: steps,
  "ir-receiver": (sim, d) => { dark(sim); const press = (key: number) => { sim.interact(id(d, "ir-receiver"), { key }); sim.advance(80); sim.interact(id(d, "ir-receiver"), { key: -1 }); sim.advance(300); }; press(0x45); lit(sim); press(0x0c); lit(sim); press(0x45); dark(sim); },
  "lcd-i2c": text, "lcd-1602": text, oled: text,
};
function knob(sim: Sim, d: ProjectDoc) {
  // PWM is shown as an average, so one look is enough.
  const at = (turn: number) => { sim.interact(id(d, "potentiometer"), { turn }); sim.advance(400); return led(sim.snapshot()); };
  const ends = [at(0.02), at(0.5), at(0.98)]; expect(Math.abs(ends[2] - ends[0])).toBeGreaterThan(0.3); expect(sim.takeSerial()).toMatch(/\d/);
}
function steps(sim: Sim, d: ProjectDoc) { sim.advance(1500); expect(Math.abs(sim.snapshot().live[id(d, "stepper")].angle)).toBeGreaterThan(60); }
function turns(sim: Sim, d: ProjectDoc) { sim.advance(1500); expect(Math.abs(sim.snapshot().live[id(d, "dc-motor")].speed)).toBeGreaterThan(0.3); }

/** Every example a board offers: it runs, does what the page says, and matches the page's wiring. */
export function checkBoard(board: string, language: Language) {
  // Parts whose example uses another board are checked there.
  const mine = PARTS.filter((p) => { const b = exampleBoard(p.type, board); return b === board || (b === null && board === "arduino-uno"); });
  describe(`examples on ${board} in ${language}`, () => test.each(mine.map((p) => [p.type]))("%s", (type) => {
    const d = example(type, board, language), sim = new Simulation(d);
    expect(d.files[0].language).toBe(language);
    expect(d.lab).toBeUndefined();
    expect(d.parts.some((p) => p.type === type)).toBe(true);
    expect(coach(d).filter((a) => a.rule !== "library-file").map((a) => a.title)).toEqual([]);
    (DOES[type] ?? ((s) => changes(s)))(sim, d);
    expect(sim.error).toBeNull();
    matches(type, board, d);
  }));
}
/** The lines under "How to wire it" describe the circuit that "Try it" opens. */
function matches(type: string, board: string, d: ProjectDoc) {
  const own = boardPart(d);
  if (!own || defOf(type).board) return;
  const net = buildNetlist(d), part = id(d, type), at = (leg: string) => net.netOf(part, leg), on = (pin: string) => net.netOf(own.id, pin), { rails } = boardSpec(own.type)!;
  for (const { leg, to, check: c } of wiringFor(type, board, d.files[0].language).rows) {
    if (!c) continue;
    const said = `${leg}: ${to}`;
    if ("on" in c) {
      const want = on(c.on === "GND" ? "GND1" : c.on === "V" ? rails.signal : rails.five);
      // Two legs that may go either way round: one of them has to be there. Otherwise all of them.
      const hit = c.legs.map((l) => at(l) === want);
      expect(/outer leg|One leg|side/.test(leg) ? hit.some(Boolean) : hit.every(Boolean), said).toBe(true);
    } else {
      const near = new Set(c.legs.map(at));
      if (c.through) for (const r of d.parts.filter((p) => p.type === "resistor")) { const [a, b] = [net.netOf(r.id, "1"), net.netOf(r.id, "2")]; if (c.legs.some((l) => at(l) === a)) near.add(b); if (c.legs.some((l) => at(l) === b)) near.add(a); }
      for (const p of c.pins) expect(near.has(on(p)), said).toBe(true);
    }
  }
}
