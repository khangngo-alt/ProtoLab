import type { ProjectDoc } from "@protolab/shared";
import { pinLabel } from "../circuit/board";
import type { Rig } from "../circuit/hardware";
import { kitOf, type Kit } from "../labs/boards";
import { newProjectDoc, speak } from "../lib/starter";
import { boardSpec, defOf } from "../parts/registry";
import type { Board, Language } from "../parts/types";
import type { Event, Job } from "../ta/chat/plan";
import { add, analog, chip, i2c, lamp, power, stand, wire, type Added, type Item, type PinJob } from "./recipe";

/** What a project notices, and what it does about it. Every plan is one of each. */
export type Notice = Exclude<Event, "wet"> | "temperature" | "distance" | "light" | "moisture" | "angle" | "knob";
export type Does = "light" | "buzz" | "both" | "fan" | "arm" | "screen";
export interface Idea { notice: Notice; does: Does }

const ACTS: Does[] = ["light", "buzz", "both", "fan", "arm"];
interface NoticeInfo { group: "Something happens" | "A reading" | "You turn something"; label: string; /** Opens the sentence. */ when: string; /** "Light when it gets dark" */ title: string; does: Does[]; device: Device; only?: Board["chip"] }
export type Device = "light" | "soil" | "climate" | "sonar" | "pir" | "tilt" | "button" | "pad" | "knob" | "chip" | "lamp" | "buzzer" | "fan" | "arm" | "screen";
const event = (label: string, when: string, device: Device, only?: Board["chip"]): NoticeInfo => ({ group: "Something happens", label, when, title: when.replace(/^When|^While/, (w) => w.toLowerCase()), does: ACTS, device, ...(only && { only }) });
const reading = (label: string, device: Device): NoticeInfo => ({ group: "A reading", label, when: `the ${label.toLowerCase()}`, title: label, does: ["screen"], device });
export const NOTICES: Record<Notice, NoticeInfo> = {
  dark: event("It gets dark", "When it gets dark", "light"), bright: event("It gets bright", "When it gets bright", "light"), dry: event("Soil gets dry", "When the soil is dry", "soil"),
  hot: event("It gets hot", "When it gets hot", "climate"), cold: event("It gets cold", "When it gets cold", "climate"), near: event("Something comes close", "When something comes close", "sonar"), moved: event("Something moves", "When something moves", "pir"),
  tilted: event("It's tilted", "When it's tilted", "tilt"), pressed: event("A button is pressed", "While you press the button", "button"), touched: event("A pad is touched", "While you touch the pad", "pad", "esp32"),
  temperature: reading("Temperature", "climate"), distance: reading("Distance", "sonar"), light: reading("Light level", "light"), moisture: reading("Soil moisture", "soil"), angle: reading("Tilt", "tilt"),
  knob: { group: "You turn something", label: "A knob", when: "A knob", title: "Knob", does: ["light", "fan", "arm"], device: "knob" },
};
const DOES: Record<Does, { label: string; then: string; title: string; knob?: [label: string, then: string, title: string] }> = {
  light: { label: "Light an LED", then: "the light comes on", title: "Light", knob: ["Set how bright a light is", "sets how bright the light is", "Knob for a light"] },
  buzz: { label: "Sound a buzzer", then: "a buzzer sounds", title: "Buzzer" }, both: { label: "Light and buzzer together", then: "a light comes on and a buzzer sounds", title: "Light and buzzer" },
  fan: { label: "Spin a fan", then: "a fan spins", title: "Fan", knob: ["Set how fast a fan spins", "sets how fast the fan spins", "Knob for a fan"] },
  arm: { label: "Move a servo arm", then: "a servo arm swings over", title: "Servo arm", knob: ["Turn a servo arm", "sets where the servo arm points", "Knob for a servo arm"] },
  screen: { label: "Show it on a screen", then: "", title: "" },
};
export const doesLabel = (does: Does, notice: Notice) => (notice === "knob" && DOES[does].knob?.[0]) || DOES[does].label;
export const sentence = ({ notice, does }: Idea) => { const n = NOTICES[notice]; return does === "screen" ? `A screen shows ${n.when}.` : notice === "knob" ? `A knob ${DOES[does].knob![1]}.` : `${n.when}, ${DOES[does].then}.`; };
export const titleOf = ({ notice, does }: Idea) => { const n = NOTICES[notice]; return does === "screen" ? `${n.title} on a screen` : notice === "knob" ? DOES[does].knob![2] : `${DOES[does].title} ${n.title}`; };

