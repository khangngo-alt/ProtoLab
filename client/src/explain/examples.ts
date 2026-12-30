import type { Part, PinRef, ProjectDoc } from "@protolab/shared";
import { buildNetlist } from "../circuit/netlist";
import { TEMPLATES } from "../lib/templates";
import { newProjectDoc, speak } from "../lib/starter";
import { kitOf, type Kit } from "../labs/boards";
import { stepsOf } from "../labs/labs";
import { link, put } from "../labs/place";
import { build, labDoc } from "../labs/start";
import { MCP_WIRES } from "../parts/mcp3008";
import { boardPart, boardSpec, defOf } from "../parts/registry";
import type { Language } from "../parts/types";
import { respond } from "../ta/chat/respond";
import { freeSpot } from "../workbench/edit";
import { exampleBoard } from "./pages";
import { THREE } from "./wiring";

const UNO = "arduino-uno", NANO = "arduino-nano", PICO = "raspberry-pi-pico", ESP = "esp32-devkit", PI = "raspberry-pi-4";
type Step =
  | { add: string; as: string; props?: Part["props"]; /** For parts that don't plug in: where they stand, counted up from the edge of the board or breadboard. */ spot?: [x: number, y: number]; /** This leg shares a row with a leg that is already there. */ leg?: string; at?: string }
  /** Legs are written "led.A". A rail is "V", "5V" or "GND", and a board pin "@D9". */
  | { wire: string; to: string };
interface Recipe {
  steps(k: Kit): Step[];
  /** What the Terminal is asked to write. Without it, the circuit runs with no code. */
  ask?: string;
  breadboard?: string;
}
const add = (add: string, as = add, props?: Part["props"]): Step => ({ add, as, ...(props && { props }) });
const stand = (add: string, as: string, x: number, y: number): Step => ({ add, as, spot: [x, y] });
const wire = (leg: string, to: string): Step => ({ wire: leg, to });
/** An LED with its resistor: `from` feeds the resistor, and the short leg goes to GND. */
const lamp = (from: string, id = "led", color = "red", ohms = 220, gnd = "GND"): Step[] => [add("led", id, { color }), { add: "resistor", as: `${id}R`, props: { ohms }, leg: "2", at: `${id}.A` }, wire(`${id}R.1`, from), wire(`${id}.K`, gnd)];
const power = (id: string, v = "V"): Step[] => [wire(`${id}.VCC`, v), wire(`${id}.GND`, "GND")];
const i2c = (k: Kit, id: string, v = "V"): Step[] => { const [sda, scl] = k.board.i2c[0]; return [...power(id, v), wire(`${id}.SDA`, `@${sda}`), wire(`${id}.SCL`, `@${scl}`)]; };
/** The chip that measures for a Raspberry Pi. */
const chip = (k: Kit): Step[] => (k.chip ? [add("mcp3008", "chip"), wire("chip.VDD", "V"), wire("chip.VREF", "V"), wire("chip.AGND", "GND"), wire("chip.DGND", "GND"), ...Object.entries(MCP_WIRES).map(([leg, n]) => wire(`chip.${leg}`, `@${k.board.nameOf(n)}`))] : []);
const analog = (k: Kit) => (k.chip ? "chip.CH0" : `@${k.pins.knob}`);

const lightUp: Recipe = { steps: () => lamp("V") };
const drive = (k: Kit): Step[] => [
  stand("l298n", "driver", 4, -19), stand("dc-motor", "motor", -5, -19), stand("battery-9v", "battery", -6, -12),
  wire("motor.1", "driver.OUT1"), wire("motor.2", "driver.OUT2"), wire("battery.+", "driver.12V"), wire("battery.-", "driver.GND"), wire("driver.GND", "GND"), wire("driver.IN1", `@${k.pins.trig}`), wire("driver.IN2", `@${k.pins.echo}`),
];
const spin: Recipe = { steps: drive, ask: "spin the motor" };

