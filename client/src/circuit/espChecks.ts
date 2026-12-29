import type { Part, ProjectDoc } from "@protolab/shared";
import { boardPart, defOf } from "../parts/registry";
import type { Interaction } from "../parts/types";
import { aBoard, pinLabel, specOf } from "./board";
import { pinsOf } from "./codePins";
import type { Netlist } from "./netlist";
import type { Finding } from "./rules";
import { solveDoc } from "./solveDoc";

/** The pin whose level decides, as an ESP32 starts, how much voltage its memory gets. */
const BOOT_PIN = "GPIO12";
/** A small resistor keeps that pin LOW while the board starts. Anything above this still reads as HIGH. */
const BOOT_HIGH_V = 2.4;

/** Mistakes that come from what a board's own pins can and can't do. */
export function checkPins(doc: ProjectDoc, net: Netlist): Finding[] {
  const board = boardPart(doc), pads = doc.parts.filter((p) => p.type === "touch-pad"), spec = specOf(doc);
  if (!board || !(spec.inputOnly || pads.length)) return [];
  const out: Finding[] = [], at = (part: string, pin: string) => net.netOf(part, pin), type = (id: string) => doc.parts.find((p) => p.id === id)!;
  const wires = (pin: string) => doc.wires.filter((w) => [w.from, w.to].some((r) => net.touches(r, board.id, pin))).map((w) => w.id);
  const say = (rule: Finding["rule"], pin: string | undefined, parts: Part[], title: string, message: string) => out.push({ rule, severity: "warning", parts: parts.map((p) => p.id), wires: pin ? wires(pin) : [], ...(pin && { pins: [pin] }), title, message });

  for (const pad of pads) {
    const pin = spec.io.find((n) => at(board.id, n) === at(pad.id, "PAD"));
    if (pin && !spec.touch?.includes(pin)) say("touch-pin", pin, [pad], `${pinLabel(pin).replace(/^p/, "P")} can't feel a touch`, spec.touch
      ? `Only some of the ESP32's pins have the circuit for it: GPIO4, 13, 14, 27, 32 and 33 are the easy ones. Move the pad's wire to one of those.`
      : `${aBoard(spec)} has no touch pins. An ESP32 has nine, so swap boards to use the pad, or use a pushbutton here.`);
  }
  if (!spec.inputOnly) return out;

  // What a pin leads to, looking through resistors.
  const rails = new Set(["GND1", "3V3", "VIN"].map((n) => at(board.id, n)));
  const reach = (pin: string): Part[] => {
    const nets = [at(board.id, pin)], found = new Set<Part>();
    for (const n of nets) if (!rails.has(n)) for (const p of net.pinsOnNet(n)) {
      const part = type(p.ref.part);
      if (part.type === "resistor") { const far = at(part.id, p.ref.pin === "1" ? "2" : "1"); if (!nets.includes(far)) nets.push(far); }
      else if (part.id !== board.id && !defOf(part.type).isBreadboard) found.add(part);
    }
    return [...found];
  };
  const outputs = pinsOf(doc)?.outputs.map(spec.nameOf) ?? [];
  for (const pin of spec.inputOnly) {
    const near = reach(pin), driven = near.filter((p) => ["led", "rgb-led", "seven-segment", "buzzer-active", "buzzer-passive", "servo"].includes(p.type));
    if (driven.length || (near.length && outputs.includes(pin))) {
      const what = driven[0] ?? near[0];
      say("input-only", pin, [what], `${pin} can only read`, `GPIO34, 35, 36 and 39 have nothing inside to switch a pin on or off, so ${pin} can never control your ${defOf(what.type).spoken ?? defOf(what.type).name.toLowerCase()}. Any other GPIO pin can.`);
      continue;
    }
    for (const p of near.filter((x) => x.type === "pushbutton" || x.type === "slide-switch")) {
      const felt = (act: Interaction) => solveDoc(doc, { act: { [p.id]: act } }, net), open = felt(p.type === "pushbutton" ? { pressed: false } : {}), held = felt(p.type === "pushbutton" ? { pressed: true } : {});
      if (held.isFloating(board.id, pin) || !open.isFloating(board.id, pin)) continue;
      const low = held.voltage(board.id, pin) < 1.6;
      say("no-pull", pin, [p], `Nothing holds ${pin} steady`, `While the button is open this pin isn't connected to anything, so it reads at random. Other pins can use ${spec.language === "python" ? "Pin.PULL_UP" : "INPUT_PULLUP"}, but GPIO34, 35, 36 and 39 have no pull-up inside. Add a 10 kΩ resistor from ${pin} to ${low ? "3.3V" : "GND"}, or use another pin.`);
    }
  }
  if (net.pinsOnNet(at(board.id, BOOT_PIN)).length > 1) {
    const s = solveDoc(doc, { pins: { [board.id]: { [BOOT_PIN]: { mode: "input_pulldown", level: 0 } } } }, net);
    if (s.voltage(board.id, BOOT_PIN) > BOOT_HIGH_V) say("boot-pin", BOOT_PIN, reach(BOOT_PIN).slice(0, 1), "GPIO12 is held HIGH, so a real board may not start", "An ESP32 reads this pin in the moment it switches on, to choose the voltage for its own memory. HIGH picks the wrong one, and the board restarts over and over. ProtoLab starts anyway. Move this wire to another pin, such as GPIO14 or GPIO27.");
  }
  return out;
}
