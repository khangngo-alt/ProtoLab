import type { ProjectDoc } from "@protolab/shared";
import { TEMPLATES } from "../src/lib/templates";
import { insertResistor } from "../src/circuit/fixes";
import { respond, type ChatMemory } from "../src/ta/chat/respond";
import type { Gadget, Job, Motion, Show } from "../src/ta/chat/plan";
import { doc, part, wire } from "./fixtures";

/** The benches and phrases that the terminal is tested with, on an Uno and again on a Pico. */
export const ask = (d: ProjectDoc, ...lines: string[]) => { let memory: ChatMemory = { past: [] }, r!: ReturnType<typeof respond>; for (const l of lines) { r = respond(l, d, memory); memory = r.memory; } return r; };

/** Red on D9, green on D10, yellow on D11, blue (switched from the 5V side, so LOW lights it) on D6, button from D2 to GND. */
export const rigged = (without: string[] = []): ProjectDoc => {
  const colors = [["red", "D9"], ["green", "D10"], ["yellow", "D11"]] as const;
  const d = doc(
    [part("uno", "arduino-uno", 0, 0), part("btn", "pushbutton", 90, 0),
      ...colors.flatMap(([c], i) => [part(`r-${c}`, "resistor", 40, i * 6, { ohms: 220 }), part(c, "led", 50, i * 6, { color: c })]),
      part("r-blue", "resistor", 40, 24, { ohms: 220 }), part("blue", "led", 50, 24, { color: "blue" })],
    [...colors.flatMap(([c, pin]) => [wire(`${c}1`, `uno.${pin}`, `r-${c}.1`), wire(`${c}2`, `r-${c}.2`, `${c}.A`), wire(`${c}3`, `${c}.K`, "uno.GND1")]),
      wire("blue1", "uno.5V", "r-blue.1"), wire("blue2", "r-blue.2", "blue.A"), wire("blue3", "blue.K", "uno.D6"),
      wire("b1", "uno.D2", "btn.1a"), wire("b2", "btn.2a", "uno.GND1")],
  );
  return { ...d, parts: d.parts.filter((p) => !without.includes(p.id)), wires: d.wires.filter((w) => !without.includes(w.id) && !without.includes(w.from.part) && !without.includes(w.to.part)) };
};

export const ledPhrases = [
    "turn on red", "turn on blue", "blink blue", "blink red 3 times", "blink red twice then wait a second", "blink green for 4 seconds",
    "turn on the red led for 1 second and off for 2 seconds", "fade red", "fade blue slowly", "make the leds take turns", "traffic light",
    "turn on red for 2 seconds then blue for 1 second", "blink red and fade green", "blink red fast and blink blue slowly", "traffic light and blink blue",
    "blink red 3 times and turn on blue", "blink red twice then wait a second and fade green",
    "turn on red when I press the button", "turn on blue when I press the button", "blink red faster when I hold the button", "fade blue while I hold the button",
    "turn on red when I press the button, otherwise blue", "blink red, but turn it off when I hold the button", "blink the blue led 3 times when I press the button",
    "toggle the blue LED with the button", "toggle red with the button and blink green", "blink green and turn on red while the button is held",
    "when I hold the button make the leds take turns", 'print "hi" every second', "print hello", 'print "ouch" when I press the button', "print the button state",
    "blink red fast and green slow", "blink red 3 times every 5 seconds", "make the red light blink when the button is not pressed", "turn on red and green when I press the button",
    "blink red and print the button state", "turn everything off", "blink red every 20 seconds",
];

