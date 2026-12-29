import type { ProjectDoc } from "@protolab/shared";
import type { PinState } from "../parts/types";
import { boardPart, boardSpec } from "../parts/registry";
import { buildNetlist, type Netlist } from "./netlist";
import { ioName, ioNumber, netsInUse, tryPins } from "./rules";
import { solveDoc } from "./solveDoc";

/** Current above which an LED visibly lights. */
export const LIT_A = 1e-3;
export { ioName, ioNumber };

type InputMode = "input_pullup" | "input";
export interface Felt { name: string; mode: InputMode; /** What digitalRead gives while the button is held. */ pressed: 0 | 1 }
/** Board pins whose voltage changes when this button is pressed. */
export function pinsFeeling(doc: ProjectDoc, net: Netlist, board: string, button: string): Felt[] {
  const ends = netsInUse(doc, net), io = boardSpec(doc.parts.find((p) => p.id === board)?.type)?.io ?? [];
  const hold = { [button]: { pressed: true } }, felt: Felt[] = [];
  for (const name of io) {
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
  const board = boardPart(doc)?.id, rig: Rig = { lamps: [], buttons: [] };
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
