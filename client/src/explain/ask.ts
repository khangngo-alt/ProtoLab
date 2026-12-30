import type { ProjectDoc } from "@protolab/shared";
import { boardPart, boardSpec, defOf, PARTS } from "../parts/registry";
import { PAGES } from "./pages";
import { wiringFor } from "./wiring";

/** Other things people call a part. When one name fits several parts, the one on the bench wins, then the first. */
const NAMES: Record<string, string[]> = {
  uno: ["arduino-uno"], arduino: ["arduino-uno", "arduino-nano"], nano: ["arduino-nano"], pico: ["raspberry-pi-pico"], esp32: ["esp32-devkit"], esp: ["esp32-devkit"], pi: ["raspberry-pi-4", "raspberry-pi-pico"], "raspberry pi": ["raspberry-pi-4", "raspberry-pi-pico"],
  battery: ["battery-9v", "battery-aa"], "aa battery": ["battery-aa"], "aa batteries": ["battery-aa"], "voltage regulator": ["buck"], "step down converter": ["buck"], transistor: ["npn"], "npn transistor": ["npn"], remote: ["ir-receiver"], "remote control": ["ir-receiver"], infrared: ["ir-receiver"], stepper: ["stepper"], uln2003: ["uln2003"], "9v": ["battery-9v"], "power supply": ["bench-supply"], "bench supply": ["bench-supply"], breadboard: ["breadboard-half", "breadboard-full"], cap: ["capacitor"], button: ["pushbutton"], "push button": ["pushbutton"], "touch sensor": ["touch-pad"], switch: ["slide-switch"],
  pot: ["potentiometer"], dial: ["potentiometer"], ldr: ["ldr"], photoresistor: ["ldr"], "moisture sensor": ["soil"], "soil sensor": ["soil"], "plant sensor": ["soil"], adc: ["mcp3008"], ultrasonic: ["hc-sr04"], "ultrasonic sensor": ["hc-sr04"], "hcsr04": ["hc-sr04"], sonar: ["hc-sr04"], dht11: ["dht"], dht22: ["dht"], "humidity sensor": ["dht"], accelerometer: ["mpu6050"], gyroscope: ["mpu6050"],
  "light emitting diode": ["led"], rgb: ["rgb-led"], "7 segment": ["seven-segment"], "seven segment": ["seven-segment"], "seven segment display": ["seven-segment"], speaker: ["buzzer-passive"], "motor driver": ["l298n"], driver: ["l298n"], "h bridge": ["l298n"], motor: ["dc-motor"], lcd: ["lcd-i2c", "lcd-1602"], "lcd display": ["lcd-i2c", "lcd-1602"], "oled display": ["oled"], screen: ["lcd-i2c", "lcd-1602", "oled"],
};
const plain = (s: string) => s.toLowerCase().replace(/['\u2019]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const known = new Map(Object.entries(NAMES));
for (const p of PARTS) for (const n of [p.name, p.name.replace(/ *\(.*/, ""), /\((.*)\)/.exec(p.name)?.[1] ?? "", p.spoken ?? "", p.type]) {
  const key = plain(n), has = known.get(key) ?? [];
  // "I2C" and "16 pins" say which kind of screen it is, and are no name by themselves.
  if (key && !["i2c", "16 pins"].includes(key) && !has.includes(p.type)) known.set(key, [...has, p.type]);
}
const A = "(?:(?:a|an|the|my|this|some) )?", END = "(?: (?:please|for|to|do|does|work|works|mean|means|used|used for|up|here|in|on|with|board|properly|correctly))*";
const WHAT = [new RegExp(`^(?:whats|what is|what are|what does|what do|explain|describe|tell me about|how does|how do) ${A}(.+?)${END}$`)];
const WIRE = [new RegExp(`^(?:how (?:do|can|should|would) (?:i|you|we)|how to|show me how to|help me) (?:wire|connect|hook|use|add|plug)(?: up| in)? ${A}(.+?)${END}$`), new RegExp(`^where (?:do|does|should) ${A}(.+?) (?:go|connect)$`)];

/** The part a question is about, if it asks what one is or how to wire it. */
export function askedAbout(text: string, doc: Pick<ProjectDoc, "parts">): { type: string; how: "what" | "wire" } | null {
  const t = plain(text);
  for (const [how, list] of [["wire", WIRE], ["what", WHAT]] as const) for (const re of list) {
    const name = re.exec(t)?.[1]; if (!name) continue;
    const types = known.get(name) ?? known.get(name.replace(/s$/, "")) ?? [], type = types.find((x) => doc.parts.some((p) => p.type === x)) ?? types[0];
    if (type) return { type, how };
  }
  return null;
}
/** A short answer, for people who asked in the Terminal. The page has the rest. */
export function shortAnswer({ type, how }: { type: string; how: "what" | "wire" }, doc: ProjectDoc): string {
  const { name } = defOf(type);
  if (how === "what") return `${name}: ${PAGES[type].use}`;
  const board = boardPart(doc)?.type ?? "arduino-uno", { rows, note } = wiringFor(type, board, doc.files[0].language);
  return `${boardSpec(type) ? `${name}, to start with` : `${name} on ${/^(A|E)/.test(defOf(board).name) ? "an" : "a"} ${defOf(board).name}`}:\n${rows.map((r) => `  ${r.leg}: ${r.to}`).join("\n")}${note ? `\n${note}` : ""}`;
}