const chipOf = (board: string) => defOf(board).board!.chip;
export const noticesOn = (board: string) => (Object.keys(NOTICES) as Notice[]).filter((n) => !NOTICES[n].only || NOTICES[n].only === chipOf(board));
/** Every plan this board can carry out. */
export const ideasOn = (board: string): Idea[] => noticesOn(board).flatMap((notice) => NOTICES[notice].does.map((does) => ({ notice, does })));
/** The nearest idea this board can do. Null when nothing it notices is close. */
export const fitTo = (idea: Idea, board: string): Idea => {
  const notice = noticesOn(board).includes(idea.notice) ? idea.notice : "pressed", { does } = NOTICES[notice];
  return { notice, does: does.includes(idea.does) ? idea.does : does[0] };
};

export const planId = ({ notice, does }: Idea) => `plan-${notice}-${does}`;
export function ideaOf(id: string | undefined): Idea | null {
  const [, notice, does] = /^plan-(\w+)-(\w+)$/.exec(id ?? "") ?? [];
  return notice && Object.hasOwn(NOTICES, notice) && NOTICES[notice as Notice].does.includes(does as Does) ? { notice: notice as Notice, does: does as Does } : null;
}

// ---- how each half is built ----

interface Pins { led: string; buzzer: string; signal: string; analog: string; trig: string; echo: string; servo: string; in1: string; in2: string; speed: string; touch: string }
/** Pins that never get in each other's way, whichever two halves are put together. */
const AVR: Pins = { led: "D9", buzzer: "D8", signal: "D2", analog: "A0", trig: "D12", echo: "D11", servo: "D6", in1: "D7", in2: "D4", speed: "D5", touch: "" };
const PINS: Record<Board["chip"], Pins> = {
  avr: AVR,
  rp2040: { led: "GP15", buzzer: "GP14", signal: "GP13", analog: "GP26", trig: "GP17", echo: "GP16", servo: "GP18", in1: "GP19", in2: "GP20", speed: "GP21", touch: "" },
  esp32: { led: "GPIO23", buzzer: "GPIO25", signal: "GPIO27", analog: "GPIO34", trig: "GPIO26", echo: "GPIO27", servo: "GPIO13", in1: "GPIO32", in2: "GPIO33", speed: "GPIO14", touch: "GPIO4" },
  bcm2711: { led: "GPIO17", buzzer: "GPIO12", signal: "GPIO25", analog: "CH0", trig: "GPIO23", echo: "GPIO24", servo: "GPIO18", in1: "GPIO5", in2: "GPIO6", speed: "", touch: "" },
};
/** One step's worth of a circuit. */
export interface Group { id: string; device: Device; title: string; how: string; why: string; hints: [string, string]; items: Item[]; /** The part it is about, for its page. */ part: string }

const JOIN = "Two legs connect when they share a numbered row on the same side of the gap.";
const pair = (device: Device, part: string, one: Omit<Group, "device" | "part">, ...rest: Omit<Group, "device" | "part">[]): Group[] => [one, ...rest].map((g) => ({ ...g, device, part }));