const RECIPES: Record<string, Recipe> = {
  resistor: { steps: () => [...lamp("V", "bright", "red", 220), ...lamp("V", "dim", "red", 1000)] },
  capacitor: { steps: () => [add("pushbutton", "button"), ...lamp("button.2a", "led", "red", 1000), add("capacitor", "cap", { uf: 2200, kind: "electrolytic", volts: 16 }), wire("button.1a", "V"), wire("cap.P", "ledR.1"), wire("cap.N", "GND")] },
  "breadboard-half": lightUp, "breadboard-full": { ...lightUp, breadboard: "breadboard-full" },
  "battery-9v": { steps: () => [add("battery-9v", "battery"), ...lamp("battery.+", "led", "red", 470, "battery.-")] },
  "bench-supply": { steps: () => [add("bench-supply", "supply", { volts: 5, amps: 0.1 }), ...lamp("supply.+", "led", "red", 220, "supply.-")] },
  "slide-switch": { steps: (k) => [...lamp(`@${k.pins.led}`), add("slide-switch", "switch"), wire("switch.1", "GND"), wire("switch.2", "V"), wire("switch.C", `@${k.pins.button}`)], ask: "turn on the LED when the switch is on" },
  ldr: { steps: (k) => [...lamp(`@${k.pins.led}`), ...chip(k), add("ldr", "light"), { add: "resistor", as: "partner", props: { ohms: 10_000 }, leg: "1", at: "light.2" }, wire("light.1", "V"), wire("partner.2", "GND"), wire("light.2", analog(k))], ask: "turn on the LED when it's dark" },
  soil: { steps: (k) => [...lamp(`@${k.pins.led}`), ...chip(k), add("soil", "plant"), ...power("plant"), wire("plant.AOUT", analog(k))], ask: "turn on the LED when the soil is dry" },
  "buzzer-active": { steps: (k) => [add("buzzer-active", "buzzer"), wire("buzzer.P", `@${k.pins.buzzer}`), wire("buzzer.N", "GND")], ask: "beep every second" },
  "buzzer-passive": { steps: (k) => [add("buzzer-passive", "buzzer"), wire("buzzer.P", `@${k.pins.buzzer}`), wire("buzzer.N", "GND")], ask: "beep every second" },
  "rgb-led": { steps: (k) => { const pins = THREE[k.board.chip]; return [add("rgb-led", "rgb"), ...["R", "G", "B"].flatMap((leg, i): Step[] => [{ add: "resistor", as: `r${leg}`, props: { ohms: 220 }, leg: "2", at: `rgb.${leg}` }, wire(`r${leg}.1`, `@${pins[i]}`)]), wire("rgb.COM", "GND")]; }, ask: "make the RGB LED purple" },
  servo: { steps: (k) => [stand("servo", "arm", 11, -2), ...power("arm", "5V"), wire("arm.SIG", `@${k.pins.dimmed}`)], ask: "sweep the servo" },
  "dc-motor": spin, l298n: spin,
  dht: { steps: (k) => [add("dht", "climate"), ...power("climate"), wire("climate.DATA", `@${k.pins.button}`)], ask: "print the temperature" },
  pir: { steps: (k) => [add("pir", "motion"), ...power("motion", "5V"), wire("motion.OUT", `@${k.pins.button}`), ...lamp(`@${k.pins.led}`)], ask: "turn on the LED when something moves" },
  mpu6050: { steps: (k) => [add("mpu6050", "tilt"), ...i2c(k, "tilt")], ask: "print the tilt" },
  oled: { steps: (k) => [add("oled", "screen"), ...i2c(k, "screen")], ask: "write \"Hello\" on the screen" },
  "lcd-i2c": { steps: (k) => [stand("lcd-i2c", "screen", 32, 21), ...i2c(k, "screen", "5V")], ask: "write \"Hello\" on the screen" },
  "lcd-1602": { steps: () => [
    add("lcd-1602", "screen"), wire("screen.VSS", "GND"), wire("screen.VDD", "5V"), wire("screen.V0", "GND"), wire("screen.RW", "GND"), wire("screen.K", "GND"),
    { add: "resistor", as: "light", props: { ohms: 220 }, leg: "2", at: "screen.A" }, wire("light.1", "5V"),
    ...Object.entries({ RS: "D12", E: "D11", D4: "D5", D5: "D4", D6: "D3", D7: "D2" }).map(([leg, pin]) => wire(`screen.${leg}`, `@${pin}`)),
  ], ask: "write \"Hello\" on the screen" },
};
/** Parts shown best by the end of a Guided Lab, which already works on every board. */
const LABS: Record<string, string> = { [UNO]: "blink", [NANO]: "blink", [PICO]: "blink", [ESP]: "blink", [PI]: "blink", led: "blink", pushbutton: "button", potentiometer: "knob", mcp3008: "knob", "hc-sr04": "parking" };
/** Finished templates, for parts with too many wires or only one board that suits them. */
const FINISHED: Record<string, string> = { "seven-segment": "Digit counter", "touch-pad": "Touch lamp" };