interface GadgetKit { anode?: boolean; flipped?: boolean; active?: boolean }
/** One of everything: red LED on 9, knob on A0, light sensor on A1, buzzer on 8, button on 2, switch on 12, RGB LED on 3, 5 and 6. */
export const gadgetKit = ({ anode, flipped, active }: GadgetKit = {}) => {
  const [hi, lo] = flipped ? ["uno.GND1", "uno.5V"] : ["uno.5V", "uno.GND1"];
  return doc([
    part("uno", "arduino-uno", 0, 0), part("r1", "resistor", 40, 0, { ohms: 220 }), part("led", "led", 50, 0, { color: "red" }), part("pot", "potentiometer", 60, 0, { ohms: 10_000, turn: 0.5 }),
    part("ldr", "ldr", 70, 0), part("r2", "resistor", 80, 0, { ohms: 10_000 }), part("buz", active ? "buzzer-active" : "buzzer-passive", 90, 0), part("btn", "pushbutton", 100, 0), part("sw", "slide-switch", 110, 0, { side: 1 }),
    part("rgb", "rgb-led", 120, 0, { common: anode ? "anode" : "cathode" }), ...["R", "G", "B"].map((c, i) => part(`r${c}`, "resistor", 130, i * 4, { ohms: 220 })),
  ], [
    wire("a", "uno.D9", "r1.1"), wire("b", "r1.2", "led.A"), wire("c", "led.K", "uno.GND1"), wire("d", lo, "pot.1"), wire("e", hi, "pot.2"), wire("f", "pot.W", "uno.A0"),
    wire("g", hi, "ldr.1"), wire("h", "ldr.2", "uno.A1"), wire("i", "uno.A1", "r2.1"), wire("j", "r2.2", lo), wire("k", "uno.D8", "buz.P"), wire("l", "buz.N", "uno.GND1"),
    wire("m", "uno.D2", "btn.1a"), wire("n", "btn.2a", "uno.GND1"), wire("o", "uno.5V", "sw.2"), wire("p", "uno.GND1", "sw.1"), wire("q", "sw.C", "uno.D12"),
    wire("r", anode ? "uno.5V" : "uno.GND1", "rgb.COM"), ...(["R:D3", "G:D5", "B:D6"].flatMap((x) => { const [c, p] = x.split(":"); return [wire(`${c}1`, `uno.${p}`, `r${c}.1`), wire(`${c}2`, `r${c}.2`, `rgb.${c}`)]; })),
  ]);
};
export const counter = TEMPLATES.find((t) => t.name === "Digit counter")!.doc();

export const gadgetBrief = (job?: Job, g = job as Gadget | undefined) => !g ? "none" : g.do === "dim" ? `dim ${g.kind}` : g.do === "readout" ? `print ${g.kind} ${g.every}` : g.do === "sense" ? `on when ${g.on}` : g.do === "follow" ? "switch" : g.do === "beep" ? `beep${g.button ? ` ${g.button}` : ""}${g.every ? ` every ${g.every}` : ""}${g.times ? ` x${g.times}` : ""}`
  : g.do === "color" ? g.name : g.do === "count" ? `count ${g.from}-${g.to} ${g.ms}` : `show ${g.n}`;
export const gadgetPhrases: [string, string][] = [
  ["dim the light with the knob", "dim knob"], ["dim the LED with the potentiometer", "dim knob"], ["use the knob to control the brightness of the red LED", "dim knob"], ["the knob should set the LED brightness", "dim knob"],
  ["make the LED brighter when I turn the knob", "dim knob"], ["turn the knob to dim the light", "dim knob"], ["control the led with the pot", "dim knob"], ["dim the LED with the light sensor", "dim ldr"],
  ["print the knob", "print knob 100"], ["show me the knob position", "print knob 100"], ["read the potentiometer and print it every second", "print knob 1000"], ["plot the knob value", "print knob 100"],
  ["print the light level", "print ldr 100"], ["print the light sensor every 500 ms", "print ldr 500"], ["graph the light level", "print ldr 100"],
  ["turn on the LED when it's dark", "on when dark"], ["light up the red LED when it gets dark", "on when dark"], ["turn the light on at night", "on when dark"], ["when it's dark, turn on the LED", "on when dark"], ["turn off the LED when it's bright", "on when dark"], ["turn on the LED when it's bright", "on when bright"], ["turn the LED off when it is dark", "on when bright"],
  ["beep when I press the button", "beep btn"], ["sound the buzzer while I hold the button", "beep btn"], ["when the button is pressed, beep", "beep btn"], ["make a noise when I push the button", "beep btn"],
  ["beep", "beep x1"], ["beep twice", "beep x2"], ["beep three times", "beep x3"], ["beep every 2 seconds", "beep every 2000"], ["make the buzzer beep every second", "beep every 1000"], ["beep when the switch is on", "beep sw"],
  ["turn on the LED when the switch is on", "switch"], ["control the LED with the switch", "switch"],
  ["make the RGB purple", "purple"], ["make the RGB LED orange", "orange"], ["turn the rgb light blue", "blue"], ["set the RGB LED to white", "white"], ["make it purple", "purple"],
];

