import type { Part, ProjectDoc } from "@protolab/shared";
import { boardPart, boardSpec } from "../parts/registry";
import { formatOhms } from "../parts/resistor";
import { minusOf } from "../parts/power";
import { baseOhms } from "../parts/transistor";
import { pinLabel, specOf } from "./board";
import type { Netlist } from "./netlist";
import { isJoined, pinBehind } from "./partChecks";
import { sourceName, type Finding } from "./rules";
import { solveDoc, type Solution } from "./solveDoc";

/** Below this share of what it asks for, a motor or light barely does anything. */
const TOO_LITTLE = 0.2;
/** The resistor between the base and whatever switches it. */
export const baseResistor = (doc: ProjectDoc, net: Netlist, id: string): Part | undefined =>
  doc.parts.find((p) => p.type === "resistor" && ["1", "2"].some((leg) => net.netOf(p.id, leg) === net.netOf(id, "B")) && net.netOf(p.id, "1") !== net.netOf(p.id, "2"));

/** Every net joined to this one without going through a transistor. */
function reach(s: Solution, start: number, skip: Set<string>): Set<number> {
  const seen = new Set([start]);
  for (const n of seen) for (const e of s.elements) {
    if (skip.has(e.part) || (e.el.kind === "R" && e.el.leak)) continue;
    if (e.i === n) seen.add(e.j); else if (e.j === n) seen.add(e.i);
  }
  return seen;
}
const through = (s: Solution, id: string) => { const k = s.elements.findIndex((e) => e.part === id && e.el.kind === "V"); return k < 0 ? 0 : s.amps[k]; };

/** Ways a transistor is often wired wrong. Current into its base is judged with the other currents, in `inspect`. */
export function checkTransistors(doc: ProjectDoc, net: Netlist): Finding[] {
  const all = doc.parts.filter((p) => p.type === "npn"), out: Finding[] = [];
  if (!all.length) return out;
  const idle = solveDoc(doc, {}, net), board = boardPart(doc), skip = new Set(all.map((p) => p.id));
  const typeOf = (id: string) => doc.parts.find((p) => p.id === id)!.type;
  const supplies = idle.elements.flatMap((e) => (e.el.kind === "V" && e.el.role === "supply" ? [{ part: e.part, plus: e.i, minus: e.j, pin: e.el.pin, board: !!boardSpec(typeOf(e.part)) }] : []));
  const plus = new Set(supplies.map((x) => x.plus)), minus = new Set(supplies.map((x) => x.minus));
  for (const p of all) {
    const [e, b, c] = ["E", "B", "C"].map((leg) => net.netOf(p.id, leg));
    if (!["E", "B", "C"].every((leg) => isJoined(doc, net, p.id, leg))) continue;
    const say = (rule: Finding["rule"], severity: Finding["severity"], title: string, message: string, parts = [p.id]) => { out.push({ rule, severity, parts, wires: [], title, message }); };
    if (minus.has(c) && !minus.has(e)) { say("npn-legs", "warning", "The transistor's outer legs are swapped", "The collector is on GND and the emitter is on the side of the load. A transistor hardly switches anything that way round. With the flat side facing you and the legs down, they are emitter, base, collector. The emitter goes to GND."); continue; }
    if (plus.has(c) && !minus.has(e)) { say("npn-legs", "warning", "The load is on the wrong side of the transistor", "With the load below it, the emitter's voltage rises as soon as current flows, and that chokes the transistor. The load would never get full power. Put it between the + side and the collector, and wire the emitter straight to GND."); continue; }
    if (plus.has(c) && minus.has(e)) { say("npn-no-load", "danger", "Nothing slows the current through this transistor", "Its collector goes straight to the + side and its emitter to GND. Switching it on would join the two and burn it out. Put the motor or light between the + side and the collector."); continue; }
    const name = pinBehind(doc, net, p.id, "B");
    if (!board || !name) continue;
    const load = reach(idle, c, skip), ground = reach(idle, net.netOf(board.id, "GND1"), skip);
    const apart = supplies.find((x) => !x.board && load.has(x.plus) && !ground.has(x.minus));
    if (apart) { const source = sourceName(typeOf(apart.part), apart.pin); say("ground-apart", "warning", `${source[0].toUpperCase()}${source.slice(1)} and the board don't share a GND`, `The transistor sits between them, and the current needs a way back to ${source}. Run a wire from its ${minusOf(typeOf(apart.part)) === "-" ? "- terminal" : minusOf(typeOf(apart.part))} to any GND on the board. The + sides stay apart.`, [apart.part]); continue; }
    if (b === c || b === e) continue;
    const pins = { [board.id]: { [name]: { mode: "output" as const, level: 1 as const } } };
    const gets = through(solveDoc(doc, { pins }, net), p.id), wants = through(solveDoc(doc, { pins, act: { [p.id]: { ideal: true } } }, net), p.id);
    const r = baseResistor(doc, net, p.id);
    if (r && wants > 0.005 && gets < wants * TOO_LITTLE) out.push({
      rule: "base-weak", severity: "warning", parts: [p.id, r.id], wires: [], title: "The transistor isn't switched on far enough",
      message: `It lets through about 100 times the current that goes into its base. With ${formatOhms(Number(r.props.ohms))} there, too little comes from ${pinLabel(name)}. Use ${formatOhms(baseOhms(specOf(doc).vcc))}.`,
      measured: `It passes about ${(gets * 1000).toFixed(0)} mA, and the load asks for ${(wants * 1000).toFixed(0)} mA.`,
    });
  }
  return out;
}
