import type { PinRef, ProjectDoc } from "@protolab/shared";
import { defOf, findDef } from "../parts/registry";
import { hasBoard, kitOf } from "./boards";
import type { Goal } from "./labs";
import { need } from "./wiring";

/** Says in plain words what a wiring step lost, such as "Nothing joins the resistor to GP15." */
export function missing(goal: Goal, doc: ProjectDoc): string {
  const n = "on" in goal && hasBoard(doc) ? need(goal, doc) : null;
  if (!n) return "";
  if (!doc.parts.some((p) => findDef(p.type)?.isBreadboard)) return "The breadboard is missing.";
  const called = (type: string) => { const d = defOf(type); return `the ${d.spoken ?? (/^[A-Z]{2}/.test(d.name) ? d.name : d.name.toLowerCase())}`; };
  const typeOf = (id: string) => doc.parts.find((p) => p.id === id)!.type, start = (s: string) => s[0].toUpperCase() + s.slice(1);
  const say = ({ part, pin }: PinRef) => {
    const d = defOf(typeOf(part)), label = d.pins.find((p) => p.name === pin)?.label ?? pin, kit = kitOf(doc);
    if (d.board) return /^GND/.test(pin) ? "GND" : kit.board.io.includes(pin) ? kit.say(pin) : pin === kit.board.rails.signal ? kit.v : label;
    if (d.type === "resistor") return "the resistor";
    const leg = /(long|short|left|right|middle) leg/i.exec(label)?.[0].toLowerCase();
    return `${called(d.type)}'s ${leg ?? `${pin} leg`}`;
  };
  if ("place" in n) return n.move ? `${start(called(n.place))} isn't joined up right.` : `${start(called(n.place))} is missing.`;
  if ("join" in n) return `Nothing joins ${say(n.join[0])} to ${say(n.join[1])}.`;
  return `${start(called(typeOf(n.set)))} has a different value now.`;
}