export const digitPhrases: [string, string][] = [
    ["count from 0 to 9", "count 0-9 1000"], ["count up", "count 0-9 1000"], ["count down from 9 to 0", "count 9-0 1000"], ["count from 1 to 5 every half second", "count 1-5 500"], ["count to 7 on the display", "count 0-7 1000"],
    ["show 5 on the display", "show 5"], ["display the number 3", "show 3"], ["show 8 on the 7 segment display", "show 8"],
];

export interface MotionKit { without?: string[]; enable?: string; kind?: string; swapMotor?: boolean; jumper?: boolean }
/** Every moving and sensing part, wired up. Motor on a driver with its own battery. */
export const motionKit = ({ without = [], enable = "D5", kind = "DHT11", swapMotor, jumper }: MotionKit = {}) => {
  const [m1, m2] = swapMotor ? ["fan.2", "fan.1"] : ["fan.1", "fan.2"];
  const d = doc([
    part("uno", "arduino-uno", 0, 0), part("r1", "resistor", 140, 0, { ohms: 220 }), part("led", "led", 150, 0, { color: "red" }), part("pot", "potentiometer", 160, 0, { ohms: 10_000, turn: 0.5 }), part("buz", "buzzer-passive", 170, 0), part("btn", "pushbutton", 180, 0),
    part("arm", "servo", 40, 0), part("eye", "hc-sr04", 60, 0), part("air", "dht", 80, 0, { kind }), part("r2", "resistor", 190, 0, { ohms: 10_000 }), part("pir", "pir", 100, 0), part("drv", "l298n", 40, 40, { ena: jumper ? "on" : "off", enb: "on" }), part("fan", "dc-motor", 80, 40), part("bat", "battery-9v", 100, 40),
  ], [
    wire("a", "uno.D9", "r1.1"), wire("b", "r1.2", "led.A"), wire("c", "led.K", "uno.GND1"), wire("d", "uno.GND1", "pot.1"), wire("e", "uno.5V", "pot.2"), wire("f", "pot.W", "uno.A0"), wire("g", "uno.D8", "buz.P"), wire("h", "buz.N", "uno.GND1"), wire("i", "uno.D10", "btn.1a"), wire("j", "btn.2a", "uno.GND1"),
    wire("k", "uno.D6", "arm.SIG"), wire("l", "uno.5V", "arm.VCC"), wire("m", "uno.GND1", "arm.GND"), wire("n", "uno.5V", "eye.VCC"), wire("o", "uno.GND1", "eye.GND"), wire("p", "uno.D12", "eye.TRIG"), wire("q", "uno.D11", "eye.ECHO"),
    wire("r", "uno.5V", "air.VCC"), wire("s", "uno.GND1", "air.GND"), wire("t", "uno.D2", "air.DATA"), wire("u", "uno.5V", "r2.1"), wire("v", "r2.2", "air.DATA"), wire("w", "uno.5V", "pir.VCC"), wire("x", "uno.GND1", "pir.GND"), wire("y", "uno.D3", "pir.OUT"),
    wire("z", "bat.+", "drv.12V"), wire("a2", "bat.-", "drv.GND"), wire("b2", "uno.GND1", "drv.GND"), wire("c2", "uno.D7", "drv.IN1"), wire("d2", "uno.D4", "drv.IN2"), ...(jumper ? [] : [wire("e2", `uno.${enable}`, "drv.ENA")]), wire("f2", "drv.OUT1", m1), wire("g2", "drv.OUT2", m2),
  ]);
  return { ...d, parts: d.parts.filter((p) => !without.includes(p.id)), wires: d.wires.filter((w) => !without.includes(w.id) && !without.includes(w.from.part) && !without.includes(w.to.part)) };
};

