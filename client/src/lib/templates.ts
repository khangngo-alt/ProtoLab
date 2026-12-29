import type { Part, PinRef, ProjectDoc, Wire } from "@protolab/shared";
import { BLACK, RED, SIGNALS } from "../workbench/edit";
import { BLINK_CODE, newProjectDoc } from "./starter";

export interface Template { name: string; about: string; doc(): ProjectDoc }
const [YELLOW, BLUE, GREEN, ORANGE] = SIGNALS;
const BB = { x: -3, y: -26 }, ROW: Record<string, number> = { a: 5, b: 6, c: 7, d: 8, e: 9, f: 12, g: 13, h: 14, i: 15, j: 16 };
type Bends = Wire["bends"];
/** Takes a wire from the lower header around the right side of the Uno, so it doesn't cover the board. */
const around = (x: number, lane: number): Bends => [{ x, y: 21.6 + lane }, { x: 28 + lane, y: 21.6 + lane }, { x: 28 + lane, y: -3 }];

/** Places parts by the hole their first leg goes in, and wires written as "uno.D13 > c9". */
function build(code: string, parts: [id: string, type: string, hole: string, props?: Part["props"]][], wires: [path: string, color: string, bends?: Bends][]): ProjectDoc {
  const base = newProjectDoc();
  const ref = (s: string): PinRef => { const [p, pin] = s.split("."); return pin ? { part: p, pin } : { part: "breadboard", pin: s }; };
  return {
    ...base,
    files: [{ ...base.files[0], content: code }],
    parts: [...base.parts, ...parts.map(([id, type, h, props = {}]): Part => ({ id, type, x: BB.x + 1 + Number(h.slice(1)), y: BB.y + ROW[h[0]], rotation: 0, props }))],
    wires: wires.map(([path, color, bends = []], i): Wire => { const [a, b] = path.split(" > "); return { id: `wire-${i + 1}`, from: ref(a), to: ref(b), color, bends }; }),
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
  {
    name: "Dimmer knob", about: "Turn a potentiometer to set an LED's brightness, and watch it on the plotter.",
    doc: () => build(`// The knob sets the brightness. Open the Plotter to see it move.
const int KNOB = A0;
const int LED = 9;

void setup() {
  pinMode(LED, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  int reading = analogRead(KNOB);               // 0 to 1023
  int level = map(reading, 0, 1023, 0, 255);    // analogWrite wants 0 to 255
  analogWrite(LED, level);
  Serial.println(reading);
  delay(20);
}
`, [["r1", "resistor", "a5", { ohms: 220 }], ["led1", "led", "e9", { color: "green" }], ["knob1", "potentiometer", "b22", { ohms: 10_000, turn: 0.5 }]],
    [["uno.D9 > c5", GREEN], ["b10 > bn6", BLACK], ["d22 > bn18", BLACK], ["uno.GND3 > bn8", BLACK], ["uno.5V > bp24", RED, around(15, 1.4)], ["e24 > bp21", RED], ["uno.A0 > e23", BLUE, around(20, 0)]]),
  },
  {
    name: "Night light", about: "A light sensor switches an LED on when it gets dark.",
    doc: () => build(`// Lights the LED when the room gets dark. Drag the slider above the sensor.
const int SENSOR = A0;
const int LED = 9;
const int DARK = 300;   // raise this to switch on sooner

void setup() {
  pinMode(LED, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  int light = analogRead(SENSOR);   // higher means brighter
  if (light < DARK) {
    digitalWrite(LED, HIGH);
  } else {
    digitalWrite(LED, LOW);
  }
  Serial.println(light);
  delay(50);
}
`, [["r1", "resistor", "a5", { ohms: 220 }], ["led1", "led", "e9", { color: "yellow" }], ["sensor1", "ldr", "d20"], ["r2", "resistor", "a22", { ohms: 10_000 }]],
    [["uno.D9 > c5", GREEN], ["b10 > bn6", BLACK], ["e26 > bn21", BLACK], ["uno.GND3 > bn8", BLACK], ["uno.5V > bp24", RED, around(15, 1.4)], ["e20 > bp17", RED], ["uno.A0 > e22", BLUE, around(20, 0)]]),
  },
  {
    name: "Digit counter", about: "A 7-segment display counts from 0 to 9.",
    doc: () => build(`// Counts 0 to 9 on a common cathode 7-segment display.
const int PINS[7] = {2, 3, 4, 5, 6, 7, 8};   // segments a, b, c, d, e, f, g

// One row per digit. 1 lights that segment.
const byte DIGITS[10][7] = {
  {1, 1, 1, 1, 1, 1, 0},  // 0
  {0, 1, 1, 0, 0, 0, 0},  // 1
  {1, 1, 0, 1, 1, 0, 1},  // 2
  {1, 1, 1, 1, 0, 0, 1},  // 3
  {0, 1, 1, 0, 0, 1, 1},  // 4
  {1, 0, 1, 1, 0, 1, 1},  // 5
  {1, 0, 1, 1, 1, 1, 1},  // 6
  {1, 1, 1, 0, 0, 0, 0},  // 7
  {1, 1, 1, 1, 1, 1, 1},  // 8
  {1, 1, 1, 1, 0, 1, 1},  // 9
};

void setup() {
  for (int i = 0; i < 7; i++) {
    pinMode(PINS[i], OUTPUT);
  }
}

void show(int digit) {
  for (int i = 0; i < 7; i++) {
    digitalWrite(PINS[i], DIGITS[digit][i]);
  }
}

void loop() {
  for (int digit = 0; digit < 10; digit++) {
    show(digit);
    delay(1000);
  }
}
`, [
      ["digit1", "seven-segment", "d14", { common: "cathode" }],
      ["rg", "resistor", "c10", { ohms: 220 }], ["rf", "resistor", "b11", { ohms: 220 }], ["ra", "resistor", "c17", { ohms: 220 }], ["rb", "resistor", "b18", { ohms: 220 }],
      ["re", "resistor", "i10", { ohms: 220 }], ["rd", "resistor", "j11", { ohms: 220 }], ["rc", "resistor", "i17", { ohms: 220 }],
    ], [
      ["uno.D2 > e21", GREEN], ["uno.D3 > e22", BLUE], ["uno.D4 > j21", ORANGE], ["uno.D5 > g11", YELLOW], ["uno.D6 > j10", GREEN], ["uno.D7 > e11", BLUE], ["uno.D8 > e10", ORANGE],
      ["j16 > bn13", BLACK], ["bn8 > uno.GND3", BLACK],
    ]),
  },
];
