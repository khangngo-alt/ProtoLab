import type { Kit } from "../labs/boards";
import type { Lab, Step } from "../labs/labs";
import { groupsOf, ideaOf, NOTICES, sentence, titleOf, type Idea } from "./ideas";

/** What to do on a running bench to see a plan work. */
const TRY: Record<string, string> = {
  light: "Drag the slider above the light sensor.", soil: "Drag the slider above the plant.", climate: "Drag the temperature slider above the sensor. It only measures every 2 seconds.", sonar: "Drag the box in front of the distance sensor.",
  pir: "Wait a few seconds for the sensor to warm up, then click the hand beside it.", tilt: "Drag the sliders above the tilt sensor.", button: "Hold the button down.", pad: "Hold the touch pad.", knob: "Turn the knob.",
};
const lower = (s: string) => s[0].toLowerCase() + s.slice(1);
const LINES: Record<Kit["style"], string> = {
  arduino: "setup runs once and gets the pins ready. loop repeats: it reads the sensor, then decides what to do.",
  micropython: "The lines at the top get the pins ready. while True repeats: it reads the sensor, then decides what to do.",
  gpiozero: "The lines at the top name each part and its pin. while True repeats: it reads the sensor, then decides what to do.",
};
/** A plan's steps, in the shape of a Guided Lab. Everything that checks and draws labs works on plans too. */
export function planLab(id: string | undefined): Lab | undefined {
  const idea = ideaOf(id);
  return idea ? { id: id!, plan: true, name: titleOf(idea), idea: sentence(idea), about: sentence(idea), intro: () => `${sentence(idea)} Build it one step at a time, in any order you like. Each step ticks itself when your circuit is right.`, steps: (k) => stepsFor(idea, k), learned: learned(idea), next: next(idea) } : undefined;
}
function stepsFor(idea: Idea, k: Kit): Step[] {
  const groups = groupsOf(idea, k), items = groups.flatMap((g) => g.items);
  return [
    ...groups.map((g): Step => ({ id: g.id, title: g.title, how: g.how, why: g.why, hints: g.hints, part: g.part, goal: { on: "group", idea, device: g.device, items: g.items, all: items } })),
    {
      id: "code", title: "Give it its code", goal: { run: "plan", idea }, how: `Add the finished program below, then press Run. ${TRY[NOTICES[idea.notice].device]}`, why: `${LINES[k.style]} You can also write your own. Anything that does the job counts.`,
      hints: [`To write it yourself, start with one half: read the sensor and print what it says. Then add the other half with if and else${idea.does === "screen" || idea.notice === "knob" ? ", or use the number directly" : ""}.`, `You can also ask in the Terminal, in your own words. Try "${ask(idea)}".`],
      code: k.style === "arduino" ? "// Finish the wiring first." : "# Finish the wiring first.",
    },
  ];
}
/** The same thing in words the Terminal knows. */
export function ask({ notice, does }: Idea): string {
  if (does === "screen") return { temperature: "show the temperature on the screen", distance: "show the distance on the screen", light: "show the light level on the screen", moisture: "show the soil moisture on the screen", angle: "show the tilt on the screen" }[notice as "angle"];
  if (notice === "knob") return { light: "dim the LED with the knob", fan: "set the motor speed with the knob", arm: "turn the servo with the knob" }[does as "arm"];
  const act = { light: "turn on the LED", buzz: "beep", both: "turn on the LED and beep", fan: "turn on the fan", arm: "move the servo" }[does];
  return `${act} ${{ dark: "when it's dark", bright: "when it's bright", dry: "when the soil is dry", hot: "when it's hot", cold: "when it's cold", near: "when something is close", moved: "when something moves", tilted: "when it's tilted", pressed: "when I press the button", touched: "when I touch the pad" }[notice as "dark"]}`;
}
const SENSES: Record<string, string> = {
  light: "A light sensor and a fixed resistor share a voltage, and the pin reads how it's split.", soil: "The soil sensor's voltage drops as the soil gets wetter.", climate: "A temperature sensor sends its answer as a number, over one wire.", sonar: "A distance sensor times how long an echo takes to come back.",
  pir: "A motion sensor's pin goes HIGH when something warm moves.", tilt: "A tilt sensor feels gravity, and sends its numbers over I2C.", button: "A button joins a pin to GND, and code can notice that.", pad: "Some pins of an ESP32 can feel a finger on a piece of metal.", knob: "A knob gives any voltage in between, so code gets a whole range of numbers.",
};
const learned = ({ notice, does }: Idea) => [SENSES[NOTICES[notice].device], { light: "A pin can switch an LED, with a resistor to limit the current.", buzz: "A buzzer sounds when a pin switches it hundreds of times a second.", both: "One decision in the code can switch several things at once.", fan: "A motor gets its power from a battery, and the driver does the switching.", arm: "A servo goes to the angle it's told, and needs 5V for its motor.", screen: "A screen has to be sent the new number each time it changes." }[does], "Measure, decide, act: most smart devices work this way."];
const next = ({ notice, does }: Idea) => (does === "screen" ? "Add an LED, and ask the Terminal to switch it on when the reading gets too high or too low." : notice === "knob" ? "Swap the knob's two outer wires, and see which way is up now." : ["dark", "bright", "dry", "hot", "cold", "near"].includes(notice) ? `Find LIMIT in the code and change it, so it reacts sooner or later.${does === "light" ? " Then add a buzzer." : ""}` : `Turn it around: make it stop ${lower(NOTICES[notice].when)}.`);