const ANALOG_CHIP = (k: Kit): Group[] => {
  if (!k.chip) return [];
  const all = chip(k);
  return pair("chip", "mcp3008",
    { id: "chip", title: "Add the analog chip", items: all.slice(0, 1), how: "Place an MCP3008 across the gap in the middle of the breadboard.", why: "A Raspberry Pi's pins can't measure a voltage. This chip can, and sends the answer to the Pi as a number.", hints: ["You'll find Analog chip (MCP3008) under Inputs.", "Its upper legs go in row e and its lower legs in row f. It needs eight free rows side by side."] },
    { id: "chipPower", title: "Power the chip", items: all.slice(1, 5), how: "Join VDD and VREF to 3.3V, and both AGND and DGND to GND.", why: "VDD runs the chip. VREF tells it which voltage counts as the top of the scale.", hints: ["Hover each leg to see its name. The notch marks the end with VDD and CH0.", "Use 3.3V and not 5V, because the Pi's pins can't take 5V."] },
    { id: "chipData", title: "Connect its four data wires", items: all.slice(5), how: "Join CLK to GPIO11, DOUT to GPIO9, DIN to GPIO10 and CS to GPIO8.", why: "These four pins speak SPI, the chip's language.", hints: ["The four data legs sit side by side, between AGND and DGND.", "In order from AGND: CLK to GPIO11, DOUT to GPIO9, DIN to GPIO10, CS to GPIO8."] });
};
function sensing(notice: Notice, k: Kit): Group[] {
  const p = PINS[k.board.chip], { v, say } = k, five = pinLabel(k.board.rails.five), reads = k.chip ? "the chip's CH0 leg" : say(p.analog), at = analog(k, p.analog), measured = k.chip ? "CH0 is the first of the chip's eight inputs." : `${say(p.analog)} is an analog pin, one that can measure a voltage.`;
  const io: PinJob = "io", plug = (name: string) => `You'll find ${name} under Inputs in the parts list.`;
  switch (NOTICES[notice].device) {
    case "light": return [...ANALOG_CHIP(k), ...pair("light", "ldr",
      { id: "light", title: "Add the light sensor", items: [add("ldr", "light"), { add: "resistor", as: "partner", props: { ohms: 10_000 }, leg: "1", at: "light.2" }], how: "Place a light sensor on the breadboard. Then add a 10 kΩ resistor so that one of its ends shares a row with one of the sensor's legs.", why: "The sensor's resistance falls as light gets brighter. Paired with a fixed resistor, that turns into a changing voltage.", hints: [plug("Light sensor"), `A new resistor is 220 Ω. Click it and type 10k. ${JOIN}`] },
      { id: "lightWires", title: "Wire the light sensor", items: [wire("light.1", "V"), wire("partner.2", "GND"), wire("light.2", at, "analog")], how: `Join the sensor's free leg to ${v}, and the resistor's free end to GND. Take the row they share to ${reads}.`, why: `The two share the voltage between them, and the pin reads the point in the middle. ${measured}`, hints: ["You need three wires.", `The row where the sensor meets the resistor goes to ${reads}. The outer two ends go to ${v} and GND.`] })];
    case "soil": return [...ANALOG_CHIP(k), ...pair("soil", "soil",
      { id: "soil", title: "Add the soil sensor", items: [add("soil", "plant")], how: "Place a soil moisture sensor on the breadboard, with its three legs in three different rows.", why: "Its blade feels how much water is in the soil around it.", hints: [plug("Soil moisture sensor"), "Any three empty rows next to each other will do. Row b leaves room for the pot."] },
      { id: "soilWires", title: "Wire the soil sensor", items: [...power("plant"), wire("plant.AOUT", at, "analog")], how: `Join VCC to ${v}, GND to GND, and Aout to ${reads}.`, why: `Aout is a voltage that drops as the soil gets wetter. ${measured}`, hints: ["Hover a leg to see its name. From the left they are GND, VCC and Aout.", `Three wires: GND to GND, VCC to ${v}, Aout to ${reads}.`] })];
    case "knob": return [...ANALOG_CHIP(k), ...pair("knob", "potentiometer",
      { id: "knob", title: "Add a knob", items: [add("potentiometer", "knob")], how: "Place a potentiometer on the breadboard, with its three legs in three different rows.", why: "Inside is one long resistor, with a contact that slides along it as you turn.", hints: [plug("Potentiometer"), "Any three empty rows next to each other will do."] },
      { id: "knobWires", title: "Wire the knob", items: [wire("knob.1", "GND"), wire("knob.2", "V"), wire("knob.W", at, "analog")], how: `Join one outer leg to GND, the other to ${v}, and the middle leg to ${reads}.`, why: `The middle leg gives anything from 0 to ${v}, depending on where the knob points. ${measured}`, hints: [`The outer legs are the first and the last of the three. Which one gets ${v} only decides which way is up.`, `Three wires: first leg to GND, middle leg to ${reads}, last leg to ${v}.`] })];
    case "climate": return pair("climate", "dht",
      { id: "climate", title: "Add the temperature sensor", items: [add("dht", "climate")], how: "Place a temperature sensor on the breadboard, with its legs in different rows.", why: "It measures the air around it, and sends the answer as a number.", hints: [plug("Temperature and humidity sensor"), "Row b in the upper half leaves room for its body."] },
      { id: "climateWires", title: "Wire the temperature sensor", items: [...power("climate"), wire("climate.DATA", `@${p.signal}`, io)], how: `Join VCC to ${v}, GND to GND, and Data to ${say(p.signal)}.`, why: "One wire carries both the question and the answer.", hints: ["Hover a leg to see its name.", `Three wires: VCC to ${v}, Data to ${say(p.signal)}, GND to GND.`] });
    case "sonar": {
      const echo: Item[] = k.low ? [{ add: "resistor", as: "down", props: { ohms: 1000 }, leg: "1", at: "eye.ECHO" }, { add: "resistor", as: "ground", props: { ohms: 2000 }, leg: "1", at: "down.2" }, wire("down.2", `@${p.echo}`, io), wire("ground.2", "GND")] : [wire("eye.ECHO", `@${p.echo}`, io)];
      return pair("sonar", "hc-sr04",
        { id: "sonar", title: "Add the distance sensor", items: [add("hc-sr04", "eye")], how: "Place a distance sensor on the upper half of the breadboard, with its four legs in four different rows.", why: "It sends out a click too high to hear and waits for the echo, like a bat.", hints: [plug("Distance sensor (HC-SR04)"), "Put its legs in row b. Its body sticks up over the edge, which is fine."] },
        { id: "sonarWires", title: "Power it, and join Trig", items: [...power("eye", "5V"), wire("eye.TRIG", `@${p.trig}`, io)], how: `Join VCC to ${five}, GND to GND, and Trig to ${say(p.trig)}.`, why: k.low ? "This sensor needs 5V to work, even though your board's own pins use 3.3V. A short pulse on Trig tells it to send a click." : "A short pulse on Trig tells the sensor to send a click.", hints: ["Hover a leg to see its name. From the left they are VCC, Trig, Echo and GND.", `Three wires: VCC to ${five}, Trig to ${say(p.trig)}, GND to GND.`] },
        k.low ? { id: "echo", title: "Bring Echo down to 3.3V", items: echo, how: `Join Echo to a 1 kΩ resistor. Take the other end of that resistor to ${say(p.echo)}, and also through a 2 kΩ resistor to GND.`, why: "Echo answers with 5V, which would damage the pin. The two resistors share those 5V, and the point between them sits at about 3.3V.", hints: ["A new resistor is 220 Ω. Click it and type 1k or 2k.", `The row where the two resistors meet goes to ${say(p.echo)}. The far end of the 2 kΩ one goes to GND.`] }
          : { id: "echo", title: `Join Echo to ${say(p.echo)}`, items: echo, how: `Run a wire from Echo to ${say(p.echo)}.`, why: "Echo goes HIGH until the sound comes back. The longer that takes, the farther away things are.", hints: ["Echo is the third leg from the left.", `Click an empty hole in Echo's row, then ${say(p.echo)}.`] });
    }
    case "pir": return pair("pir", "pir",
      { id: "motion", title: "Add the motion sensor", items: [add("pir", "motion")], how: "Place a motion sensor on the breadboard, with its three legs in three different rows.", why: "It sees warmth, and notices when something warm moves.", hints: [plug("Motion sensor (PIR)"), "Row b in the upper half leaves room for its body."] },
      { id: "motionWires", title: "Wire the motion sensor", items: [...power("motion", "5V"), wire("motion.OUT", `@${p.signal}`, io)], how: `Join VCC to ${five}, GND to GND, and Out to ${say(p.signal)}.`, why: k.low ? "It runs from 5V, but its signal is only 3.3V, so it's safe for your board." : "Out goes HIGH while it sees something move.", hints: ["Hover a leg to see its name.", `Three wires: VCC to ${five}, Out to ${say(p.signal)}, GND to GND.`] });
    case "tilt": { const [sda, scl] = k.board.i2c[0]; return pair("tilt", "mpu6050",
      { id: "tilt", title: "Add the tilt sensor", items: [add("mpu6050", "tilt")], how: "Place a tilt sensor on the breadboard, with each leg in its own row.", why: "It feels which way gravity pulls, so it knows how it's leaning.", hints: [plug("Tilt sensor (MPU6050)"), "Row b in the upper half leaves room for its body."] },
      { id: "tiltWires", title: "Wire the tilt sensor", items: i2c(k, "tilt"), how: `Join VCC to ${v}, GND to GND, SDA to ${say(sda)} and SCL to ${say(scl)}.`, why: "SDA and SCL are the two wires of I2C. They have to go to these two pins.", hints: ["Hover a leg to see its name.", `Four wires: VCC to ${v}, GND to GND, SCL to ${say(scl)}, SDA to ${say(sda)}.`] }); }
    case "button": return pair("button", "pushbutton",
      { id: "button", title: "Add a pushbutton", items: [add("pushbutton", "button")], how: "Place a pushbutton across the gap in the middle of the breadboard.", why: "The legs on each side of a button are always joined. Pressing joins the left side to the right side.", hints: [plug("Pushbutton"), "Two of its legs go in row e and two in row f, with the gap between them."] },
      { id: "buttonWires", title: "Wire the button", items: [wire("button.1a", `@${p.signal}`, io), wire("button.2a", "GND")], how: `Run a wire from one side of the button to ${say(p.signal)}, and from the other side to GND.`, why: "While you press, the button connects the pin to GND, and code can notice that.", hints: ["Use one left leg and one right leg. Two legs on the same side are always connected, pressed or not.", `Two wires: a left leg to ${say(p.signal)}, and a right leg to GND.`] });
    case "pad": if (!k.board.touch) return pair("pad", "touch-pad", { id: "pad", title: "Swap back to an ESP32", items: [add("touch-pad", "pad"), wire("pad.PAD", "@GPIO4", "touch")], how: "Only an ESP32 can feel a touch. Choose ESP32 DevKit in the parts list to swap the board.", why: "Its touch pins measure how much charge a piece of metal holds, and a finger changes that.", hints: ["Boards are at the top of the parts list.", "Or make a new plan with a button instead of a pad."] });
      return pair("pad", "touch-pad",
      { id: "pad", title: "Add a touch pad", items: [add("touch-pad", "pad")], how: "Place a touch pad on the breadboard.", why: "It's just a piece of metal. An ESP32 can feel a finger on it.", hints: [plug("Touch pad"), "It has a single leg, so any free row will do."] },
      { id: "padWires", title: `Join it to ${say(p.touch)}`, items: [wire("pad.PAD", `@${p.touch}`, "touch")], how: `Run a wire from the pad to ${say(p.touch)}.`, why: "Only some pins can feel a touch. This is one of them, and it needs no GND.", hints: ["It takes just one wire.", `Click an empty hole in the pad's row, then one in ${say(p.touch)}'s row.`] });
    default: return [];
  }
}
function acting(does: Does, k: Kit, knob: boolean): Group[] {
  const p = PINS[k.board.chip], { v, say } = k, five = pinLabel(k.board.rails.five), find = (name: string) => `You'll find ${name} under Outputs in the parts list.`;
  switch (does) {
    case "light": {
      const all = lamp(`@${p.led}`, "led", "yellow", 220, "GND", knob ? "pwm" : "io");
      return pair("lamp", "led",
        { id: "lamp", title: "Add an LED and its resistor", items: all.slice(0, 2), how: "Place an LED on the breadboard. Then add a 220 Ω resistor so that one of its ends shares a row with the LED's long leg.", why: "An LED can't limit its own current. Without the resistor it would burn out.", hints: [find("LED"), `The long leg is the left one. ${JOIN}`] },
        { id: "lampWires", title: "Wire the LED", items: all.slice(2), how: `Join the resistor's free end to ${say(p.led)}, and the LED's short leg to GND.`, why: knob ? `${say(p.led)} can switch very fast, which is how a pin dims an LED. That's called PWM.` : `${say(p.led)} is a switch that code controls. The current goes out of the pin, through both parts, and back at GND.`, hints: ["You need two wires.", `One from ${say(p.led)} to the resistor's free end, and one from the row of the LED's short leg to GND.`] });
    }
    case "buzz": return pair("buzzer", "buzzer-passive",
      { id: "buzzer", title: "Add a buzzer", items: [add("buzzer-passive", "buzzer")], how: "Place a passive buzzer on the breadboard, with its legs in two different rows.", why: "It's a disc that moves when the voltage changes. Switch it hundreds of times a second and you hear a note.", hints: [find("Passive buzzer"), "Any two free rows will do."] },
      { id: "buzzerWires", title: "Wire the buzzer", items: [wire("buzzer.P", `@${p.buzzer}`, "io"), wire("buzzer.N", "GND")], how: `Join its long leg to ${say(p.buzzer)} and its short leg to GND.`, why: "It draws very little current, so it needs no resistor.", hints: ["The long leg is the left one.", `Two wires: the long leg's row to ${say(p.buzzer)}, and the short leg's row to GND.`] });
    case "both": return [...acting("light", k, false), ...acting("buzz", k, false)];
    case "arm": return pair("arm", "servo",
      { id: "arm", title: "Add a servo", items: [k.plugged ? stand("servo", "arm", 5, -2) : stand("servo", "arm", 37, 9)], how: "Place a servo next to the breadboard.", why: "It turns to the angle that code asks for, and holds it there.", hints: [find("Servo motor"), "It doesn't plug in, so anywhere with space is fine."] },
      { id: "armWires", title: "Wire the servo", items: [...power("arm", "5V"), wire("arm.SIG", `@${p.servo}`, "io")], how: `Join its red wire to ${five}, brown to GND, and orange to ${say(p.servo)}.`, why: `The motor inside needs 5V. The orange wire only carries the signal${k.low ? ", which your board can give at 3.3V" : ""}.`, hints: ["Hover each wire's end to see its name.", `Three wires: red to ${five}, brown to GND, orange to ${say(p.servo)}.`] });
    case "fan": {
      const speed = knob && !k.chip, [d, m, b] = k.plugged ? [[-15, -19], [-24, -19], [-25, -12]] : [[41, -12], [35, -10], [41, 8]], off = speed ? { ena: "off" } : undefined;
      return pair("fan", "l298n",
        { id: "fan", title: "Add a motor, a driver and a battery", items: [stand("l298n", "driver", d[0], d[1], off), stand("dc-motor", "motor", m[0], m[1]), stand("battery-9v", "battery", b[0], b[1])], how: `Place a motor driver, a DC motor and a 9V battery next to the breadboard.${speed ? " Then click the driver and set its ENA jumper to off." : ""}`, why: `A motor needs far more current than a pin can give. The driver switches the battery's power for it${speed ? ". The jumper holds the motor at full speed, and without it the ENA pin sets the speed" : ""}.`, hints: ["The driver (L298N) and the motor are under Outputs, and the battery is under Power.", speed ? "Click the driver and a small panel opens in the corner. ENA jumper is in there." : "None of them plug in, so anywhere with space is fine."] },
        { id: "fanPower", title: "Join the battery and the motor", items: [wire("motor.1", "driver.OUT1"), wire("motor.2", "driver.OUT2"), wire("battery.+", "driver.12V"), wire("battery.-", "driver.GND")], how: "Join the motor's two wires to OUT1 and OUT2. Join the battery's + to the driver's 12V, and its − to the driver's GND.", why: "The motor runs from the battery, so none of its current goes through your board. The pin says 12V, but 9V is fine.", hints: ["OUT1 and OUT2 are on the driver's left side. 12V and GND are at the bottom left.", "Four wires, and none of them go to the board."] },
        { id: "fanWires", title: "Let the board control it", items: [wire("driver.GND", "GND"), wire("driver.IN1", `@${p.in1}`, "io"), wire("driver.IN2", `@${p.in2}`, "io"), ...(speed ? [wire("driver.ENA", `@${p.speed}`, "pwm")] : [])], how: `Join the driver's GND to the board's GND, IN1 to ${say(p.in1)}${speed ? "," : " and"} IN2 to ${say(p.in2)}${speed ? ` and ENA to ${say(p.speed)}` : ""}.`, why: "IN1 HIGH and IN2 LOW makes the motor turn. The shared GND lets the driver understand the signals.", hints: ["The driver's GND gets two wires: one from the battery and one from the board.", `IN1 to ${say(p.in1)}, IN2 to ${say(p.in2)}${speed ? `, ENA to ${say(p.speed)}` : ""}, and GND to GND.`] });
    }
    case "screen": { const [sda, scl] = k.board.i2c[0]; return pair("screen", "oled",
      { id: "screen", title: "Add an OLED screen", items: [add("oled", "screen")], how: "Place an OLED screen on the breadboard, with each leg in its own row.", why: "It's small and sharp, and it needs only four wires.", hints: [find("OLED screen"), "Row b in the upper half leaves room for its body."] },
      { id: "screenWires", title: "Wire the screen", items: i2c(k, "screen"), how: `Join VCC to ${v}, GND to GND, SDA to ${say(sda)} and SCL to ${say(scl)}.`, why: "SDA and SCL are the two wires of I2C. Several parts can share them, because each one has its own address.", hints: ["Hover a leg to see its name.", `Four wires: VCC to ${v}, GND to GND, SCL to ${say(scl)}, SDA to ${say(sda)}.`] }); }
  }
}
/** The whole circuit in the order it's built: what notices first, then what it does. */
export function groupsOf({ notice, does }: Idea, kit: Kit): Group[] {
  // The two languages of an ESP32 start with different I2C pins. C++'s pair works in both, so switching never means rewiring.
  const k = kit.board.chip === "esp32" ? { ...kit, board: { ...kit.board, i2c: boardSpec("esp32-devkit")!.i2c } } : kit;
  return [...sensing(notice, k), ...acting(does, k, notice === "knob")];
}
/** Everything fits on the small breadboard. A sensor and a screen next to a board that sits in it would be too close to wire comfortably, though. */
export const breadboardFor = (idea: Idea, plugged: boolean) => (plugged && idea.does === "screen" ? "breadboard-full" : "breadboard-half");
/** The bench a plan starts from: this board, and the breadboard the plan uses. */
export function emptyBench(idea: Idea, board: string, language?: Language): ProjectDoc {
  const base = newProjectDoc(board), d = language ? speak(base, language) : base, size = breadboardFor(idea, defOf(board).pluggable);
  return { ...d, parts: d.parts.map((p) => (defOf(p.type).isBreadboard ? { ...p, type: size } : p)) };
}

