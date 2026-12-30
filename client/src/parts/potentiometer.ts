import type { Interaction, PartDefinition } from "./types";
import type { Part } from "@protolab/shared";

/** Even at the end of its travel, the contact has a little resistance. */
const CONTACT_OHMS = 2;
export const clamp01 = (v: unknown, fallback: number) => { const n = Number(v ?? NaN); return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : fallback; };
/** 0 has the middle leg at the left leg, 1 at the right leg. */
export const turnOf = (part: Part, act: Interaction = {}) => clamp01(act.turn ?? part.props.turn, 0.5);
const END = "One end of the resistive track. Wire one end to 5V (3.3V on a Pico, ESP32 or Raspberry Pi) and the other to GND.";

export const potentiometer: PartDefinition = {
  type: "potentiometer", name: "Potentiometer", spoken: "knob", category: "Inputs",
  summary: "A knob that picks a voltage between its two outer legs. Drag the dial to turn it.",
  keywords: ["pot", "knob", "dial", "variable resistor", "trimmer", "analog", "input"],
  pins: [
    { name: "1", x: 0, y: 0, label: "Left leg", about: END },
    { name: "W", x: 1, y: 0, label: "Middle leg (wiper)", about: "The moving contact. Its voltage follows the knob, so this is the leg that goes to an analog pin." },
    { name: "2", x: 2, y: 0, label: "Right leg", about: END },
  ],
  box: { x: -1.2, y: -4.8, w: 4.4, h: 5.2 },
  joined: [], pluggable: true, defaults: { ohms: 10_000, turn: 0.5 },
  fields: [
    { key: "turn", label: "Position", kind: "range", min: 0, max: 1, step: 0.01 },
    { key: "ohms", label: "Resistance", kind: "ohms" },
  ],
  elements(part, _s, act) {
    const ohms = Math.max(100, Number(part.props.ohms) || 10_000), turn = turnOf(part, act);
    return [
      { kind: "R", a: "1", b: "W", ohms: turn * ohms + CONTACT_OHMS },
      { kind: "R", a: "W", b: "2", ohms: (1 - turn) * ohms + CONTACT_OHMS },
    ];
  },
};
