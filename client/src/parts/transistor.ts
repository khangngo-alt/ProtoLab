import type { Interaction, PartDefinition } from "./types";

/** An NPN transistor used as a switch. The base takes about 0.65 V, plus a little for the metal and silicon on the way in. */
export const BASE_V = 0.65, BASE_OHMS = 10;
/** How many times its base current it can switch. A real PN2222 is anywhere from about 75 to 300. */
export const GAIN = 100;
/** The base resistor that suits a pin of this voltage: about 5 mA either way. */
export const baseOhms = (vcc: number) => (vcc < 5 ? 470 : 1000);
/** The most a PN2222 survives. */
export const NPN_MAX_A = 1;
const SWITCH_OHMS = 0.5;

export const npn: PartDefinition = {
  type: "npn", name: "NPN transistor (PN2222)", category: "Basic components", spoken: "transistor",
  summary: "A switch with no moving parts. A small current into its middle leg lets a much bigger one through the other two.",
  keywords: ["transistor", "npn", "pn2222", "2n2222", "switch", "amplifier", "bjt"],
  pins: [
    { name: "E", x: 0, y: 0, label: "Emitter (E)", rating: "0V", about: "Current comes out here. Wire it to GND, shared by the board and the battery." },
    { name: "B", x: 1, y: 0, label: "Base (B)", rating: "About 0.7V, 5 mA", about: "The control leg. Wire it to a pin through a resistor, never straight: 1 kΩ on a 5V board and 470 Ω on a 3.3V one." },
    { name: "C", x: 2, y: 0, label: "Collector (C)", rating: "Up to 30V, 600 mA", about: "Current goes in here. Put the motor or light between this leg and the + of its supply." },
  ],
  box: { x: -0.6, y: -3.4, w: 3.2, h: 3.8 },
  joined: [], pluggable: true, defaults: {}, fields: [],
  /** What it lets through follows from its base current. Rounded, so that solving settles. */
  logic(_part, act, see): Interaction {
    const amps = see.drivenWith("B", "E") ? (see.volts("B") - see.volts("E") - BASE_V) / BASE_OHMS : 0;
    return { most: amps < 1e-6 ? 0 : act.ideal ? NPN_MAX_A * 100 : Number((amps * GAIN).toPrecision(3)) };
  },
  elements: (_p, _pins, act) => [
    { kind: "D", a: "B", k: "E", vf: BASE_V, rs: BASE_OHMS, junction: true },
    // Written as a 0 V supply that limits its current, from C to E.
    Number(act.most) > 0 ? { kind: "V", p: "E", n: "C", volts: 0, rs: SWITCH_OHMS, role: "signal", pin: "C", limit: Number(act.most) } : { kind: "R", a: "C", b: "E", ohms: 1e8, leak: true },
  ],
};
