import type { Part } from "@protolab/shared";
import type { Interaction, PartDefinition } from "./types";

/** 0 joins the middle leg to the left one, 1 to the right one. */
export const sideOf = (part: Part, act: Interaction = {}): 0 | 1 => (Number(act.side ?? part.props.side) ? 1 : 0);
const END = "Joined to the middle leg only while the switch is slid to this side.";

export const slideSwitch: PartDefinition = {
  type: "slide-switch", name: "Slide switch", spoken: "switch", category: "Inputs",
  summary: "Joins its middle leg to one side or the other, and stays where you leave it. Click it to slide.",
  keywords: ["switch", "spdt", "toggle", "on off", "input"],
  pins: [
    { name: "1", x: 0, y: 0, label: "Left leg", about: END },
    { name: "C", x: 1, y: 0, label: "Middle leg", about: "The common leg. It is always joined to one of the outer legs, so it is always used." },
    { name: "2", x: 2, y: 0, label: "Right leg", about: END },
  ],
  box: { x: -0.9, y: -1.7, w: 3.8, h: 2.1 },
  joined: [], pluggable: true, defaults: { side: 0 }, fields: [],
  elements: (part, _s, act) => [{ kind: "R", a: "C", b: sideOf(part, act) ? "2" : "1", ohms: 0.05 }],
};
