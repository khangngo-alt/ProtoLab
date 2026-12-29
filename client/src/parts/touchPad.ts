import type { PartDefinition } from "./types";

export const touchPad: PartDefinition = {
  type: "touch-pad",
  name: "Touch pad",
  spoken: "touch pad",
  category: "Inputs",
  summary: "A bare piece of metal that an ESP32 can feel your finger on. While the project runs, press and hold it. A coin or some foil on a wire works in real life.",
  keywords: ["touch", "capacitive", "sensor", "input", "esp32", "foil"],
  pins: [{ name: "PAD", x: 0, y: 0, label: "Pad", about: "Goes straight to one of an ESP32's touch pins, with nothing in between. It has no plus or minus side and needs no GND." }],
  box: { x: -1.6, y: -4.4, w: 3.2, h: 4.8 },
  joined: [],
  pluggable: true,
  defaults: {},
  fields: [],
  elements: () => [],
};
