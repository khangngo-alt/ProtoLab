import type { Element, PartDefinition } from "./types";

/** The buttons of the small remote that comes in most starter kits, three to a row, and the number each one sends. */
export const KEYS = [
  { name: "power", face: "⏻", code: 0x45 }, { name: "volume up", face: "+", code: 0x46 }, { name: "stop", face: "■", code: 0x47 },
  { name: "back", face: "⏮", code: 0x44 }, { name: "play", face: "⏯", code: 0x40 }, { name: "forward", face: "⏭", code: 0x43 },
  { name: "down", face: "▼", code: 0x07 }, { name: "volume down", face: "−", code: 0x15 }, { name: "up", face: "▲", code: 0x09 },
  { name: "0", face: "0", code: 0x16 }, { name: "EQ", face: "EQ", code: 0x19 }, { name: "repeat", face: "↻", code: 0x0d },
  { name: "1", face: "1", code: 0x0c }, { name: "2", face: "2", code: 0x18 }, { name: "3", face: "3", code: 0x5e },
  { name: "4", face: "4", code: 0x08 }, { name: "5", face: "5", code: 0x1c }, { name: "6", face: "6", code: 0x5a },
  { name: "7", face: "7", code: 0x42 }, { name: "8", face: "8", code: 0x52 }, { name: "9", face: "9", code: 0x4a },
] as const;

export const irReceiver: PartDefinition = {
  type: "ir-receiver", name: "IR receiver with remote", category: "Inputs", spoken: "IR receiver",
  summary: "Hears a remote control. Light you can't see flashes in a pattern, and each button has a number of its own. While it runs, press the buttons on the remote.",
  keywords: ["ir", "infrared", "remote", "receiver", "remote control", "vs1838b", "nec", "sensor"],
  pins: [
    { name: "OUT", x: 0, y: 0, label: "Out", rating: "Same voltage as VCC", about: "Rests HIGH, and drops LOW each time it sees the remote flash. Wire it to a numbered pin." },
    { name: "GND", x: 1, y: 0, rating: "0V", about: "Wire it to GND." },
    { name: "VCC", x: 2, y: 0, rating: "2.7-5.5V", about: "Power for the receiver. Wire it to 5V on an Uno or Nano, and to 3.3V on a Pico, ESP32 or Raspberry Pi." },
  ],
  box: { x: -0.7, y: -5, w: 3.4, h: 5.4 },
  joined: [], pluggable: true, defaults: {}, fields: [{ key: "key", label: "Remote", kind: "keys", live: true }],
  power: { plus: "VCC", minus: "GND", min: 2.7, max: 5.5, signals: ["OUT"] },
  elements: (_p, _pins, act): Element[] => [
    { kind: "R", a: "VCC", b: "GND", ohms: 5000 },
    act.off ? { kind: "R", a: "OUT", b: "GND", ohms: 1e8, leak: true } : act.low ? { kind: "V", p: "OUT", n: "GND", volts: 0.1, rs: 100, role: "signal", pin: "OUT" } : { kind: "R", a: "OUT", b: "VCC", ohms: 30_000 },
  ],
};
