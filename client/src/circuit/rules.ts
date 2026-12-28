import type { ProjectDoc } from "@protolab/shared";
import { LED_MAX_A } from "../parts/led";
import type { PinStates } from "../parts/types";
import { IO_PINS } from "../parts/uno";
import { buildNetlist, type Netlist } from "./netlist";
import { solveDoc, type CircuitState, type Solution } from "./solveDoc";

export type Fix = { kind: "insert-resistor"; led: string; ohms: number };
export interface Finding {
  rule: "short-circuit" | "led-no-resistor" | "led-overcurrent" | "led-reversed" | "pin-overcurrent" | "floating-input" | "serial-not-started";
  severity: "danger" | "warning" | "info";
  title: string;
  message: string;
  parts: string[];
  wires: string[];
  measured?: string;
  fix?: Fix;
}

const SHORT_A = 0.5;
const PIN_MAX_A = 0.02;
const PIN_ABS_MAX_A = 0.04;
const mA = (a: number) => (a >= 1 ? `${a.toFixed(0)} A` : `${(a * 1000).toFixed(0)} mA`);
export const pinLabel = (pin: string) => pin.replace(/^D(\d+)$/, "pin $1").replace(/^GND\d$/, "GND").replace("3V3", "3.3V");

/** Overload checks on one solved state. */
export function inspect(doc: ProjectDoc, s: Solution): Finding[] {
  const found: Finding[] = [];
  const net = s.net;
  s.elements.forEach((e, k) => {
    if (e.el.kind !== "V" || e.el.role !== "supply" || Math.abs(s.amps[k]) < SHORT_A) return;
    const bridges = s.elements.flatMap((b) => {
      if (b.el.kind !== "R" || b.el.ohms >= 1) return [];
      const a = net.pin(b.part, b.el.a), z = net.pin(b.part, b.el.b);
      return a && z ? [{ a, b: z }] : [];
    });
    const grounds = net.pins.filter((p) => p.ref.part === e.part && p.def.name.startsWith("GND"));
    const from = net.pin(e.part, e.el.p)!;
    const wires = net.wiresBetween(from, grounds[0], bridges);
    found.push({
      rule: "short-circuit", severity: "danger", parts: [], wires,
      title: `Short circuit: ${pinLabel(e.el.pin)} goes straight to GND`,
      message: `Electricity takes the easiest path, and this one has almost nothing to slow it down. Real hardware would overheat, shut off your USB port or start smoking. Remove one of the red wires, or put a component between ${pinLabel(e.el.pin)} and GND.`,
      measured: `The supply can give about 500 mA. This path asks for far more.`,
    });
  });
  if (found.length) return found; // every other reading is meaningless during a short

  s.elements.forEach((e, k) => {
    if (e.el.kind !== "D" || s.amps[k] <= LED_MAX_A) return;
    // Only a resistor the current really passes through protects the LED.
    const hasResistor = s.elements.some((r, i) => doc.parts.find((p) => p.id === r.part)?.type === "resistor" && Math.abs(s.amps[i]) > s.amps[k] / 2);
    found.push(hasResistor
      ? {
          rule: "led-overcurrent", severity: "warning", parts: [e.part], wires: [], title: "This LED is getting too much current",
          message: "The resistor is too small. Ohm's Law gives the value: subtract the LED's voltage from the supply, then divide by the current you want. For a red LED on 5V, (5 - 2) / 0.015 is 200 Ω, so 220 Ω is a safe pick.",
          measured: `${mA(s.amps[k])} through the LED; about 20 mA is its limit.`,
        }
      : {
          rule: "led-no-resistor", severity: "danger", parts: [e.part], wires: [], title: "Whoa! This LED has no resistor",
          message: "Without a 220 Ω-330 Ω resistor, too much current will flow through this LED and can burn it out in real life. An LED barely limits current by itself, so something in series has to.",
          measured: `About ${mA(s.amps[k])} when switched on; about 20 mA is its limit.`,
          fix: { kind: "insert-resistor", led: e.part, ohms: 220 },
        });
  });
  if (found.length) return found; // the LED is the cause; the pin overload is only its symptom

  s.elements.forEach((e, k) => {
    const amps = Math.abs(s.amps[k]);
    if (e.el.kind !== "V" || e.el.role !== "io" || amps <= PIN_MAX_A) return;
    const danger = amps > PIN_ABS_MAX_A;
    const pin = pinLabel(e.el.pin);
    found.push({
      rule: "pin-overcurrent", severity: danger ? "danger" : "warning", parts: [e.part], wires: [],
      title: `Too much current through ${pin}`,
      message: `A pin is a signal, not a power supply. ${danger ? "This is past the chip's absolute limit and can permanently damage the pin." : "It works, but it is more than the chip is meant to give all day."} Add resistance to the path, or switch the load with a transistor.`,
      measured: `${mA(amps)} through ${pin}; 20 mA recommended, 40 mA absolute maximum.`,
    });
  });
  return found;
}

export interface Trial { pin?: { board: string; name: string; level: 0 | 1 }; solution: Solution }
/** Solves the circuit at rest, then with each connected pin HIGH and LOW on its own, since a sketch could do either. */
export function tryPins(doc: ProjectDoc, act: CircuitState["act"], net: Netlist): Trial[] {
  const trials: Trial[] = [{ solution: solveDoc(doc, { act }, net) }];
  const wired = new Set<number>();
  for (const w of doc.wires) for (const r of [w.from, w.to]) { const p = net.pin(r.part, r.pin); if (p) wired.add(p.net); }
  for (const board of doc.parts.filter((p) => p.type === "arduino-uno")) {
    // Pins tied to a rail are only a problem if the sketch drives them, which the live check catches.
    const rails = new Set(["5V", "3V3", "GND1"].map((r) => net.netOf(board.id, r)));
    for (const name of IO_PINS) {
      const n = net.netOf(board.id, name);
      if (!wired.has(n) || rails.has(n)) continue;
      for (const level of [1, 0] as const) trials.push({ pin: { board: board.id, name, level }, solution: solveDoc(doc, { act, pins: { [board.id]: { [name]: { mode: "output", level } } as PinStates } }, net) });
    }
  }
  return trials;
}

/** Safety checks on wiring, before any code runs. */
export function checkCircuit(doc: ProjectDoc, act: CircuitState["act"] = {}, net: Netlist = buildNetlist(doc), trials = tryPins(doc, act, net)): Finding[] {
  const all = new Map<string, Finding>();
  const lit = new Set<string>(), reversed = new Set<string>();
  for (const { solution: s } of trials) {
    for (const f of inspect(doc, s)) { const key = `${f.rule}:${f.parts}:${f.title}`; if (!all.has(key)) all.set(key, f); }
    if ([...all.values()].some((f) => f.rule === "short-circuit")) return [...all.values()];
    s.elements.forEach((e, k) => {
      if (e.el.kind !== "D") return;
      if (s.amps[k] > 1e-4) lit.add(e.part);
      else if (s.voltage(e.part, e.el.k) - s.voltage(e.part, e.el.a) > 2 && !s.isFloating(e.part, e.el.a) && !s.isFloating(e.part, e.el.k)) reversed.add(e.part);
    });
  }
  for (const id of reversed) if (!lit.has(id)) all.set(`rev:${id}`, {
    rule: "led-reversed", severity: "warning", parts: [id], wires: [], title: "This LED is in backwards",
    message: "Current only flows through an LED from the long leg (anode, +) to the short leg (cathode, -). Nothing will break, but it won't light.",
  });
  return [...all.values()];
}