export const motionBrief = (g: Motion) => g.do === "sweep" ? `sweep ${g.from}-${g.to} ${g.ms}` : g.do === "angle" ? `angle ${g.angle}` : g.do === "steer" ? `steer ${g.kind}` : g.do === "measure" ? `distance ${g.every}` : g.do === "weather" ? `${g.what} ${g.every}`
  : g.do === "tap" ? `tap ${g.lamps.join(" ")}` : g.do === "feel" ? `feel ${g.every}` : g.do === "spin" ? `spin ${g.speed}` : g.do === "throttle" ? `throttle ${g.kind}` : `${g.off ? "off" : "on"} ${g.on}${["near", "hot", "cold"].includes(g.on) ? ` ${g.limit}` : ""}: ${[...g.lamps, g.buzzer, g.motor].filter(Boolean).join(" ")}`;
export const motionPhrases: [string, string][] = [
  ["sweep the servo", "sweep 0-180 2000"], ["make the servo go back and forth", "sweep 0-180 2000"], ["sweep the servo slowly", "sweep 0-180 4000"], ["move the servo from 45 to 135 degrees", "sweep 45-135 2000"], ["swing the servo motor from side to side", "sweep 0-180 2000"], ["sweep the servo in 3 seconds", "sweep 0-180 3000"],
  ["set the servo to 90 degrees", "angle 90"], ["turn the servo to 45", "angle 45"], ["move the servo to the middle", "angle 90"], ["point the arm at 120 degrees", "angle 120"], ["put the servo at 0°", "angle 0"],
  ["turn the servo with the knob", "steer knob"], ["control the servo with the potentiometer", "steer knob"], ["the servo should follow the knob", "steer knob"], ["use the knob to move the servo", "steer knob"],
  ["print the distance", "distance 200"], ["show me how far away it is", "distance 200"], ["what's the distance?", "distance 200"], ["read the ultrasonic sensor every second", "distance 1000"], ["measure the distance", "distance 200"],
  ["print the temperature", "temperature 2000"], ["print the humidity", "humidity 2000"], ["show the temperature and humidity", "both 2000"], ["print the temperature every 5 seconds", "temperature 5000"], ["read the DHT11", "both 2000"], ["what is the temperature", "temperature 2000"],
  ["beep when something is close", "on near 20: buz"], ["beep if something is closer than 10 cm", "on near 10: buz"], ["sound the alarm when something gets near", "on near 20: buz"], ["turn on the LED when something is within 30cm", "on near 30: led"], ["turn on the led when the distance is less than 15 cm", "on near 15: led"], ["stop the motor when something is close", "off near 20: fan"],
  ["turn on the LED when something moves", "on moved: led"], ["light the red LED when there is motion", "on moved: led"], ["beep when someone walks past", "on moved: buz"], ["set off the alarm when something moves", "on moved: buz"], ["when motion is detected, turn on the light", "on moved: led"], ["beep and turn on the LED when something moves", "on moved: led buz"],
  ["turn on the motor when it's hot", "on hot 28: fan"], ["start the fan when the temperature is above 30 degrees", "on hot 30: fan"], ["run the fan if it gets hotter than 25", "on hot 25: fan"], ["turn on the LED when it's cold", "on cold 18: led"], ["turn off the fan when it's cold", "off cold 18: fan"], ["turn on the LED when the temperature goes below 10 degrees", "on cold 10: led"], ["start the fan when it is over 86 F", "on hot 30: fan"],
  ["spin the motor", "spin 100"], ["spin the motor at half speed", "spin 50"], ["run the motor at 75%", "spin 75"], ["spin the motor backwards", "spin -100"], ["turn on the fan", "spin 100"], ["stop the motor", "spin 0"], ["run the motor slowly", "spin 40"],
  ["control the motor with the knob", "throttle knob"], ["set the motor speed with the knob", "throttle knob"], ["turn the knob to change the fan speed", "throttle knob"], ["turn on the motor when I press the button", "on pressed: fan"],
];

