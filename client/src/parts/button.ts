import type { PartDefinition } from "./types";

const about = "The two legs in the same column are always joined. Pressing connects the left column to the right.";
export const pushbutton: PartDefinition = {
  type: "pushbutton",
  name: "Pushbutton",
  spoken: "button",
  category: "Inputs",
  summary: "Connects its two sides while held down. Place it across the breadboard's centre gap.",
  keywords: ["switch", "tactile", "input"],
  pins: [
    { name: "1a", x: 0, y: 0, label: "Left leg", about }, { name: "2a", x: 2, y: 0, label: "Right leg", about },
    { name: "1b", x: 0, y: 3, label: "Left leg", about }, { name: "2b", x: 2, y: 3, label: "Right leg", about },
  ],
  box: { x: -0.4, y: -0.3, w: 2.8, h: 3.6 },
  joined: [["1a", "1b"], ["2a", "2b"]],
  pluggable: true,
  defaults: {},
  fields: [],
  elements: (_p, _s, act) => (act.pressed ? [{ kind: "R", a: "1a", b: "2a", ohms: 0.05 }] : []),
};