const NO_CODE = { cpp: "// This circuit needs no code.\nvoid setup() {\n}\n\nvoid loop() {\n}\n", python: "# This circuit needs no code.\n" };
const withCode = (doc: ProjectDoc, content: string): ProjectDoc => ({ ...doc, files: [{ ...doc.files[0], content }] });

/** A small finished circuit that shows what this part does, on the student's board if the part can work there. */
export function example(type: string, board: string, language?: Language): ProjectDoc {
  const on = exampleBoard(type, board) ?? UNO, langs = boardSpec(on)!.languages, lang = language && langs.includes(language) ? language : langs[0];
  if (FINISHED[type]) return speak(TEMPLATES.find((t) => t.name === FINISHED[type])!.doc(), lang);
  if (LABS[type]) {
    const { lab: _lab, ...d } = build(labDoc(LABS[type], on, lang)), last = stepsOf({ ...d, lab: { id: LABS[type], done: [] } }).at(-1)!;
    return withCode(d, last.code!);
  }
  const r = RECIPES[type], base = speak(newProjectDoc(on), lang);
  let doc: ProjectDoc | null = null;
  // Some circuits don't fit next to a board on the small breadboard.
  for (const bb of r.breadboard ? [r.breadboard] : ["breadboard-half", "breadboard-full"]) if (!doc) doc = lay(r, base, bb, exampleBoard(type, board) === null);
  if (!doc) throw new Error(`No room for the ${type} example`);
  if (!r.ask) return withCode(doc, NO_CODE[lang]);
  const { sketch, say } = respond(r.ask, doc, { past: [] });
  if (!sketch) throw new Error(`${type} on ${on}: ${say}`);
  return withCode(doc, sketch.code.replace(/^(\/\/|#) Written by the Lab TA\.\n/, ""));
}
/** Follows a recipe's steps. Null when something doesn't fit. */
function lay(r: Recipe, base: ProjectDoc, breadboard: string, alone: boolean): ProjectDoc | null {
  const own = boardPart(base)!, ids = new Map<string, string>(), parts = base.parts.filter((p) => !alone || p !== own).map((p) => (defOf(p.type).isBreadboard ? { ...p, type: breadboard } : p));
  let doc: ProjectDoc = { ...base, parts, wires: [] };
  const steps = r.steps(kitOf(base)), plugged = defOf(own.type).pluggable, edge = plugged && !alone ? parts.find((p) => p !== own)!.y : 0;
  // Nothing plugs in, so the breadboard would only be in the way.
  if (!plugged && !steps.some((s) => "add" in s && defOf(s.add).pluggable)) doc = { ...doc, parts: doc.parts.filter((p) => p === own) };
  const { rails } = boardSpec(own.type)!;
  const ref = (s: string): PinRef => {
    const rail = { V: rails.signal, "5V": rails.five, GND: "GND1" }[s];
    if (rail || s[0] === "@") return { part: own.id, pin: rail ?? s.slice(1) };
    const [key, pin] = s.split("."); return { part: ids.get(key)!, pin };
  };
  for (const s of steps) {
    if ("wire" in s) { doc = link(doc, [ref(s.wire), ref(s.to)]) ?? doc; continue; }
    const def = defOf(s.add), props = { ...def.defaults, ...s.props };
    let next: ProjectDoc | null;
    if (def.pluggable) { const at = s.at && ref(s.at); next = put(doc, { place: s.add, props, ...(at && { at: { leg: s.leg!, net: buildNetlist(doc).netOf(at.part, at.pin) } }) }); }
    else next = { ...doc, parts: [...doc.parts, { id: s.as, type: s.add, ...(s.spot ? { x: s.spot[0], y: s.spot[1] + edge } : freeSpot(doc, s.add)), rotation: 0, props }] };
    if (!next) return null;
    ids.set(s.as, next.parts.at(-1)!.id); doc = next;
  }
  return doc;
}