const w = (list: string) => list.trim().split(/\s*,\s*/).map((s, i) => { const [a, b] = s.split(" "); return wire(`w${i}${a}`, a, b); });
type Screen = "lcd-i2c" | "lcd-1602" | "oled" | "none";
/** A screen of one kind with every part it could show, all wired up. */
export const screenKit = (screen: Screen, without: string[] = [], props: Record<string, string | number> = {}) => {
  const parts = [
    part("uno", "arduino-uno", 0, 0), part("air", "dht", 80, 0, { kind: "DHT11" }), part("r2", "resistor", 190, 0, { ohms: 10_000 }), part("eye", "hc-sr04", 60, 0), part("pot", "potentiometer", 160, 0, { ohms: 10_000, turn: 0.5 }), part("tip", "mpu6050", 100, 0),
    part("r1", "resistor", 140, 0, { ohms: 220 }), part("led", "led", 150, 0, { color: "red" }), part("buz", "buzzer-passive", 170, 0), part("ldr", "ldr", 210, 0), part("r3", "resistor", 220, 0, { ohms: 10_000 }),
    ...(screen === "none" ? [] : [part("scr", screen, 40, 60, { ...(screen === "lcd-i2c" ? { address: "0x3F", contrast: 0.6 } : screen === "oled" ? { address: "0x3C" } : {}), ...props })]), ...(screen === "lcd-1602" ? [part("r4", "resistor", 240, 0, { ohms: 220 }), part("cr", "potentiometer", 260, 0, { ohms: 10_000, turn: 0.95 })] : []),
  ];
  const wires = w(`uno.5V air.VCC, uno.GND1 air.GND, uno.D7 air.DATA, uno.5V r2.1, r2.2 air.DATA, uno.5V eye.VCC, uno.GND1 eye.GND, uno.D9 eye.TRIG, uno.D10 eye.ECHO, uno.GND1 pot.1, uno.5V pot.2, pot.W uno.A0, uno.5V tip.VCC, uno.GND1 tip.GND, uno.A4 tip.SDA, uno.A5 tip.SCL,
    uno.D8 r1.1, r1.2 led.A, led.K uno.GND1, uno.D6 buz.P, buz.N uno.GND1, uno.5V ldr.1, ldr.2 uno.A1, uno.A1 r3.1, r3.2 uno.GND1${screen === "lcd-i2c" || screen === "oled" ? ", uno.5V scr.VCC, uno.GND1 scr.GND, uno.A4 scr.SDA, uno.A5 scr.SCL"
    : screen === "lcd-1602" ? ", uno.GND1 scr.VSS, uno.5V scr.VDD, uno.D12 scr.RS, uno.GND1 scr.RW, uno.D11 scr.E, uno.D5 scr.D4, uno.D4 scr.D5, uno.D3 scr.D6, uno.D2 scr.D7, uno.5V r4.1, r4.2 scr.A, scr.K uno.GND1, uno.5V cr.1, uno.GND1 cr.2, cr.W scr.V0" : ""}`);
  return doc(parts.filter((p) => !without.includes(p.id)), wires.filter((x) => !without.includes(x.from.part) && !without.includes(x.to.part)));
};
export const showBrief = (g: Show | Motion) => g.do === "react" ? `${g.off ? "off" : "on"} ${g.on}: ${[...g.lamps, g.buzzer, g.motor, g.servo].filter(Boolean).join(" ")}` : g.do === "words" ? `${g.scroll ? "scroll" : "write"} ${g.text}` : g.do === "live" ? `live ${g.what}` : g.do;

