import type { Part, ProjectDoc } from "@protolab/shared";
import { isAnode } from "../parts/lights";
import { sideOf } from "../parts/slideSwitch";
import { boardPart, boardSpec, defOf, findDef } from "../parts/registry";
import type { Netlist } from "./netlist";
import type { Finding } from "./rules";
import { solveDoc, type CircuitState } from "./solveDoc";

/** Whether anything besides breadboard holes shares this leg's row. */
export function isJoined(doc: ProjectDoc, net: Netlist, part: string, pin: string): boolean {
  const type = (id: string) => doc.parts.find((p) => p.id === id)?.type ?? "";
  return net.pinsOnNet(net.netOf(part, pin)).some((p) => p.ref.part !== part && !findDef(type(p.ref.part))?.isBreadboard);
}
/** The analog pin this leg is wired to, if any. */
export function analogOn(doc: ProjectDoc, net: Netlist, part: string, pin: string): string | undefined {
  const board = boardPart(doc);
  return board && net.pinsOnNet(net.netOf(part, pin)).find((p) => p.ref.part === board.id && /^A\d$/.test(p.ref.pin))?.ref.pin;
}
/** How a sketch would read an analog pin with a part held in one state. */
export function readAt(doc: ProjectDoc, net: Netlist, pin: string, act: CircuitState["act"]): number | null {
  const board = boardPart(doc)!, s = solveDoc(doc, { act }, net);
  return s.isFloating(board.id, pin) ? null : s.voltage(board.id, pin) / boardSpec(board.type)!.vcc;
}

/** Mistakes that are particular to one kind of part. None of these are dangerous. */
export function checkParts(doc: ProjectDoc, net: Netlist): Finding[] {
  const out: Finding[] = [];
  const joined = (p: Part, pin: string) => isJoined(doc, net, p.id, pin);
  const say = (rule: Finding["rule"], p: Part, title: string, message: string) => out.push({ rule, severity: "warning", parts: [p.id], wires: [], title, message });
  for (const p of doc.parts) switch (p.type) {
    case "potentiometer": {
      const [l, w, r] = ["1", "W", "2"].map((pin) => joined(p, pin));
      if (l && r && !w) say("knob-middle", p, "The knob's middle leg isn't connected yet", "The two outer legs get power, but the voltage that follows the knob comes out of the middle leg. Run a wire from its row to an analog pin such as A0.");
      else if (w && l !== r && analogOn(doc, net, p.id, "W")) say("knob-end", p, "The knob needs both outer legs connected", `Turning it slides the middle leg between two voltages, and only one of them is there. Wire the ${l ? "right" : "left"} leg too, so one end is on 5V and the other is on GND.`);
      break;
    }
    case "slide-switch":
      if (!joined(p, "C") && joined(p, "1") && joined(p, "2")) say("switch-middle", p, "The switch's middle leg isn't connected yet", "Sliding the switch joins the middle leg to one side or the other. The two outer legs never touch each other, so nothing can happen without the middle one.");
      break;
    case "ldr": {
      const pin = analogOn(doc, net, p.id, "1") ?? analogOn(doc, net, p.id, "2");
      if (!pin || !joined(p, "1") || !joined(p, "2")) break;
      const dark = readAt(doc, net, pin, { [p.id]: { light: 0 } }), bright = readAt(doc, net, pin, { [p.id]: { light: 1 } });
      if (dark !== null && bright !== null && Math.abs(dark - bright) < 0.05) say("light-stuck", p, "The light sensor needs a partner resistor", `By itself it can only pull ${pin} all the way to one end, so the reading stays at about ${bright > 0.5 ? 1023 : 0} in any light. Add a 10 kΩ resistor from ${pin}'s row to ${bright > 0.5 ? "GND" : "5V"}. The two share the voltage, and their balance shifts with the light.`);
      break;
    }
    case "rgb-led": case "seven-segment": {
      const common = p.type === "rgb-led" ? "COM" : "COM1", what = defOf(p.type).spoken!;
      const legs = defOf(p.type).pins.filter((x) => !x.name.startsWith("COM"));
      if (!joined(p, common) && legs.some((x) => joined(p, x.name))) say("common-open", p, `The ${what}'s common leg isn't connected yet`, `Every ${p.type === "rgb-led" ? "colour" : "segment"} shares that leg, so none of them can light without it. On this ${isAnode(p) ? "common anode kind it goes to 5V" : "common cathode kind it goes to GND"}.`);
      break;
    }
  }
  return out;
}

/** Knobs and switches that are fine where they are now, but would cause a short somewhere else in their travel. */
export function travel(doc: ProjectDoc): { part: Part; act: NonNullable<CircuitState["act"]> }[] {
  type Stop = { part: Part; act: NonNullable<CircuitState["act"]> };
  return doc.parts.flatMap((p): Stop[] => p.type === "potentiometer" ? [0, 1].map((turn) => ({ part: p, act: { [p.id]: { turn } } })) : p.type === "slide-switch" ? [{ part: p, act: { [p.id]: { side: 1 - sideOf(p) } } }] : []);
}
