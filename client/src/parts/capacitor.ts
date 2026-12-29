import type { PartDefinition } from "./types";

export const capacitor: PartDefinition = {
  type: "capacitor", name: "Capacitor", category: "Basic components",
  summary: "Stores a little charge. It fills through a resistor, smooths bumps and gives the charge back.",
  keywords: ["cap", "electrolytic", "ceramic", "farad", "filter", "smooth", "timing", "decoupling"],
  pins: [
    { name: "P", x: 0, y: 0, label: "Long leg (+)", about: "On an electrolytic capacitor this leg must be the more positive one. A ceramic one works either way round." },
    { name: "N", x: 1, y: 0, label: "Short leg (-)", about: "The stripe on an electrolytic capacitor marks this side. Face it towards GND." },
  ],
  box: { x: -0.7, y: -3.4, w: 2.4, h: 3.8 },
  joined: [], pluggable: true, defaults: { uf: 100, kind: "electrolytic", volts: 16 },
  fields: [
    { key: "uf", label: "Capacitance", kind: "number", min: 0.0001, max: 10_000, step: 1, unit: "µF" },
    { key: "volts", label: "Voltage rating", kind: "number", min: 1, max: 100, step: 1, unit: "V" },
    { key: "kind", label: "Type", kind: "choice", choices: ["electrolytic", "ceramic"] },
  ],
  elements: ({ props }) => [{ kind: "C", a: "P", b: "N", farads: Math.max(1e-10, (Number(props.uf) || 100) * 1e-6) }],
};
