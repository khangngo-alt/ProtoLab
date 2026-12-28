import type { ProjectDoc } from "@protolab/shared";
import type { PinState } from "../parts/types";
import { IO_PINS } from "../parts/uno";
import { buildNetlist, type Netlist } from "./netlist";
import { tryPins } from "./rules";
import { solveDoc } from "./solveDoc";

/** Current above which an LED visibly lights. */
export const LIT_A = 1e-3;
export const ioName = (n: number) => (n > 13 ? `A${n - 14}` : `D${n}`);
export const ioNumber = (name: string) => (name[0] === "A" ? 14 : 0) + Number(name.slice(1));

type InputMode = "input_pullup" | "input";
export interface Felt { name: string; mode: InputMode; /** What digitalRead gives while the button is held. */ pressed: 0 | 1 }
/** Board pins whose voltage changes when this button is pressed. */
export function pinsFeeling(doc: ProjectDoc, net: Netlist, board: string, button: string): Felt[] {
  const ends = new Set(doc.wires.flatMap((w) => [w.from, w.to]).map((r) => net.pin(r.part, r.pin)?.net));
  const hold = { [button]: { pressed: true } }, felt: Felt[] = [];
  for (const name of IO_PINS) {
    if (!ends.has(net.netOf(board, name))) continue;
    for (const mode of ["input_pullup", "input"] as const) {
      const pins = { [board]: { [name]: { mode, level: 0 } as PinState } };
      const off = solveDoc(doc, { pins }, net).voltage(board, name), on = solveDoc(doc, { pins, act: hold }, net).voltage(board, name);
      if (Math.abs(off - on) > 1.5) { felt.push({ name, mode, pressed: on > off ? 1 : 0 }); break; }
    }
  }
  return felt;
}

export interface Lamp { id: string; color: string; pin: number; /** The level that lights it. */ on: 0 | 1 }
export interface Button { id: string; pin: number; mode: InputMode; pressed: 0 | 1 }
export interface Rig { lamps: Lamp[]; buttons: Button[] }

/** What a sketch could control on this bench. Parts no pin can switch or sense are left out. */
export function readRig(doc: ProjectDoc): Rig {
  const board = doc.parts.find((p) => p.type === "arduino-uno")?.id, rig: Rig = { lamps: [], buttons: [] };
  if (!board) return rig;
  const net = buildNetlist(doc);
  const lit = new Map<string, Set<0 | 1>>();
  for (const t of tryPins(doc, {}, net)) t.solution.elements.forEach((e, k) => {
    if (e.el.kind !== "D" || !t.pin || t.solution.amps[k] <= LIT_A) return;
    const key = `${e.part}|${t.pin.name}`;
    lit.set(key, (lit.get(key) ?? new Set()).add(t.pin.level));
  });
  for (const p of doc.parts) {
    if (p.type === "led") {
      const by = [...lit].find(([k, levels]) => k.startsWith(`${p.id}|`) && levels.size === 1);
      if (by) rig.lamps.push({ id: p.id, color: String(p.props.color ?? "red"), pin: ioNumber(by[0].slice(p.id.length + 1)), on: [...by[1]][0] });
    }
    if (p.type === "pushbutton") {
      const [f] = pinsFeeling(doc, net, board, p.id);
      if (f) rig.buttons.push({ id: p.id, pin: ioNumber(f.name), mode: f.mode, pressed: f.pressed });
    }
  }
  return rig;
}
