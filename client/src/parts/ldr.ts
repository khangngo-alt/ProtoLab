import type { PartDefinition } from "./types";
import { clamp01 } from "./potentiometer";

/** Ordinary room light. */
export const ROOM_LIGHT = 0.5;
/** 200 kΩ in the dark, 10 kΩ in a room and 500 Ω in bright sun. */
export const ldrOhms = (light: number) => 200_000 * 0.0025 ** light;
const about = "Either way round is fine. Pair it with a 10 kΩ resistor so the pin between them has a voltage that follows the light.";

export const ldr: PartDefinition = {
  type: "ldr", name: "Light sensor (LDR)", spoken: "light sensor", category: "Inputs",
  summary: "Its resistance drops as light gets brighter. It needs a 10 kΩ partner resistor to make a voltage you can read.",
  keywords: ["photoresistor", "light dependent resistor", "photocell", "sensor", "dark", "input"],
  pins: [{ name: "1", x: 0, y: 0, label: "Leg", about }, { name: "2", x: 2, y: 0, label: "Leg", about }],
  box: { x: -0.4, y: -2.6, w: 2.8, h: 3 },
  joined: [], pluggable: true, defaults: {},
  fields: [{ key: "light", label: "Light", kind: "range", live: true, min: 0, max: 1, step: 0.01 }],
  elements: (_p, _s, act) => [{ kind: "R", a: "1", b: "2", ohms: ldrOhms(clamp01(act.light, ROOM_LIGHT)) }],
};
