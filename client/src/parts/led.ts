import type { PartDefinition } from "./types";

/** Forward voltage by colour, for standard 5 mm parts. */
export const LED_VF: Record<string, number> = { red: 1.8, yellow: 2.0, green: 2.1, blue: 3.0 };
export const LED_MAX_A = 0.025;
/** Above this a small LED fails quickly rather than just running hot. */
export const LED_BURN_A = 0.05;

export const led: PartDefinition = {
  type: "led",
  name: "LED",
  spoken: "LED",
  category: "Outputs",
  summary: "Lights up when current flows from its long leg to its short leg. Always needs a resistor.",
  keywords: ["light", "diode", "red", "green", "blue", "yellow"],
  pins: [
    { name: "A", x: 0, y: 0, label: "Anode (+), long leg", about: "Current goes in here. Face it towards the positive side." },
    { name: "K", x: 1, y: 0, label: "Cathode (-), short leg", about: "Current comes out here. Face it towards GND." },
  ],
  box: { x: -0.6, y: -2.7, w: 2.2, h: 3.1 },
  joined: [],
  pluggable: true,
  defaults: { color: "red" },
  fields: [{ key: "color", label: "Colour", kind: "choice", choices: Object.keys(LED_VF) }],
  elements: (part, _s, act) => act.burned ? [] : [{ kind: "D", a: "A", k: "K", vf: LED_VF[String(part.props.color)] ?? 1.8, rs: 10 }],
};
