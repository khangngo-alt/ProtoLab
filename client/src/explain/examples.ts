import type { ProjectDoc } from "@protolab/shared";
import { TEMPLATES } from "../lib/templates";
import { newProjectDoc, speak } from "../lib/starter";
import { kitOf, type Kit } from "../labs/boards";
import { stepsOf } from "../labs/labs";
import { build, labDoc } from "../labs/start";
import { boardSpec } from "../parts/registry";
import { add, analog, chip, i2c, lamp, lay, power, stand, wire, type Item } from "../planner/recipe";
import type { Language } from "../parts/types";
import { respond } from "../ta/chat/respond";
import { exampleBoard } from "./pages";
import { FOUR, THREE } from "./wiring";

const UNO = "arduino-uno", NANO = "arduino-nano", PICO = "raspberry-pi-pico", ESP = "esp32-devkit", PI = "raspberry-pi-4";
interface Recipe {
  steps(k: Kit): Item[];
  /** What the Terminal is asked to write. Without it, the circuit runs with no code. */
  ask?: string;
  breadboard?: string;
}
const lightUp: Recipe = { steps: () => lamp("V") };
const drive = (k: Kit): Item[] => [
  stand("l298n", "driver", 4, -19), stand("dc-motor", "motor", -5, -19), stand("battery-9v", "battery", -6, -12),
  wire("motor.1", "driver.OUT1"), wire("motor.2", "driver.OUT2"), wire("battery.+", "driver.12V"), wire("battery.-", "driver.GND"), wire("driver.GND", "GND"), wire("driver.IN1", `@${k.pins.trig}`), wire("driver.IN2", `@${k.pins.echo}`),
];
const spin: Recipe = { steps: drive, ask: "spin the motor" };

const step: Recipe = { steps: (k) => [
  stand("uln2003", "driver", 0, -16), stand("stepper", "motor", 21, -8),
  ...[1, 2, 3, 4].map((n) => wire(`motor.${n}`, `driver.OUT${n}`)), wire("motor.5", "driver.COM"), wire("driver.+", "5V"), wire("driver.-", "GND"), ...FOUR[k.board.chip].map((p, i) => wire(`driver.IN${i + 1}`, `@${p}`)),
], ask: "turn the stepper motor" };

const RECIPES: Record<string, Recipe> = {
  resistor: { steps: () => [...lamp("V", "bright", "red", 220), ...lamp("V", "dim", "red", 1000)] },
  capacitor: { steps: () => [add("pushbutton", "button"), ...lamp("button.2a", "led", "red", 1000), add("capacitor", "cap", { uf: 2200, kind: "electrolytic", volts: 16 }), wire("button.1a", "V"), wire("cap.P", "ledR.1"), wire("cap.N", "GND")] },
  "breadboard-half": lightUp, "breadboard-full": { ...lightUp, breadboard: "breadboard-full" },
  "battery-9v": { steps: () => [add("battery-9v", "battery"), ...lamp("battery.+", "led", "red", 470, "battery.-")] },
  "bench-supply": { steps: () => [add("bench-supply", "supply", { volts: 5, amps: 0.1 }), ...lamp("supply.+", "led", "red", 220, "supply.-")] },
  "battery-aa": { steps: () => [add("battery-aa", "battery", { cells: "4" }), ...lamp("battery.+", "led", "red", 330, "battery.-")] },
  buck: { steps: () => [stand("battery-9v", "battery", -12, -24), stand("buck", "converter", -3, -38), wire("battery.+", "converter.IN+"), wire("battery.-", "converter.IN-"), ...lamp("converter.OUT+", "led", "red", 220, "converter.OUT-")] },
  npn: { steps: (k) => [add("npn", "switch"), { add: "resistor", as: "base", props: { ohms: k.low ? 470 : 1000 }, leg: "2", at: "switch.B" }, stand("dc-motor", "motor", 38, -14), stand("battery-aa", "battery", 50, -12, { cells: "4" }), wire("base.1", `@${k.pins.trig}`), wire("switch.E", "GND"), wire("battery.+", "motor.1"), wire("motor.2", "switch.C"), wire("battery.-", "GND")], ask: "spin the motor" },
  stepper: step, uln2003: step,
  "ir-receiver": { steps: (k) => [add("ir-receiver", "remote"), ...power("remote"), wire("remote.OUT", `@${k.pins.button}`), ...lamp(`@${k.pins.led}`)], ask: "turn on the LED with the remote" },
  "slide-switch": { steps: (k) => [...lamp(`@${k.pins.led}`), add("slide-switch", "switch"), wire("switch.1", "GND"), wire("switch.2", "V"), wire("switch.C", `@${k.pins.button}`)], ask: "turn on the LED when the switch is on" },
  ldr: { steps: (k) => [...lamp(`@${k.pins.led}`), ...chip(k), add("ldr", "light"), { add: "resistor", as: "partner", props: { ohms: 10_000 }, leg: "1", at: "light.2" }, wire("light.1", "V"), wire("partner.2", "GND"), wire("light.2", analog(k))], ask: "turn on the LED when it's dark" },
  soil: { steps: (k) => [...lamp(`@${k.pins.led}`), ...chip(k), add("soil", "plant"), ...power("plant"), wire("plant.AOUT", analog(k))], ask: "turn on the LED when the soil is dry" },
  "buzzer-active": { steps: (k) => [add("buzzer-active", "buzzer"), wire("buzzer.P", `@${k.pins.buzzer}`), wire("buzzer.N", "GND")], ask: "beep every second" },
  "buzzer-passive": { steps: (k) => [add("buzzer-passive", "buzzer"), wire("buzzer.P", `@${k.pins.buzzer}`), wire("buzzer.N", "GND")], ask: "beep every second" },
  "rgb-led": { steps: (k) => { const pins = THREE[k.board.chip]; return [add("rgb-led", "rgb"), ...["R", "G", "B"].flatMap((leg, i): Item[] => [{ add: "resistor", as: `r${leg}`, props: { ohms: 220 }, leg: "2", at: `rgb.${leg}` }, wire(`r${leg}.1`, `@${pins[i]}`)]), wire("rgb.COM", "GND")]; }, ask: "make the RGB LED purple" },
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
  for (const bb of r.breadboard ? [r.breadboard] : ["breadboard-half", "breadboard-full"]) if (!doc) doc = lay(r.steps(kitOf(base)), base, bb, exampleBoard(type, board) === null);
  if (!doc) throw new Error(`No room for the ${type} example`);
  if (!r.ask) return withCode(doc, NO_CODE[lang]);
  const { sketch, say } = respond(r.ask, doc, { past: [] });
  if (!sketch) throw new Error(`${type} on ${on}: ${say}`);
  return withCode(doc, sketch.code.replace(/^(\/\/|#) Written by the Lab TA\.\n/, ""));
}
