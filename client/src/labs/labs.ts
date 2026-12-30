import type { ProjectDoc } from "@protolab/shared";
import { newProjectDoc, speak } from "../lib/starter";
import type { Language } from "../parts/types";
import type { Device, Idea } from "../planner/ideas";
import type { Item } from "../planner/recipe";
import { planLab } from "../planner/steps";
import { kitOf, type Kit } from "./boards";
import * as code from "./code";

/** What has to be true before a step counts. The first group is about wiring; the second runs the student's own code. */
export type Goal =
  | { on: "led" | "join" | "power" | "ground" | "button" | "press" | "knob" | "knobPower" | "knobPin" | "chip" | "chipPower" | "chipData" | "buzzer" | "sound" | "sonar" | "sonarPower" | "trig" | "echo" }
  | { on: "lamp"; pwm?: boolean }
  /** One step of a plan: these parts and wires, out of all the plan has. Whatever way it is wired, a device that works counts. */
  | { on: "group"; idea: Idea; device: Device; items: Item[]; all: Item[] }
  | { run: "plan"; idea: Idea }
  | { run: "lit" | "dimmer" | "turnsOn" | "blinks" | "blinksFast" | "pressLights" | "pressDarkens" | "readsKnob" | "knobDims" | "readsDistance" | "beepsNear" | "beepsFaster" };
export interface Step { id: string; title: string; how: string; why: string; hints: [string, string]; goal: Goal; /** The finished program, for the last hint. */ code?: string; /** The part this step is about, for its page. */ part?: string }
export interface Lab {
  id: string; name: string; idea: string; about: string;
  /** Made by the Project Planner, so it isn't one of the Guided Labs. */
  plan?: true;
  /** Said before the first step. */
  intro(k: Kit): string;
  steps(k: Kit): Step[];
  learned: string[]; next: string;
}

const lampStep = (pin: string, k: Kit, pwm = false): Step => ({
  id: "lamp", title: "Build the LED circuit", goal: { on: "lamp", ...(pwm && { pwm }) },
  how: `Join ${k.say(pin)} to a 220 Ω resistor, the resistor to the LED's long leg, and the LED's short leg to GND.`,
  why: pwm ? "Any pin can switch an LED. To dim it, the pin also has to be able to switch very fast, which is called PWM." : "It's the same loop as in Lab 2. The pin supplies the power, and the resistor keeps the current safe.",
  hints: ["Start with the LED and the resistor on the breadboard. Two legs connect when they share a numbered row on the same side of the gap.", `You need two wires: one from ${k.say(pin)} to the free end of the resistor, and one from the row of the LED's short leg to GND.`],
});

