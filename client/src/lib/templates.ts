import type { Part, PinRef, ProjectDoc, Wire } from "@protolab/shared";
import { BLACK, SIGNALS } from "../workbench/edit";
import { BLINK_CODE, newProjectDoc } from "./starter";

export interface Template { name: string; about: string; doc(): ProjectDoc }
const [YELLOW, BLUE, GREEN, ORANGE] = SIGNALS;
const BB = { x: -3, y: -26 }, ROW: Record<string, number> = { a: 5, b: 6, c: 7, d: 8, e: 9, f: 12 };

/** Places parts by the hole their first leg goes in, and wires written as "uno.D13 > c9". */
function build(code: string, parts: [id: string, type: string, hole: string, props?: Part["props"]][], wires: [string, string][]): ProjectDoc {
  const base = newProjectDoc();
  const ref = (s: string): PinRef => { const [p, pin] = s.split("."); return pin ? { part: p, pin } : { part: "breadboard", pin: s }; };
  return {
    ...base,
    files: [{ ...base.files[0], content: code }],
    parts: [...base.parts, ...parts.map(([id, type, h, props = {}]): Part => ({ id, type, x: BB.x + 1 + Number(h.slice(1)), y: BB.y + ROW[h[0]], rotation: 0, props }))],
    wires: wires.map(([path, color], i): Wire => { const [a, b] = path.split(" > "); return { id: `wire-${i + 1}`, from: ref(a), to: ref(b), color, bends: [] }; }),
  };
}

export const TEMPLATES: Template[] = [
  {
    name: "Blink", about: "One LED on pin 13. The best place to start.",
    doc: () => build(BLINK_CODE, [["r1", "resistor", "a9", { ohms: 220 }], ["led1", "led", "e13", { color: "red" }]], [["uno.D13 > c9", YELLOW], ["b14 > uno.GND3", BLACK]]),
  },
  {
    name: "Button and LED", about: "Read a button with INPUT_PULLUP and switch an LED.",
    doc: () => build(`// Hold the button to light the LED.
const int BUTTON = 2;
const int LED = 9;

void setup() {
  pinMode(BUTTON, INPUT_PULLUP);  // reads HIGH until pressed
  pinMode(LED, OUTPUT);
}

void loop() {
  if (digitalRead(BUTTON) == LOW) {
    digitalWrite(LED, HIGH);
  } else {
    digitalWrite(LED, LOW);
  }
}
`, [["r1", "resistor", "a5", { ohms: 220 }], ["led1", "led", "e9", { color: "green" }], ["button1", "pushbutton", "e22"]],
    [["uno.D9 > c5", GREEN], ["b10 > bn6", BLACK], ["uno.D2 > j22", BLUE], ["j24 > bn19", BLACK], ["bn8 > uno.GND3", BLACK]]),
  },
  {
    name: "Fading LED", about: "Use analogWrite (PWM) to dim an LED smoothly.",
    doc: () => build(`// Fades an LED up and down with PWM.
const int LED = 9;
int brightness = 0;
int step = 5;

void setup() {
  pinMode(LED, OUTPUT);
}

void loop() {
  analogWrite(LED, brightness);
  brightness = brightness + step;
  if (brightness <= 0 || brightness >= 255) {
    step = -step;
  }
  delay(20);
}
`, [["r1", "resistor", "a9", { ohms: 220 }], ["led1", "led", "e13", { color: "blue" }]], [["uno.D9 > c9", BLUE], ["b14 > uno.GND3", BLACK]]),
  },
  {
    name: "Traffic light", about: "Three LEDs and a repeating sequence of states.",
    doc: () => build(`// Green, yellow, red, repeat.
const int RED = 12;
const int YELLOW = 11;
const int GREEN = 10;

void setup() {
  pinMode(RED, OUTPUT);
  pinMode(YELLOW, OUTPUT);
  pinMode(GREEN, OUTPUT);
}

void show(int pin, int ms) {
  digitalWrite(RED, pin == RED);
  digitalWrite(YELLOW, pin == YELLOW);
  digitalWrite(GREEN, pin == GREEN);
  delay(ms);
}

void loop() {
  show(GREEN, 2000);
  show(YELLOW, 700);
  show(RED, 2000);
}
`, [
      ["r1", "resistor", "a3", { ohms: 220 }], ["red", "led", "e7", { color: "red" }],
      ["r2", "resistor", "a12", { ohms: 220 }], ["yellow", "led", "e16", { color: "yellow" }],
      ["r3", "resistor", "a21", { ohms: 220 }], ["green", "led", "e25", { color: "green" }],
    ], [["uno.D12 > c3", ORANGE], ["uno.D11 > c12", YELLOW], ["uno.D10 > c21", GREEN], ["b8 > bn4", BLACK], ["b17 > bn13", BLACK], ["b26 > bn21", BLACK], ["bn8 > uno.GND3", BLACK]]),
  },
];