// ---- what code has to do ----

const canDim = (rig: Rig, pin: number | undefined) => pin !== undefined && rig.board.nameOf(pin) in rig.board.pwm;
/** The wired part that plays each role, or undefined while it isn't ready for code. */
const READY: Record<Device, (rig: Rig, knob: boolean) => string | undefined> = {
  light: (r) => r.dials.find((d) => d.kind === "ldr" && Math.abs(d.ends[1] - d.ends[0]) > r.board.reading * 0.4)?.id, soil: (r) => r.dials.find((d) => d.kind === "soil")?.id, knob: (r) => r.dials.find((d) => d.kind === "knob")?.id,
  climate: (r) => r.climates[0]?.id, sonar: (r) => r.sonars[0]?.id, pir: (r) => r.motions[0]?.id, tilt: (r) => r.tilts[0]?.id, button: (r) => r.buttons[0]?.id, pad: (r) => r.pads[0]?.id, chip: (r) => (r.spi ? "chip" : undefined),
  lamp: (r, knob) => r.lamps.find((l) => !knob || canDim(r, l.pin))?.id, buzzer: (r) => r.buzzers[0]?.id, arm: (r) => r.servos[0]?.id, screen: (r) => r.screens[0]?.id,
  fan: (r, knob) => r.motors.find((m) => !knob || r.board.chip === "bcm2711" || (!m.jumper && canDim(r, m.speed)))?.id,
};
export const isReady = (device: Device, rig: Rig, idea: Idea) => READY[device](rig, idea.notice === "knob") !== undefined;
const LIMIT: Partial<Record<Notice, number>> = { near: 20, hot: 28, cold: 18 };
/** The job for the parts on this bench, in the code writer's terms. Null until everything is wired. */
export function jobOf(idea: Idea, rig: Rig): Job | null {
  const knob = idea.notice === "knob", get = (d: Device) => READY[d](rig, knob), sensor = get(NOTICES[idea.notice].device);
  const has = { light: () => get("lamp"), buzz: () => get("buzzer"), both: () => get("lamp") && get("buzzer"), fan: () => get("fan"), arm: () => get("arm"), screen: () => get("screen") }[idea.does]();
  if (!sensor || !has) return null;
  if (idea.does === "screen") return { do: "live", what: ({ temperature: "temperature", distance: "distance", light: "light", moisture: "soil", angle: "tilt" } as const)[idea.notice as "angle"], screen: has, lcd: rig.screens.find((s) => s.id === has)!.kind !== "oled", part: sensor };
  if (knob) return idea.does === "light" ? { do: "dim", lamps: [has], dial: sensor, kind: "knob" } : idea.does === "fan" ? { do: "throttle", motor: has, dial: sensor, kind: "knob" } : { do: "steer", servo: has, dial: sensor, kind: "knob" };
  const on = idea.notice as Event;
  return { do: "react", sensor, on, limit: LIMIT[idea.notice] ?? 0, off: false, lamps: idea.does === "light" || idea.does === "both" ? [get("lamp")!] : [], ...((idea.does === "buzz" || idea.does === "both") && { buzzer: get("buzzer")! }), ...(idea.does === "fan" && { motor: has }), ...(idea.does === "arm" && { servo: has }) };
}

