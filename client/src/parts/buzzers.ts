import type { PartDefinition } from "./types";

/** The note an active buzzer's built-in circuit makes. */
export const ACTIVE_HZ = 2300;
export const activeBuzzer: PartDefinition = {
  type: "buzzer-active", name: "Active buzzer", spoken: "buzzer", category: "Outputs",
  summary: "Beeps one fixed note whenever it has power, so digitalWrite(pin, HIGH) is enough.",
  keywords: ["sound", "beep", "speaker", "alarm", "piezo", "buzzer"],
  pins: [
    { name: "P", x: 0, y: 0, label: "Long leg (+)", about: "Goes towards the pin or 5V." },
    { name: "N", x: 3, y: 0, label: "Short leg (-)", about: "Goes towards GND. The buzzer stays silent if the legs are swapped." },
  ],
  box: { x: -0.7, y: -2.5, w: 4.4, h: 4.4 },
  joined: [], pluggable: true, defaults: {}, fields: [],
  elements: () => [{ kind: "D", a: "P", k: "N", vf: 1.5, rs: 180, silent: true }],
};
export const passiveBuzzer: PartDefinition = {
  type: "buzzer-passive", name: "Passive buzzer", spoken: "buzzer", category: "Outputs",
  summary: "A tiny speaker that can play different notes. It only sounds while the pin keeps switching, which tone() does for you.",
  keywords: ["sound", "tone", "music", "melody", "speaker", "piezo", "buzzer"],
  pins: [
    { name: "P", x: 0, y: 0, label: "Leg", about: "Either way round is fine. One leg goes to a pin and the other to GND." },
    { name: "N", x: 3, y: 0, label: "Leg", about: "Either way round is fine. One leg goes to a pin and the other to GND." },
  ],
  box: { x: -0.7, y: -2.5, w: 4.4, h: 4.4 },
  joined: [], pluggable: true, defaults: {}, fields: [],
  elements: () => [{ kind: "R", a: "P", b: "N", ohms: 1000 }],
};