export const LABS: Lab[] = [
  {
    id: "light", name: "Light an LED", idea: "Current needs a complete loop", about: "Your first circuit: power, a resistor and an LED. No code.",
    intro: (k) => `You'll make an LED light up using nothing but the board's ${k.v} power. Follow the steps in any order you like. Each one ticks itself when your circuit is right.`,
    steps: (k) => [
      { id: "led", title: "Put an LED in the breadboard", goal: { on: "led" }, how: "Drag an LED from the parts list onto the breadboard, so each leg is in a different numbered row.", why: "The five holes in a row are joined under the plastic. If both legs were in one row, the current would go around the LED instead of through it.", hints: ["You'll find LED under Outputs in the parts list on the left.", "Drop it on the lower half of the breadboard, on the right where there's space. The legs should land in two neighbouring rows."] },
      { id: "resistor", title: "Join a resistor to it", goal: { on: "join" }, how: "Add a resistor so that one of its ends shares a row with the LED's long leg.", why: "An LED can't limit its own current. The resistor does that, and without it the LED would burn out.", hints: ["The long leg is the left one. Hover a leg to see its name.", "Put one end of the resistor in the same numbered row as the LED's long leg, on the same side of the gap. The other end goes in an empty row."] },
      { id: "power", title: `Bring in ${k.v}`, goal: { on: "power" }, how: `Run a wire from the board's ${k.v} pin to the free end of the resistor.`, why: `The ${k.v} pin has power whenever the board is on. It's where the current starts.`, hints: ["Click a pin, then click the hole you want it to reach.", `Find ${k.v} on the board, click it, then click an empty hole in the row where the resistor ends.`] },
      { id: "ground", title: "Finish the loop at GND", goal: { on: "ground" }, how: "Run a wire from the LED's short leg to a GND pin on the board.", why: "Current only flows when it can get all the way around, out of the power pin and back to GND. Until then nothing moves at all.", hints: ["GND is short for ground. The board has several GND pins and they are all the same.", "Click an empty hole in the row of the LED's short leg, then click any GND pin."] },
      { id: "lit", title: "Press Run", goal: { run: "lit" }, how: "Press the yellow Run button at the top to switch the board on.", why: "Run powers the board. There's no code in this lab, so the LED simply gets what the power pin gives.", hints: ["If the LED stays dark, the Lab TA tab can tell you what's in the way.", "Check each join in the loop: power pin, resistor, long leg, short leg, GND. Each pair has to share a row or a wire."] },
      { id: "dimmer", title: "Make it dimmer", goal: { run: "dimmer" }, how: "Click the resistor, change it to 1k, and watch the LED while the board is running.", why: `Ohm's Law: more resistance means less current. 1 kΩ lets through less than a quarter of what 220 Ω does, so the LED glows less.`, hints: ["Click the resistor and a small panel opens in the corner.", "Type 1k in the Resistance box and press Enter. Then press Run if the board is off."] },
    ],
    learned: ["Current needs a complete loop, from power back to GND.", "A resistor protects an LED, and a bigger one makes it dimmer.", "Legs in the same breadboard row are connected."],
    next: "Turn the LED around and press Run. Nothing breaks, but what does the Lab TA say?",
  },
  {
    id: "blink", name: "Make it blink", idea: "A pin is a switch your code controls", about: "Your first program. Take the LED from Lab 1 and let code switch it on and off.",
    intro: (k) => `Here is the circuit from Lab 1. The LED is always on, because ${k.v} is always on. Give it a pin that your code controls instead.`,
    steps: (k) => {
      const pin = k.pins.led;
      return [
        { id: "pin", title: `Move the power wire to ${k.say(pin)}`, goal: { on: "lamp" }, how: `Click the wire on ${k.v}, then drag that end to ${k.say(pin)}.`, why: "A numbered pin is a switch. Your code decides when it gives power and when it doesn't.", hints: ["Click the wire first. Round handles appear at both ends, and you can drag them.", `The end to move is the one on the board's ${k.v} pin. Drop it on ${k.say(pin)}, and leave the other end where it is.`] },
        { id: "on", title: "Write code that turns it on", goal: { run: "turnsOn" }, how: `Tell the board that ${k.say(pin)} is an output, switch it on, then press Run.`, why: "A pin can send or listen. Setting it as an output says that it will be sending power.",
          hints: [{ arduino: "You need two instructions: pinMode in setup, and digitalWrite in loop.", micropython: "Import Pin from machine, make an output pin, then switch it on.", gpiozero: "Import LED from gpiozero, make one with your pin's number, then switch it on." }[k.style], { arduino: `pinMode(${k.num(pin)}, OUTPUT); goes in setup, and digitalWrite(${k.num(pin)}, HIGH); goes in loop. Every line ends with a semicolon.`, micropython: `led = Pin(${k.num(pin)}, Pin.OUT) makes the pin, and led.on() switches it on.`, gpiozero: `led = LED(${k.num(pin)}) makes the LED, and led.on() switches it on. End with pause(), or the program stops and the LED goes out.` }[k.style]], code: code.ledOn(k) },
        { id: "blink", title: "Make it blink", goal: { run: "blinks" }, how: "After switching it on, wait a second, switch it off, and wait again. Then press Run.", why: "The board is far faster than your eyes. Without the waits, on and off would blur together.",
          hints: [{ arduino: "loop repeats by itself, so it only needs four steps: on, wait, off, wait.", micropython: "Put four steps inside while True: on, wait, off, wait.", gpiozero: "Put four steps inside while True: on, wait, off, wait." }[k.style], { arduino: "delay(1000); waits one second. You need one after switching on and another after switching off.", micropython: "time.sleep(1) waits one second, and needs import time at the top. Lines inside while True: start with four spaces.", gpiozero: "sleep(1) waits one second, and needs from time import sleep at the top. Lines inside while True: start with four spaces." }[k.style]], code: code.blink(k) },
        { id: "fast", title: "Speed it up", goal: { run: "blinksFast" }, how: "Change the waits so it blinks at least twice every second.", why: "The two waits set the rhythm. One is how long it's on and the other is how long it's off.",
          hints: ["Make both waits shorter.", k.style === "arduino" ? "Try delay(200); in both places. That's 200 thousandths of a second." : "Try 0.2 seconds in both places."], code: code.blinkFast(k) },
      ];
    },
    learned: ["A pin set as an output is a switch your code controls.", "Code runs one line at a time, and a loop repeats it.", "Waits decide the rhythm of a blink."],
    next: "Make the two waits different: a short flash with a long gap, like a lighthouse.",
  },
  {
    id: "button", name: "Button light", idea: "Reading an input", about: "Code listens to a button, and lights the LED only while you press it.",
    intro: () => "So far your code only gave orders. Now it listens to the world and reacts.",
    steps: (k) => {
      const b = k.pins.button;
      return [
        lampStep(k.pins.led, k),
        { id: "button", title: "Add a pushbutton", goal: { on: "button" }, how: "Place a pushbutton across the gap in the middle of the breadboard, clear of your other parts.", why: "The legs on each side of a button are always joined. Pressing joins the left side to the right side.", hints: ["You'll find Pushbutton under Inputs in the parts list.", "Two of its legs go in row e and two in row f, with the gap between them."] },
        { id: "wire", title: "Wire the button", goal: { on: "press" }, how: `Run a wire from one side of the button to ${k.say(b)}, and from the other side to GND.`, why: "While you press, the button connects the pin to GND, and your code can notice that.", hints: ["Use one left leg and one right leg. Two legs on the same side are always connected, pressed or not.", `Click a hole in the row of a left leg, then ${k.say(b)}. Then join a right leg's row to GND.`] },
        { id: "press", title: "Light the LED while it's pressed", goal: { run: "pressLights" }, how: "Write code that reads the button. If it's pressed, switch the LED on. Otherwise switch it off. Press Run and try it.", why: k.style === "gpiozero" ? "Nothing is pushing on the pin when the button is up, so gpiozero holds it HIGH with a small resistor inside the Pi. Pressing pulls it LOW." : "Nothing is pushing on the pin when the button is up, so a small resistor inside the board holds it HIGH. That's the pull-up. Pressing pulls it LOW, so LOW means pressed.",
          hints: [{ arduino: "Use INPUT_PULLUP for the button's pinMode, digitalRead to read it, and if with else to choose.", micropython: "Make the button an input with Pin.PULL_UP, read it with value(), and use if with else to choose.", gpiozero: "Import Button as well as LED. Its is_pressed is True while you press, and if with else can choose." }[k.style], { arduino: `if (digitalRead(${k.num(b)}) == LOW) means "if the button is pressed". Switch the LED on inside its braces, and off inside else.`, micropython: "if button.value() == 0: means \"if the button is pressed\". Switch the LED on under it, and off under else:, all inside while True:.", gpiozero: "if button.is_pressed: switches the LED on under it, and else: switches it off, all inside while True:." }[k.style]], code: code.press(k) },
        { id: "swap", title: "Turn it around", goal: { run: "pressDarkens" }, how: "Change the code so the LED is on until you press the button.", why: "The wiring stays the same. With code in the middle, you decide what a press means.", hints: ["Only two lines need to change places.", "Switch the LED off when the button is pressed, and on when it isn't."], code: code.pressOff(k) },
      ];
    },
    learned: ["An input pin lets code notice the world.", "A pull-up holds a pin HIGH until a button pulls it LOW.", "if and else let code choose."],
    next: "Can you make each press switch the LED on or off, like a real lamp? You'll need to remember what it was doing.",
  },
  {
    id: "knob", name: "Dimmer knob", idea: "Measuring, not just on or off", about: "Turn a knob and the LED follows, from dark to bright.",
    intro: (k) => (k.chip ? "A button is only on or off. A knob gives everything in between. A Raspberry Pi can't measure voltage by itself, so this lab adds a chip that can, and it has more wires than on the other boards." : "A button is only on or off. A knob gives everything in between, and your board can measure it."),
    steps: (k) => [
      lampStep(k.pins.dimmed, k, true),
      ...(k.chip ? [
        { id: "chip", title: "Add the analog chip", goal: { on: "chip" }, how: "Place an MCP3008 across the gap in the middle of the breadboard.", why: "It measures a voltage and sends the answer to the Pi as a number.", hints: ["You'll find Analog chip (MCP3008) under Inputs.", "Its upper legs go in row e and its lower legs in row f. It needs eight free rows side by side."] },
        { id: "chipPower", title: "Power the chip", goal: { on: "chipPower" }, how: "Join VDD and VREF to 3.3V, and both AGND and DGND to GND.", why: "VDD runs the chip. VREF tells it which voltage counts as the top of the scale.", hints: ["Hover each leg to see its name. The notch marks the end with VDD and CH0.", "Use 3.3V and not 5V, because the chip answers at its own voltage and the Pi's pins can't take 5V."] },
        { id: "chipData", title: "Connect its four data wires", goal: { on: "chipData" }, how: "Join CLK to GPIO11, DOUT to GPIO9, DIN to GPIO10 and CS to GPIO8.", why: "CS says \"listen\", CLK keeps the beat, DIN carries the question and DOUT brings back the answer.", hints: ["The four data legs sit side by side, between AGND and DGND.", "In order from AGND: CLK to GPIO11, DOUT to GPIO9, DIN to GPIO10, CS to GPIO8."] },
      ] satisfies Step[] : []),
      { id: "knob", title: "Add a knob", goal: { on: "knob" }, how: "Place a potentiometer on the breadboard, with its three legs in three different rows.", why: "Inside is one long resistor, with a contact that slides along it as you turn.", hints: ["You'll find Potentiometer under Inputs.", "Any three empty rows next to each other will do."] },
      { id: "knobPower", title: "Power its outer legs", goal: { on: "knobPower" }, how: `Join one outer leg to ${k.v} and the other to GND.`, why: `The knob shares the ${k.v} between its two halves, so the middle leg can sit anywhere from 0 to ${k.v}.`, hints: ["The outer legs are the first and the last of the three.", `Which one gets ${k.v} only decides which way is up. Leave the middle leg for the next step.`] },
      { id: "knobPin", title: `Take the middle leg to ${k.chip ? "CH0" : k.say(k.pins.knob)}`, goal: { on: "knobPin" }, how: `Run a wire from the knob's middle leg to ${k.chip ? "the chip's CH0 leg" : k.say(k.pins.knob)}.`, why: k.chip ? "CH0 is the first of the chip's eight inputs." : "Only some pins can measure a voltage. They are called analog pins.", hints: ["The middle leg is the one that moves, so it carries the answer.", k.chip ? "CH0 is on the lower side of the chip, at the end with the notch." : `Hover the board's pins to find ${k.say(k.pins.knob)}.`] },
      { id: "read", title: "Print what the knob says", goal: { run: "readsKnob" }, how: "Write code that reads the knob and prints the number again and again. Press Run, open the Serial monitor and turn the knob.", why: `Looking at the raw numbers first is how engineers check a sensor. Yours go from 0 to ${k.chip ? "1" : k.board.reading}.`,
        hints: [{ arduino: "Use Serial.begin in setup. In loop, read with analogRead and show it with Serial.println.", micropython: "Make an ADC, read it with read_u16(), and print the result inside while True:.", gpiozero: "Import MCP3008 from gpiozero, and print its value inside while True:." }[k.style], { arduino: `Serial.println(analogRead(${k.num(k.pins.knob)})); reads and prints in one line. Add a short delay so it's easy to read.`, micropython: `ADC(${k.num(k.pins.knob)}) is the pin to read. Add a short time.sleep so it's easy to read.`, gpiozero: "MCP3008(0) reads CH0, and .value gives 0 to 1. Add a short sleep so it's easy to read." }[k.style]], code: code.readKnob(k) },
      { id: "dim", title: "Let the knob set the brightness", goal: { run: "knobDims" }, how: "Use the reading to set how bright the LED is. Press Run and turn the knob.", why: "The pin switches on and off hundreds of times a second. The longer it's on each time, the brighter the LED looks. That's PWM.",
        hints: [{ arduino: `analogWrite sets the brightness from 0 to 255, but the reading goes to ${k.board.reading}. map can change one scale into the other.`, micropython: "Make a PWM on the LED's pin. Its duty_u16 takes 0 to 65535, exactly what the knob gives.", gpiozero: "Use PWMLED in place of LED. Its value takes 0 to 1, exactly what the knob gives." }[k.style], { arduino: `int level = map(reading, 0, ${k.board.reading}, 0, 255); then analogWrite(${k.num(k.pins.dimmed)}, level);`, micropython: `led = PWM(Pin(${k.num(k.pins.dimmed)})) at the top, and led.duty_u16(knob.read_u16()) in the loop.`, gpiozero: `led = PWMLED(${k.num(k.pins.dimmed)}) at the top, and led.value = knob.value in the loop.` }[k.style]], code: code.dimKnob(k) },
    ],
    learned: ["A knob splits a voltage, and an analog input measures it.", "Printing readings shows you what a sensor really says.", "PWM dims an LED by switching it very fast."],
    next: "Open the Plotter while you turn the knob, or swap its two outer wires and see which way is up.",
  },
  {
    id: "parking", name: "Parking alarm", idea: "Putting it together", about: "A distance sensor and a buzzer that beeps faster as something gets closer.",
    intro: (k) => `This is what a car does when you reverse. A sensor measures the distance, your code decides, and a buzzer warns.${k.low ? " The sensor speaks at 5V, which is too much for your board's pins, so you'll add two resistors to protect it." : ""}`,
    steps: (k) => [
      { id: "sonar", title: "Add the distance sensor", goal: { on: "sonar" }, how: "Place a distance sensor on the upper half of the breadboard, with its four legs in four different rows.", why: "It sends out a click too high to hear and waits for the echo, like a bat.", hints: ["You'll find Distance sensor (HC-SR04) under Inputs.", "Put its legs in row b on the right. Its body sticks up over the edge, which is fine."] },
      { id: "sonarPower", title: "Power the sensor", goal: { on: "sonarPower" }, how: `Join VCC to ${k.board.rails.five === "5V" ? "5V" : k.say(k.board.rails.five)} and GND to GND.`, why: k.low ? "This sensor needs 5V to work, even though your board's own pins use 3.3V." : "The sensor is a small circuit of its own, so it needs power before it can do anything.", hints: ["Hover a leg to see its name. From the left they are VCC, Trig, Echo and GND.", `Its first leg goes to ${k.say(k.board.rails.five)}, and its last leg to any GND pin.`] },
      { id: "trig", title: `Join Trig to ${k.say(k.pins.trig)}`, goal: { on: "trig" }, how: `Run a wire from Trig to ${k.say(k.pins.trig)}.`, why: "Trig is short for trigger. A short pulse from your code tells the sensor to send a click.", hints: ["Trig is the second leg from the left.", `Click an empty hole in Trig's row, then ${k.say(k.pins.trig)}.`] },
      k.low
        ? { id: "echo", title: "Bring Echo down to 3.3V", goal: { on: "echo" }, how: `Join Echo to a 1 kΩ resistor. Take the other end of that resistor to ${k.say(k.pins.echo)}, and also through a 2 kΩ resistor to GND.`, why: "Echo answers with 5V, which would damage the pin. The two resistors share those 5V, and the point between them sits at about 3.3V.", hints: ["A new resistor is 220 Ω. Click it and type 1k or 2k in the Resistance box.", `Three things meet in one row: the end of the 1 kΩ, the start of the 2 kΩ, and the wire to ${k.say(k.pins.echo)}. Connect that wire last.`] }
        : { id: "echo", title: `Join Echo to ${k.say(k.pins.echo)}`, goal: { on: "echo" }, how: `Run a wire from Echo to ${k.say(k.pins.echo)}.`, why: "Echo goes HIGH until the sound comes back. The longer that takes, the farther away things are.", hints: ["Echo is the third leg from the left.", `Click an empty hole in Echo's row, then ${k.say(k.pins.echo)}. It can't share a pin with Trig.`] },
      { id: "distance", title: "Print the distance", goal: { run: "readsDistance" }, how: "Write code that measures the distance and prints it. Press Run and drag the box in front of the sensor.", why: k.style === "gpiozero" ? "Sound travels about 34 cm in a thousandth of a second. gpiozero times the echo and does the sum for you." : "Sound takes 58 millionths of a second to cover 1 cm there and back, so dividing the time by 58 gives centimetres.",
        hints: [{ arduino: "Send a pulse of 10 microseconds on Trig, then let pulseIn time how long Echo stays HIGH.", micropython: "Send a pulse of 10 microseconds on Trig, then let time_pulse_us time how long Echo stays HIGH.", gpiozero: "gpiozero's DistanceSensor does the pulse and the timing. Its distance is in metres." }[k.style], { arduino: "long us = pulseIn(ECHO, HIGH, 30000); gives the time. Divide it by 58 for centimetres, and print it with Serial.println.", micropython: "us = time_pulse_us(echo, 1, 30000) gives the time. us // 58 is the distance in centimetres.", gpiozero: `sensor = DistanceSensor(echo=${k.num(k.pins.echo)}, trigger=${k.num(k.pins.trig)}, max_distance=4), then print sensor.distance * 100.` }[k.style]], code: code.readDistance(k) },
      { id: "buzzer", title: "Add a buzzer", goal: { on: "sound" }, how: `Place a passive buzzer. Join its long leg to ${k.say(k.pins.buzzer)} and its short leg to GND.`, why: "A passive buzzer is a disc that moves when the voltage changes. Switch it a thousand times a second and you hear a note.", hints: ["You'll find Passive buzzer under Outputs. Its long leg is the left one.", `It needs two wires: the long leg's row to ${k.say(k.pins.buzzer)}, and the short leg's row to GND.`] },
      { id: "beep", title: "Sound the alarm when it's close", goal: { run: "beepsNear" }, how: "Make the buzzer sound when something is closer than 100 cm, and stay silent when it isn't. Press Run and move the box.", why: "This is the whole idea of a smart device: measure, decide, act.",
        hints: [{ arduino: "Compare the distance with if. tone starts a note and noTone stops it.", micropython: "Compare the distance with if. A PWM on the buzzer's pin makes the note, and a duty of 0 silences it.", gpiozero: "Compare the distance with if. TonalBuzzer has play and stop." }[k.style], { arduino: `if (cm < 100) { tone(${k.num(k.pins.buzzer)}, 1000); } else { noTone(${k.num(k.pins.buzzer)}); }`, micropython: "buzzer.freq(1000) sets the note. buzzer.duty_u16(32768) sounds it and buzzer.duty_u16(0) stops it.", gpiozero: 'buzzer.play("A5") sounds it, and buzzer.stop() stops it.' }[k.style]], code: code.beepNear(k) },
      { id: "faster", title: "Beep faster as it gets closer", goal: { run: "beepsFaster" }, how: "Turn the long note into short beeps, and make the pause between them depend on the distance.", why: "The number you measured now sets the rhythm. A small distance gives a short pause, so the beeps speed up.",
        hints: ["Sound the buzzer for a moment, stop it, then wait. How long you wait is what changes.", k.style === "arduino" ? "delay(cm * 5); waits half a second at 100 cm, and only 50 ms at 10 cm." : `${k.style === "gpiozero" ? "sleep" : "time.sleep"}(cm * 0.005) waits half a second at 100 cm, and only 0.05 at 10 cm.`], code: code.beepFaster(k) },
    ],
    learned: ["Measure, decide, act: that's how smart devices work.", "A reading can set the timing of your code, not just switch things.", "Parts can work at different voltages, so check before you join them."],
    next: "Add the LED from Lab 3 and make it flash along with the beeps.",
  },
];
export const labOf = (id: string | undefined) => LABS.find((l) => l.id === id) ?? planLab(id);
export const labNumber = (id: string) => LABS.findIndex((l) => l.id === id) + 1;
/** The steps of this project's lab, written for the board and language on the bench. */
export const stepsOf = (doc: ProjectDoc): Step[] => labOf(doc.lab?.id)?.steps(kitOf(doc)) ?? [];

/** An empty bench for a lab. Lab 2's circuit is added in start.ts. */
export function bareLab(id: string, board: string, language?: Language): ProjectDoc {
  const base = newProjectDoc(board), d = language ? speak(base, language) : base, lang = d.files[0].language;
  return { ...d, lab: { id, done: [] }, files: [{ ...d.files[0], content: code.labStart(labNumber(id), lang) }] };
}