// ---- what the plan says ----

export interface Need { type: string; count: number; /** "220 Ω" */ value?: string }
const ohms = (n: number) => (n >= 1000 ? `${n / 1000} kΩ` : `${n} Ω`);
export const itemsOf = (idea: Idea, k: Kit) => groupsOf(idea, k).flatMap((g) => g.items);
/** Everything to put on the bench, the board and breadboard first. */
export function partsFor(idea: Idea, board: string): Need[] {
  const k = kitOf(newProjectDoc(board)), out: Need[] = [{ type: board, count: 1 }, { type: breadboardFor(idea, k.plugged), count: 1 }];
  for (const s of itemsOf(idea, k)) if ("add" in s) {
    const value = s.add === "resistor" ? ohms(Number(s.props!.ohms)) : undefined, same = out.find((x) => x.type === s.add && x.value === value);
    if (same) same.count++; else out.push({ type: s.add, count: 1, ...(value && { value }) });
  }
  return out;
}
export interface Rows { type: string; name: string; rows: { leg: string; to: string }[] }
const LEGS: Record<string, string> = { "led.A": "Long leg", "led.K": "Short leg", "ldr.1": "One leg", "ldr.2": "Other leg", "potentiometer.1": "One outer leg", "potentiometer.2": "Other outer leg", "potentiometer.W": "Middle leg", "pushbutton.1a": "One side", "pushbutton.2a": "Other side", "buzzer-passive.P": "Long leg", "buzzer-passive.N": "Short leg", "servo.VCC": "Red", "servo.GND": "Brown", "servo.SIG": "Orange", "dc-motor.1": "One wire", "dc-motor.2": "Other wire", "battery-9v.-": "−" };
/** Where every leg goes on this board, part by part. */
export function wiringOf(idea: Idea, board: string, language?: Language): Rows[] {
  const k = kitOf(emptyBench(idea, board, language)), items = itemsOf(idea, k), added = new Map(items.filter((s): s is Added => "add" in s).map((s) => [s.as, s]));
  const legName = (type: string, leg: string) => LEGS[`${type}.${leg}`] ?? defOf(type).pins.find((p) => p.name === leg)?.label?.replace(/ \(.*/, "") ?? leg;
  const target = (to: string): string => {
    if (to === "GND") return "GND"; if (to === "V") return k.v; if (to === "5V") return pinLabel(k.board.rails.five);
    if (to[0] === "@") return k.say(to.slice(1));
    const [id, leg] = to.split("."), { add: type } = added.get(id)!;
    return `${type === "mcp3008" ? `${leg} on the chip` : `the ${defOf(type).spoken ?? defOf(type).name}'s ${leg}`}`;
  };
  const wires = items.filter((s) => "wire" in s), from = (leg: string) => wires.find((w) => w.wire === leg);
  const out: Rows[] = [];
  for (const [id, a] of added) {
    if (a.add === "resistor") continue;
    const rows = wires.filter((w) => w.wire.split(".")[0] === id).map((w) => ({ leg: legName(a.add, w.wire.split(".")[1]), to: target(w.to) }));
    for (const [rid, r] of added) if (r.at?.startsWith(`${id}.`)) {
      const free = `${rid}.${r.leg === "1" ? "2" : "1"}`, far = from(free), value = ohms(Number(r.props!.ohms)), leg = r.at.split(".")[1];
      if (from(r.at)) { rows.push({ leg: `${value} resistor`, to: `From the ${legName(a.add, leg).toLowerCase()} to ${target(far!.to)}` }); continue; }
      const next = [...added].find(([, x]) => x.at === free), row = { leg: legName(a.add, leg), to: `Through a ${value} resistor to ${target(far!.to)}` };
      if (next) rows.push(row); else rows.unshift(row);
      if (next) rows.push({ leg: `${ohms(Number(next[1].props!.ohms))} resistor`, to: `From ${target(far!.to)} to ${target(from(`${next[0]}.${next[1].leg === "1" ? "2" : "1"}`)!.to)}` });
    }
    if (rows.length) out.push({ type: a.add, name: defOf(a.add).name, rows });
  }
  return out;
}
export const wiresIn = (idea: Idea, board: string) => itemsOf(idea, kitOf(newProjectDoc(board))).filter((s) => "wire" in s).length;
