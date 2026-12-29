import type { Part, ProjectDoc } from "@protolab/shared";
import { boardPart, boardSpec, findDef } from "../parts/registry";
import type { Netlist } from "./netlist";

const nameOf = (p: Part) => { const def = findDef(p.type)!; return p.type === "led" ? `${String(p.props.color ?? "red")} LED` : def.spoken ?? (/^[A-Z][a-z]/.test(def.name) ? def.name[0].toLowerCase() + def.name.slice(1) : def.name).replace(/ \(.*/, ""); };
/** What each of the board's pins leads to, looking through resistors: { D9: "red LED", D10: "Echo, distance sensor" }. Pins that lead nowhere are left out. */
export function pinNames(doc: ProjectDoc, net: Netlist): Record<string, string> {
  const board = boardPart(doc), io = boardSpec(board?.type)?.io;
  if (!board || !io) return {};
  // Power reaches everything, so following it would name every part on the bench.
  const rails = new Set(net.pins.filter((p) => p.ref.part === board.id && !io.includes(p.ref.pin)).map((p) => p.net));
  const byId = new Map(doc.parts.map((p) => [p.id, p])), out: Record<string, string> = {};
  for (const pin of io) {
    const nets = [net.netOf(board.id, pin)], names = new Set<string>(), legs = new Set<string>();
    for (const n of nets) {
      if (rails.has(n)) continue;
      for (const p of net.pinsOnNet(n)) {
        const part = byId.get(p.ref.part)!, def = findDef(part.type)!;
        if (part.id === board.id || def.isBreadboard) continue;
        if (part.type === "resistor") { for (const q of def.pins) { const other = net.netOf(part.id, q.name); if (!nets.includes(other)) nets.push(other); } continue; }
        // A part with several signal legs needs to say which one this is.
        if (def.pins.length > 3 && part.type !== "pushbutton") legs.add(p.def.label ?? p.def.name);
        names.add(nameOf(part));
      }
    }
    const all = [...names];
    // The leg comes first, because that is what tells two pins of one part apart.
    if (all.length) out[pin] = `${legs.size === 1 ? `${[...legs][0]}, ` : ""}${all.length > 2 ? `${all[0]} and ${all.length - 1} more` : all.join(" and ")}`;
  }
  return out;
}