export const showPhrases: [string, string][] = [
  ["write hello on the screen", "write hello"], ["print Hello World on the display", "write Hello World"], [`write "Hi there!" on the screen`, "write Hi there!"], ["show the words good morning on the screen", "write good morning"], ["make the screen say welcome", "write welcome"], ["put my name is Sam onto the screen", "write my name is Sam"], ["can you write Hello on my screen please", "write Hello"],
  ["scroll welcome across the screen", "scroll welcome"], ["scroll hello world on the screen", "scroll hello world"], ["make hello scroll across the screen", "scroll hello"],
  ["show the temperature on the screen", "live temperature"], ["display the temperature on the screen", "live temperature"], ["what's the temperature? show it on the screen", "live temperature"], ["put the humidity on the display", "live humidity"], ["show the temperature and humidity on the screen", "live weather"], ["show the weather on the screen", "live weather"],
  ["show the distance on the screen", "live distance"], ["print how far away something is on the screen", "live distance"], ["show the knob on the screen", "live knob"], ["show the knob value on the display", "live knob"], ["show the light level on the screen", "live light"],
  ["count seconds on the screen", "live seconds"], ["show a timer on the screen", "live seconds"], ["count the seconds on the display", "live seconds"], ["show the tilt on the screen", "live tilt"], ["draw a smiley on the screen", "smile"], ["draw a smiley", "smile"], ["show a smiley face on the display", "smile"],
];

export const tiltPhrases: [string, string][] = [
    ["print the tilt", "tilts"], ["show me the tilt angle", "tilts"], ["read the tilt sensor", "tilts"], ["plot the accelerometer", "tilts"], ["turn on the LED when it's tilted", "on tilted: led"], ["turn on the red LED when I tilt it", "on tilted: led"], ["light the LED if the sensor tips over", "on tilted: led"], ["beep when it tilts", "on tilted: buz"], ["sound the alarm when it is tilted", "on tilted: buz"], ["turn off the LED when it's tilted", "off tilted: led"],
    ["find the I2C address", "scan"], ["what's my I2C address?", "scan"], ["scan for I2C addresses", "scan"], ["run an I2C scanner", "scan"],
];

interface Move { id: string; type: string; five: string; code: ProjectDoc["files"]; pin(name: string): string }
/** The same bench on a 3.3V board, wired the way the TA would want it: 5V only where a part needs it, and two resistors wherever 5V comes back. */
function onLow(d: ProjectDoc, { id: chip, type: board, five, code, pin: at }: Move): ProjectDoc {
  const uno = d.parts.find((p) => p.type === "arduino-uno")!.id, type = (id: string) => d.parts.find((p) => p.id === id)?.type ?? "";
  const pin = (name: string, other: string) => name === "5V" ? (["servo", "hc-sr04", "pir", "lcd-i2c", "lcd-1602"].includes(type(other)) ? five : "3V3") : at(name);
  let next: ProjectDoc = {
    ...d, files: code, parts: d.parts.map((p) => (p.id === uno ? { ...p, id: chip, type: board } : p)),
    wires: d.wires.map((x) => { const end = (r: typeof x.from, o: typeof x.from) => (r.part === uno ? { part: chip, pin: pin(r.pin, o.part) } : r); return { ...x, from: end(x.from, x.to), to: end(x.to, x.from) }; }),
  };
  const more = (id: string, ohms: number, from: string) => { next = { ...next, parts: [...next.parts, part(id, "resistor", 300 + next.parts.length * 6, 0, { ohms })], wires: [...next.wires, wire(`${id}a`, from, `${id}.1`), wire(`${id}b`, `${id}.2`, `${chip}.GND1`)] }; };
  for (const p of d.parts) {
    if (p.type === "hc-sr04") { const w = next.wires.find((x) => [x.from, x.to].some((r) => r.part === p.id && r.pin === "ECHO")); if (!w) continue; const end = w.from.part === chip ? w.from : w.to; next = insertResistor(next, p.id, 1000, ["ECHO"], () => true) ?? next; more("low", 2000, `${chip}.${end.pin}`); }
    if (p.type === "lcd-i2c" && board !== "raspberry-pi-4") { more("pull1", 10_000, `${chip}.${at("A4")}`); more("pull2", 10_000, `${chip}.${at("A5")}`); }
  }
  return next;
}
export const onPico = (d: ProjectDoc) => onLow(d, { id: "pico", type: "raspberry-pi-pico", five: "VBUS", code: [{ name: "main.py", language: "python", content: "pass" }], pin: (n) => (n === "A4" ? "GP20" : n === "A5" ? "GP21" : /^A/.test(n) ? `GP${26 + Number(n.slice(1))}` : n.replace(/^D/, "GP")) });
/** Where each Uno pin's job goes on an ESP32, away from the pins it checks as it starts. */
export const ESP_PINS: Record<string, number> = { D2: 13, D3: 14, D4: 16, D5: 17, D6: 18, D7: 19, D8: 23, D9: 25, D10: 26, D11: 27, D12: 32, D13: 33, A0: 34, A1: 35, A2: 36, A3: 39, A4: 21, A5: 22 };
export const onEsp = (d: ProjectDoc, language: "cpp" | "python") => onLow(d, { id: "esp", type: "esp32-devkit", five: "VIN", code: [language === "cpp" ? { name: "sketch.ino", language, content: "void setup() {} void loop() {}" } : { name: "main.py", language, content: "pass" }], pin: (n) => (n in ESP_PINS ? `GPIO${ESP_PINS[n]}` : n === "GND3" ? "GND2" : n) });
/** A touch pad on GPIO4 beside an LED, a buzzer and a motor. */
export const touchKit = (language: "cpp" | "python") => { const d = onEsp(motionKit(), language); return { ...d, parts: [...d.parts, part("pad", "touch-pad", 220, 0)], wires: [...d.wires, wire("touch", "esp.GPIO4", "pad.PAD")] }; };
export const touchPhrases: [string, string][] = [
  ["turn on the LED when I touch the pad", "on touched: led"], ["light up the red LED while I touch the touch pad", "on touched: led"], ["turn on the LED when the pad is touched", "on touched: led"], ["when I press the touch sensor, turn on the light", "on touched: led"], ["control the LED with the touch pad", "on touched: led"], ["turn off the LED when I touch the pad", "off touched: led"],
  ["beep when I touch the pad", "on touched: buz"], ["run the motor while I hold the pad", "on touched: fan"], ["turn on the LED and beep when I touch it", "on touched: led buz"],
  ["toggle the LED when I touch the pad", "tap led"], ["toggle the light with the touch pad", "tap led"], ["switch the LED on and off when I tap the pad", "tap led"],
  ["print the touch pad", "feel 200"], ["show me the touch reading", "feel 200"], ["read the touch sensor every second", "feel 1000"],
];
/** Where each Uno pin's job goes on a Raspberry Pi. The two analog ones go to an MCP3008. */
export const PI_PINS: Record<string, number> = { D2: 4, D3: 17, D4: 27, D5: 22, D6: 18, D7: 23, D8: 24, D9: 25, D10: 5, D11: 6, D12: 12, D13: 13, A4: 2, A5: 3 };
export function onPi(d: ProjectDoc): ProjectDoc {
  const next = onLow(d, { id: "pi", type: "raspberry-pi-4", five: "5V", code: [{ name: "main.py", language: "python", content: "pass" }], pin: (n) => (n in PI_PINS ? `GPIO${PI_PINS[n]}` : /^A\d/.test(n) ? `CH${n.slice(1)}` : n) }), uses = next.wires.some((x) => [x.from, x.to].some((r) => r.pin.startsWith("CH")));
  const end = (r: { part: string; pin: string }) => (r.part === "pi" && r.pin.startsWith("CH") ? { ...r, part: "adc" } : r);
  return !uses ? next : { ...next, parts: [...next.parts, part("adc", "mcp3008", 400, 0)], wires: [...next.wires.map((x) => ({ ...x, from: end(x.from), to: end(x.to) })), ...["3V3 VDD", "3V3 VREF", "GND1 AGND", "GND1 DGND", "GPIO11 CLK", "GPIO9 DOUT", "GPIO10 DIN", "GPIO8 CS"].map((l, i) => { const [a, b] = l.split(" "); return wire(`adc${i}`, `pi.${a}`, `adc.${b}`); })] };
}
