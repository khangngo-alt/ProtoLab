import type { Part, PinRef, ProjectDoc, Wire } from "@protolab/shared";
import { makeShape, MM } from "../bench3d/shapes/kinds";
import { BLACK, RED, SIGNALS } from "../workbench/edit";
import { BLINK_CODE, newProjectDoc } from "./starter";

/** How hard a circuit is to wire up and get working by hand, not how long its code is. */
export type Level = "Beginner" | "Intermediate" | "Advanced";
export const LEVELS: { level: Level; about: string }[] = [
  { level: "Beginner", about: "LEDs, resistors and a button. Good first circuits to wire yourself." },
  { level: "Intermediate", about: "Sensors, sound and movement. More wires, and each part has its own rules." },
  { level: "Advanced", about: "Many wires, parts that share pins, or a second power supply. One wire in the wrong place and it won't work." },
];
export interface Template { name: string; about: string; level: Level; doc(): ProjectDoc }
const [YELLOW, BLUE, GREEN, ORANGE] = SIGNALS;
const BB = { x: -3, y: -26 }, ROW: Record<string, number> = { a: 5, b: 6, c: 7, d: 8, e: 9, f: 12, g: 13, h: 14, i: 15, j: 16 };
type Bends = Wire["bends"];
/** Takes a wire from the lower header around the right side of the Uno, so it doesn't cover the board. */
const around = (x: number, lane: number): Bends => [{ x, y: 21.6 + lane }, { x: 28 + lane, y: 21.6 + lane }, { x: 28 + lane, y: -3 }];

/** Places parts by the hole their first leg goes in, or at "x,y" on the grid, and wires written as "uno.D13 > c9". */
function build(code: string | { cpp: string; python: string }, parts: [id: string, type: string, hole: string, props?: Part["props"], rotation?: Part["rotation"]][], wires: [path: string, color: string, bends?: Bends][], board = "arduino-uno"): ProjectDoc {
  const base = newProjectDoc(board);
  const ref = (s: string): PinRef => { const [p, pin] = s.split("."); return pin ? { part: p, pin } : { part: "breadboard", pin: s }; };
  return {
    ...base,
    files: typeof code === "string" ? [{ ...base.files[0], content: code }] : [{ name: "sketch.ino", language: "cpp", content: code.cpp }, { name: "main.py", language: "python", content: code.python }],
    parts: [...base.parts, ...parts.map(([id, type, h, props = {}, rotation = 0]): Part => {
      const [x, y] = h.includes(",") ? h.split(",").map(Number) : [BB.x + 1 + Number(h.slice(1)), BB.y + ROW[h[0]]];
      return { id, type, x, y, rotation, props };
    })],
    wires: wires.map(([path, color, bends = []], i): Wire => { const [a, b] = path.split(" > "); return { id: `wire-${i + 1}`, from: ref(a), to: ref(b), color, bends }; }),
  };
}

const PICO = "raspberry-pi-pico";
/** A bend at a spot on the breadboard, counted from its corner. */
const on = (x: number, y: number) => ({ x: BB.x + x, y: BB.y + y });
/** From the Pico's 3V3 pin around the left side to the + rail at the bottom. */
const PICO_POWER: [string, string, Bends] = ["a5 > bp1", RED, [on(6, -1.4), on(-1.6, -1.4), on(-1.6, 20)]];

const ESP = "esp32-devkit";
/** From the ESP32's 3V3 pin around the left side to the + rail at the top. */
const ESP_POWER: [string, string, Bends] = ["j1 > tp1", RED, [on(2, 17.4), on(-1.6, 17.4), on(-1.6, 2)]];

const PI = "raspberry-pi-4";
/** Reaches the row of header pins that is farther from the breadboard, passing between two pins of the nearer one. */
const past = (x: number): Bends => [{ x, y: -3 }, { x, y: 1 }];

export const TEMPLATES: Template[] = [
  {
    name: "Blink", level: "Beginner", about: "One LED on pin 13. The best place to start.",
    doc: () => build(BLINK_CODE, [["r1", "resistor", "a9", { ohms: 220 }], ["led1", "led", "e13", { color: "red" }]], [["uno.D13 > c9", YELLOW], ["b14 > uno.GND3", BLACK]]),
  },
  {
    name: "Button and LED", level: "Beginner", about: "Read a button with INPUT_PULLUP and switch an LED.",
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
    name: "Fading LED", level: "Beginner", about: "Use analogWrite (PWM) to dim an LED smoothly.",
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
    name: "PWM explorer", level: "Beginner", about: "One LED at four brightnesses. Open the Signals tab to see how the pin does it.",
    doc: () => build(`// The LED gets brighter in four steps.
// Run it, then open the Signals tab and zoom in on pin 9.
const int LED = 9;

void setup() {
  pinMode(LED, OUTPUT);
}

void loop() {
  // The pin is only ever HIGH or LOW. It switches 490 times a
  // second, and the longer it stays HIGH, the brighter it looks.
  analogWrite(LED, 64);   // HIGH 25% of the time
  delay(2000);
  analogWrite(LED, 128);  // 50%
  delay(2000);
  analogWrite(LED, 191);  // 75%
  delay(2000);
  analogWrite(LED, 255);  // 100%, so it never goes LOW
  delay(2000);
}
`, [["r1", "resistor", "a9", { ohms: 220 }], ["led1", "led", "e13", { color: "yellow" }]], [["uno.D9 > c9", GREEN], ["b14 > uno.GND3", BLACK]]),
  },
  {
    name: "Traffic light", level: "Beginner", about: "Three LEDs and a repeating sequence of states.",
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
    name: "Dimmer knob", level: "Intermediate", about: "Turn a potentiometer to set an LED's brightness, and watch it on the plotter.",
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
    name: "Night light", level: "Intermediate", about: "A light sensor switches an LED on when it gets dark.",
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
    name: "Digit counter", level: "Advanced", about: "A 7-segment display counts from 0 to 9.",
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
  {
    name: "Parking sensor", level: "Intermediate", about: "Beeps faster as something gets closer. Drag the object in front of the sensor.",
    doc: () => build(`// Beeps faster as something gets closer.
const int TRIG = 9;
const int ECHO = 10;
const int BUZZER = 8;

void setup() {
  pinMode(TRIG, OUTPUT);
  pinMode(ECHO, INPUT);
  pinMode(BUZZER, OUTPUT);
  Serial.begin(9600);
}

// Sends a ping and turns the echo's time into centimetres.
long readDistance() {
  digitalWrite(TRIG, LOW);
  delayMicroseconds(2);
  digitalWrite(TRIG, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG, LOW);
  long us = pulseIn(ECHO, HIGH, 30000);  // gives up after 30 ms
  if (us == 0) {
    return 400;  // nothing in range
  }
  return us / 58;  // sound takes 58 us per cm, there and back
}

void loop() {
  long cm = readDistance();
  Serial.println(cm);
  if (cm < 10) {
    tone(BUZZER, 1000);  // very close: one long note
    delay(100);
  } else if (cm < 100) {
    tone(BUZZER, 1000);
    delay(60);
    noTone(BUZZER);
    delay(cm * 5);  // closer means a shorter pause
  } else {
    noTone(BUZZER);
    delay(100);
  }
}
`, [["sonar1", "hc-sr04", "b6"], ["buzzer1", "buzzer-passive", "c21"]],
    [["uno.D9 > e7", GREEN], ["uno.D10 > e8", BLUE], ["e9 > bn7", BLACK], ["e6 > bp4", RED], ["uno.D8 > e21", ORANGE], ["e24 > bn19", BLACK], ["uno.GND3 > bn8", BLACK], ["uno.5V > bp24", RED, around(15, 1.4)]]),
  },
  {
    name: "Servo gate", level: "Intermediate", about: "Press the button and a barrier lifts, waits, and comes down again. Opens in 3D.",
    doc: () => {
      const made = build(`// The button opens the gate for 3 seconds.
#include <Servo.h>

const int BUTTON = 2;
const int CLOSED = 90;  // the arm lies flat
const int OPEN = 0;     // the arm points up

Servo gate;

void setup() {
  pinMode(BUTTON, INPUT_PULLUP);  // reads HIGH until pressed
  gate.attach(9);
  gate.write(CLOSED);
}

void loop() {
  if (digitalRead(BUTTON) == LOW) {
    gate.write(OPEN);
    delay(3000);
    gate.write(CLOSED);
  }
}
`, [["servo1", "servo", "-13,-11", { shaft: "sideways" }], ["button1", "pushbutton", "e22"]],
      [["uno.D9 > servo1.SIG", ORANGE, [{ x: 8, y: -3 }, { x: -9, y: -4 }]], ["servo1.VCC > bp1", RED], ["servo1.GND > bn1", BLACK, [{ x: -9, y: -7.5 }]], ["uno.D2 > j22", BLUE], ["j24 > bn19", BLACK], ["uno.GND3 > bn8", BLACK], ["uno.5V > bp24", RED, around(15, 1.4)]]);
      // The servo lies on a post, with its shaft towards you.
      return { ...made, shapes: [{ ...makeShape("block", -12 * MM, -15.3 * MM), id: "post1", w: 26, d: 28, h: 20, carries: ["servo1"] }, { ...makeShape("arm", 0, 0), id: "barrier1", w: 90, d: 8, color: "#d8574f", spin: 180, holes: [{ id: "shaft", on: "top", round: true, x: -40, y: 0, w: 5, h: 5 }], mount: { part: "servo1", hole: "shaft" } }] };
    },
  },
  {
    name: "Knob-controlled servo", level: "Intermediate", about: "Turn the knob and the servo arm follows it.",
    doc: () => build(`// The servo arm follows the knob.
#include <Servo.h>

Servo arm;
const int KNOB = A0;

void setup() {
  arm.attach(9);
}

void loop() {
  int reading = analogRead(KNOB);  // 0 to 1023
  int angle = map(reading, 0, 1023, 0, 180);  // a servo wants 0 to 180
  arm.write(angle);
  delay(15);
}
`, [["servo1", "servo", "-13,-11"], ["knob1", "potentiometer", "b22", { ohms: 10_000, turn: 0.5 }]],
    [["uno.D9 > servo1.SIG", ORANGE, [{ x: 8, y: -3 }, { x: -9, y: -4 }]], ["servo1.VCC > bp1", RED], ["servo1.GND > bn1", BLACK, [{ x: -9, y: -7.5 }]], ["d22 > bn18", BLACK], ["uno.GND3 > bn8", BLACK], ["uno.5V > bp24", RED, around(15, 1.4)], ["e24 > bp21", RED], ["uno.A0 > e23", BLUE, around(20, 0)]]),
  },
  {
    name: "Motion alarm", level: "Intermediate", about: "A light and a buzzer go off when something moves. Press Wave at it once it has warmed up.",
    doc: () => build(`// Sounds the alarm when something moves.
const int SENSOR = 4;
const int LED = 9;
const int BUZZER = 8;

void setup() {
  pinMode(SENSOR, INPUT);
  pinMode(LED, OUTPUT);
  pinMode(BUZZER, OUTPUT);
  Serial.begin(9600);
  Serial.println("Warming up. Keep still.");
  delay(5000);  // a real sensor needs up to a minute
  Serial.println("Ready");
}

void loop() {
  if (digitalRead(SENSOR) == HIGH) {
    Serial.println("Something moved!");
    digitalWrite(LED, HIGH);
    digitalWrite(BUZZER, HIGH);
    delay(150);
    digitalWrite(BUZZER, LOW);
    delay(150);
  } else {
    digitalWrite(LED, LOW);
    delay(50);
  }
}
`, [["sensor1", "pir", "b4"], ["r1", "resistor", "a12", { ohms: 220 }], ["led1", "led", "e16", { color: "red" }], ["buzzer1", "buzzer-active", "c23"]],
    [["uno.D4 > e5", BLUE], ["e4 > bp2", RED], ["e6 > bn4", BLACK], ["uno.D9 > c12", GREEN], ["b17 > bn14", BLACK], ["uno.D8 > e23", ORANGE], ["e26 > bn21", BLACK], ["uno.GND3 > bn8", BLACK], ["uno.5V > bp24", RED, around(15, 1.4)]]),
  },
  {
    name: "Motor with a wheel", level: "Intermediate", about: "A knob sets how fast a wheel turns. Opens in 3D.",
    doc: () => {
      const made = build(`// The knob sets the speed of the wheel.
const int KNOB = A0;
const int MOTOR = 9;  // goes to the transistor

void setup() {
  pinMode(MOTOR, OUTPUT);
}

void loop() {
  int reading = analogRead(KNOB);              // 0 to 1023
  int speed = map(reading, 0, 1023, 0, 255);
  analogWrite(MOTOR, speed);
  delay(20);
}
`, [["r1", "resistor", "a10", { ohms: 1000 }], ["switch1", "npn", "c13"], ["knob1", "potentiometer", "b22", { ohms: 10_000, turn: 0.6 }], ["motor1", "dc-motor", "41,-10"], ["battery1", "battery-aa", "51,-16", { cells: "4" }]],
      [["uno.D9 > c10", YELLOW], ["e13 > bn11", BLACK], ["e15 > motor1.1", BLUE, [on(16, 11), on(39, 11)]], ["battery1.+ > motor1.2", RED, [{ x: 48, y: -15 }]], ["battery1.- > bn25", BLACK, [{ x: 60, y: -18 }, { x: 60, y: -3 }, { x: 29, y: -3 }]], ["uno.GND3 > bn8", BLACK],
        ["d22 > bn18", BLACK], ["uno.5V > e24", RED, around(15, 1.4)], ["uno.A0 > e23", BLUE, around(20, 0)]]);
      // The motor stands on a block, so that the wheel clears the table.
      return { ...made, shapes: [{ ...makeShape("block", 42 * MM, -12.2 * MM), id: "stand1", w: 24, d: 14, h: 24, carries: ["motor1"] }, { ...makeShape("wheel", 0, 0), id: "wheel1", w: 50, d: 50, color: "#e8a13a", holes: [{ id: "shaft", on: "top", round: true, x: 0, y: 0, w: 5, h: 5 }, ...[[14, 0], [0, 14], [-14, 0], [0, -14]].map(([x, y], i) => ({ id: `spoke${i + 1}`, on: "top" as const, round: true, x, y, w: 12, h: 12 }))], mount: { part: "motor1", hole: "shaft" } }] };
    },
  },
  {
    name: "Transistor fan", level: "Beginner", about: "A pin can't run a motor, but it can switch a transistor that does. The fan's power comes from AA batteries.",
    doc: () => build(`// Runs a fan for 3 seconds, then rests for 2.
const int FAN = 9;  // to the transistor, through the resistor

void setup() {
  pinMode(FAN, OUTPUT);
}

void loop() {
  digitalWrite(FAN, HIGH);  // a small current opens the transistor
  delay(3000);
  digitalWrite(FAN, LOW);
  delay(2000);
}
`, [["r1", "resistor", "a10", { ohms: 1000 }], ["switch1", "npn", "c13"], ["fan1", "dc-motor", "36,-10"], ["battery1", "battery-aa", "46,-16", { cells: "4" }]],
    [["uno.D9 > c10", YELLOW], ["e13 > bn11", BLACK], ["e15 > fan1.2", BLUE, [on(16, 11), on(33, 11), { x: 33, y: -7 }, { x: 38, y: -7 }]], ["battery1.+ > fan1.1", RED, [{ x: 42, y: -18 }, { x: 42, y: -5 }, { x: 36, y: -5 }]], ["battery1.- > bn25", BLACK, [{ x: 55, y: -18 }, { x: 55, y: -3 }, { x: 29, y: -3 }]], ["uno.GND3 > bn8", BLACK]]),
  },
  {
    name: "Stepper dial", level: "Intermediate", about: "Press a number on the remote, and the pointer turns to it. 0 is at the top, and 5 is at the bottom.",
    doc: () => build(`// The pointer turns to the number you press on the remote.
#include <IRremote.hpp>
#include <Stepper.h>

const int REMOTE = 2;
const int ONE_TURN = 2048;  // steps
Stepper motor(ONE_TURN, 8, 10, 9, 11);  // IN1, IN3, IN2, IN4

// What the buttons 0 to 9 send.
const int BUTTONS[10] = {22, 12, 24, 94, 8, 28, 90, 66, 82, 74};
int place = 0;  // where the pointer is, in steps

void setup() {
  motor.setSpeed(12);  // turns a minute
  IrReceiver.begin(REMOTE);
  Serial.begin(9600);
}

void turnTo(int number) {
  int target = number * ONE_TURN / 10;  // ten numbers in one turn
  motor.step(target - place);  // a minus sign turns it back
  place = target;
}

void loop() {
  if (IrReceiver.decode()) {
    int button = IrReceiver.decodedIRData.command;
    for (int number = 0; number < 10; number++) {
      if (button == BUTTONS[number]) {
        Serial.println(number);
        turnTo(number);
      }
    }
    IrReceiver.resume();  // ready for the next press
  }
}
`, [["remote1", "ir-receiver", "c5"], ["driver1", "uln2003", "36,-24"], ["dial1", "stepper", "58,-11"]],
    [["uno.D2 > e5", GREEN], ["e6 > bn4", BLACK], ["e7 > bp5", RED], ["uno.GND3 > bn8", BLACK], ["uno.5V > bp24", RED, around(15, 1.4)],
      ["uno.D8 > driver1.IN1", YELLOW, [{ x: 17, y: -4 }, { x: 31, y: -4 }, { x: 31, y: -21 }]], ["uno.D9 > driver1.IN2", BLUE, [{ x: 16, y: -3.4 }, { x: 32, y: -3.4 }, { x: 32, y: -20 }]], ["uno.D10 > driver1.IN3", GREEN, [{ x: 15, y: -2.8 }, { x: 33, y: -2.8 }, { x: 33, y: -19 }]], ["uno.D11 > driver1.IN4", ORANGE, [{ x: 14, y: -2.2 }, { x: 34, y: -2.2 }, { x: 34, y: -18 }]],
      ["bn25 > driver1.-", BLACK, [{ x: 30, y: -7 }, { x: 30, y: -15 }]], ["bp25 > driver1.+", RED, [{ x: 29.4, y: -6 }, { x: 29.4, y: -14 }]],
      ["driver1.OUT1 > dial1.1", BLUE, [{ x: 55, y: -21 }, { x: 55, y: -6 }, { x: 58, y: -6 }]], ["driver1.OUT2 > dial1.2", ORANGE, [{ x: 54.2, y: -20 }, { x: 54.2, y: -7 }, { x: 59, y: -7 }]], ["driver1.OUT3 > dial1.3", YELLOW, [{ x: 53.4, y: -19 }, { x: 53.4, y: -8 }, { x: 60, y: -8 }]], ["driver1.OUT4 > dial1.4", GREEN, [{ x: 52.6, y: -18 }, { x: 52.6, y: -9 }, { x: 61, y: -9 }]], ["driver1.COM > dial1.5", RED, [{ x: 51.8, y: -17 }, { x: 51.8, y: -10 }, { x: 62, y: -10 }]]]),
  },
  {
    name: "Temperature fan", level: "Advanced", about: "A battery-powered fan starts when the room gets hot. Drag the temperature up to 28 °C.",
    doc: () => build(`// Runs a fan when it gets hot.
#include <DHT.h>

DHT dht(2, DHT11);
const int SPEED = 9;  // ENA on the motor driver
const int IN1 = 8;
const int IN2 = 7;
const int HOT = 28;  // degrees C

void setup() {
  pinMode(SPEED, OUTPUT);
  pinMode(IN1, OUTPUT);
  pinMode(IN2, OUTPUT);
  digitalWrite(IN1, HIGH);  // these two set the direction
  digitalWrite(IN2, LOW);
  dht.begin();
  Serial.begin(9600);
}

void loop() {
  float temperature = dht.readTemperature();
  if (isnan(temperature)) {
    Serial.println("Can't read the sensor. Check its wires.");
  } else {
    Serial.println(temperature);
    if (temperature >= HOT) {
      analogWrite(SPEED, 220);  // 0 is off, 255 is full speed
    } else {
      analogWrite(SPEED, 0);
    }
  }
  delay(2000);  // the sensor needs 2 seconds between readings
}
`, [["climate1", "dht", "b5", { kind: "DHT11" }], ["r1", "resistor", "c6", { ohms: 10_000 }], ["driver1", "l298n", "44,-25", { ena: "off", enb: "on" }], ["fan1", "dc-motor", "35,-12"], ["battery1", "battery-9v", "44,1"]],
    [["uno.D2 > e6", GREEN], ["e5 > bp3", RED], ["e8 > bn5", BLACK], ["e10 > bp8", RED], ["uno.GND3 > bn8", BLACK], ["uno.5V > bp24", RED, around(15, 1.4)],
      ["uno.D9 > driver1.ENA", YELLOW, [{ x: 20, y: -4 }, { x: 50, y: -4 }]], ["uno.D8 > driver1.IN1", BLUE, [{ x: 22, y: -3 }, { x: 52, y: -3 }]], ["uno.D7 > driver1.IN2", ORANGE, [{ x: 24, y: -2 }, { x: 54, y: -2 }]],
      ["driver1.OUT1 > fan1.1", GREEN, [{ x: 40, y: -21 }, { x: 40, y: -9.5 }]], ["driver1.OUT2 > fan1.2", BLUE], ["battery1.+ > driver1.12V", RED], ["battery1.- > driver1.GND", BLACK], ["driver1.GND > bn25", BLACK, [{ x: 42, y: -6 }]]]),
  },
  {
    name: "Weather screen", level: "Intermediate", about: "Shows the temperature and humidity on a small LCD. Drag the sliders above the sensor.",
    doc: () => build(`// Shows the temperature and humidity on an LCD.
#include <Wire.h>
#include <LiquidCrystal_I2C.h>
#include <DHT.h>

LiquidCrystal_I2C lcd(0x27, 16, 2);  // address, columns, rows
DHT dht(2, DHT11);

void setup() {
  lcd.init();
  lcd.backlight();
  dht.begin();
}

void loop() {
  float temperature = dht.readTemperature();
  float humidity = dht.readHumidity();
  lcd.clear();
  if (isnan(temperature)) {
    lcd.print("Check the sensor");
  } else {
    lcd.print("Temp: ");
    lcd.print(temperature, 1);  // one decimal place
    lcd.print((char)223);       // the degree sign on this screen
    lcd.print("C");
    lcd.setCursor(0, 1);        // column 0, second row
    lcd.print("Humidity: ");
    lcd.print(humidity, 0);
    lcd.print("%");
  }
  delay(2000);  // the sensor needs 2 seconds between readings
}
`, [["climate1", "dht", "b5", { kind: "DHT11" }], ["r1", "resistor", "c6", { ohms: 10_000 }], ["lcd1", "lcd-i2c", "35,4", { address: "0x27", contrast: 0.6 }]],
    [["uno.D2 > e6", GREEN], ["e5 > bp3", RED], ["e8 > bn5", BLACK], ["e10 > bp8", RED], ["uno.GND3 > bn8", BLACK], ["uno.5V > bp24", RED, around(15, 1.4)],
      ["bn25 > lcd1.GND", BLACK, [{ x: 32.6, y: -7 }, { x: 32.6, y: 4 }]], ["bp25 > lcd1.VCC", RED, [{ x: 31.8, y: -6 }, { x: 31.8, y: 5 }]],
      ["uno.A4 > lcd1.SDA", BLUE, [{ x: 24, y: 22.3 }, { x: 31, y: 22.3 }, { x: 31, y: 6 }]], ["uno.A5 > lcd1.SCL", YELLOW, [{ x: 25, y: 21.6 }, { x: 30.2, y: 21.6 }, { x: 30.2, y: 7 }]]]),
  },
  {
    name: "Distance display", level: "Intermediate", about: "Shows how far away something is as a big number and a bar. Drag the object in front of the sensor.",
    doc: () => build(`// Shows a distance as a number and a bar on an OLED screen.
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>

Adafruit_SSD1306 display(128, 64, &Wire, -1);
const int TRIG = 9;
const int ECHO = 10;

void setup() {
  pinMode(TRIG, OUTPUT);
  pinMode(ECHO, INPUT);
  display.begin(SSD1306_SWITCHCAPVCC, 0x3C);
  display.setTextColor(SSD1306_WHITE);
}

// Sends a ping and turns the echo's time into centimetres.
long readDistance() {
  digitalWrite(TRIG, LOW);
  delayMicroseconds(2);
  digitalWrite(TRIG, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG, LOW);
  long us = pulseIn(ECHO, HIGH, 30000);  // gives up after 30 ms
  return us / 58;  // 0 means no echo came back
}

void loop() {
  long cm = readDistance();
  display.clearDisplay();
  display.setCursor(0, 0);
  if (cm == 0) {
    display.setTextSize(2);
    display.print("Nothing");
  } else {
    display.setTextSize(4);
    display.print(cm);
    display.setTextSize(2);
    display.print(" cm");
    int width = constrain(map(cm, 0, 200, 0, 124), 0, 124);
    display.drawRect(0, 44, 128, 18, SSD1306_WHITE);
    display.fillRect(2, 46, width, 14, SSD1306_WHITE);
  }
  display.display();  // sends the finished picture to the screen
  delay(100);
}
`, [["sonar1", "hc-sr04", "b6"], ["screen1", "oled", "b21", { address: "0x3C" }]],
    [["uno.D9 > e7", GREEN], ["uno.D10 > e8", ORANGE], ["e9 > bn7", BLACK], ["e6 > bp4", RED], ["e21 > bn17", BLACK], ["e22 > bp18", RED], ["uno.GND3 > bn8", BLACK], ["uno.5V > bp24", RED, around(15, 1.4)], ["uno.A4 > e24", BLUE, around(24, 0.7)], ["uno.A5 > e23", YELLOW, around(25, 0)]]),
  },
  {
    name: "Tilt level", level: "Advanced", about: "A spirit level with a moving bubble. The sensor and the screen share the same two wires. Drag the pad to tilt it.",
    doc: () => build(`// A spirit level. The bubble floats to the high side.
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <Adafruit_MPU6050.h>
#include <Adafruit_Sensor.h>

// Both parts are on the same two wires. Their addresses keep them apart.
Adafruit_SSD1306 display(128, 64, &Wire, -1);
Adafruit_MPU6050 mpu;

void setup() {
  display.begin(SSD1306_SWITCHCAPVCC, 0x3C);
  display.setTextColor(SSD1306_WHITE);
  mpu.begin();  // 0x68
}

void loop() {
  sensors_event_t a, g, temp;
  mpu.getEvent(&a, &g, &temp);

  // Flat, x and y are 0. On its side, one of them reaches 9.8.
  float right = a.acceleration.x;
  float back = a.acceleration.y;
  int x = 64 - right * 5;
  int y = 32 + back * 2.5;

  display.clearDisplay();
  display.drawRoundRect(0, 0, 128, 64, 8, SSD1306_WHITE);
  display.drawCircle(64, 32, 11, SSD1306_WHITE);
  display.fillCircle(x, y, 6, SSD1306_WHITE);
  if (abs(right) < 0.5 && abs(back) < 0.5) {
    display.setCursor(49, 52);
    display.print("Level");
  }
  display.display();
  delay(50);
}
`, [["sensor1", "mpu6050", "b4"], ["screen1", "oled", "b21", { address: "0x3C" }]],
    [["e4 > bp2", RED], ["e5 > bn3", BLACK], ["e21 > bn17", BLACK], ["e22 > bp18", RED], ["uno.GND3 > bn8", BLACK], ["uno.5V > bp24", RED, around(15, 1.4)], ["uno.A4 > e24", BLUE, around(24, 0.7)], ["uno.A5 > e23", YELLOW, around(25, 0)], ["c24 > c7", BLUE], ["d23 > d6", YELLOW]]),
  },
  {
    name: "I2C detective", level: "Advanced", about: "Finds every part on the two I2C wires, then puts one's readings on the other. Watch them talk in the Signals tab.",
    doc: () => build(`// Finds the parts on the I2C wires, then puts them to work.
// Open the Signals tab and zoom in on A4 to read the messages.
#include <Wire.h>
#include <LiquidCrystal_I2C.h>
#include <Adafruit_MPU6050.h>
#include <Adafruit_Sensor.h>

LiquidCrystal_I2C lcd(0x27, 16, 2);
Adafruit_MPU6050 mpu;  // 0x68

// Calls every address in turn. A part that hears its own answers.
void findParts() {
  Serial.println("Looking for parts...");
  for (int address = 1; address < 127; address++) {
    Wire.beginTransmission(address);
    if (Wire.endTransmission() == 0) {
      Serial.print("Found one at 0x");
      Serial.println(address, HEX);
    }
  }
}

void setup() {
  Serial.begin(9600);
  Wire.begin();
  findParts();
  lcd.init();
  lcd.backlight();
  mpu.begin();
}

// Writes over the old number, so the screen never has to be cleared.
void show(int row, const char* name, float degrees) {
  lcd.setCursor(0, row);
  lcd.print(name);
  lcd.print(degrees, 0);
  lcd.print((char)223);  // the degree sign on this screen
  lcd.print("   ");
}

void loop() {
  sensors_event_t a, g, temp;
  mpu.getEvent(&a, &g, &temp);
  show(0, "Right: ", atan2(a.acceleration.x, a.acceleration.z) * 57.3);
  show(1, "Back:  ", atan2(a.acceleration.y, a.acceleration.z) * 57.3);
  delay(200);
}
`, [["sensor1", "mpu6050", "b20"], ["lcd1", "lcd-i2c", "35,4", { address: "0x27", contrast: 0.6 }]],
    [["e20 > bp16", RED], ["e21 > bn17", BLACK], ["uno.GND3 > bn8", BLACK], ["uno.5V > bp24", RED, around(15, 1.4)],
      ["bn25 > lcd1.GND", BLACK, [{ x: 32.6, y: -7 }, { x: 32.6, y: 4 }]], ["bp25 > lcd1.VCC", RED, [{ x: 31.8, y: -6 }, { x: 31.8, y: 5 }]],
      ["uno.A4 > lcd1.SDA", BLUE, [{ x: 24, y: 22.3 }, { x: 31, y: 22.3 }, { x: 31, y: 6 }]], ["uno.A5 > lcd1.SCL", YELLOW, [{ x: 25, y: 21.6 }, { x: 30.2, y: 21.6 }, { x: 30.2, y: 7 }]],
      ["e23 > lcd1.SDA", BLUE, [{ x: 31, y: -17 }, { x: 31, y: 6 }]], ["d22 > lcd1.SCL", YELLOW, [{ x: 30.2, y: -18 }, { x: 30.2, y: 7 }]]]),
  },
  {
    name: "Reaction game", level: "Advanced", about: "Press the button as soon as the screen says NOW, and see your time. The knob sets the screen's contrast.",
    doc: () => build(`// How fast can you press the button?
#include <LiquidCrystal.h>

LiquidCrystal lcd(12, 11, 5, 4, 3, 2);  // RS, E, D4, D5, D6, D7
const int BUTTON = 7;

void setup() {
  pinMode(BUTTON, INPUT_PULLUP);  // reads LOW while pressed
  lcd.begin(16, 2);               // columns, rows
}

// Clears the screen and writes one line.
void say(const char* text) {
  lcd.clear();
  lcd.print(text);
}

void waitForRelease() {
  while (digitalRead(BUTTON) == LOW) {
    delay(1);
  }
  delay(20);  // a button bounces for a moment
}

void loop() {
  say("Press to start");
  while (digitalRead(BUTTON) == HIGH) {
    delay(1);
  }
  randomSeed(millis());  // you never press at exactly the same moment
  waitForRelease();

  say("Wait for it...");
  long pause = random(1500, 4000);
  unsigned long start = millis();
  while (millis() - start < pause) {
    if (digitalRead(BUTTON) == LOW) {
      say("Too soon!");
      waitForRelease();
      delay(1500);
      return;  // back to the start of loop()
    }
  }

  say("NOW!");
  start = millis();
  while (digitalRead(BUTTON) == HIGH) {
  }
  unsigned long time = millis() - start;

  say("Your time:");
  lcd.setCursor(0, 1);  // column 0, second row
  lcd.print(time);
  lcd.print(" ms");
  waitForRelease();
  delay(2500);
}
`, [["lcd1", "lcd-1602", "b10"], ["knob1", "potentiometer", "c3", { ohms: 10_000, turn: 0.12 }], ["r1", "resistor", "c24", { ohms: 220 }], ["button1", "pushbutton", "e27"]],
    [["uno.D12 > e13", ORANGE], ["uno.D11 > e15", YELLOW], ["uno.D5 > e20", GREEN], ["uno.D4 > e21", BLUE], ["uno.D3 > e22", ORANGE], ["uno.D2 > e23", YELLOW], ["uno.D7 > j27", GREEN],
      ["e10 > bn7", BLACK], ["e14 > bn11", BLACK], ["e11 > bp9", RED], ["e25 > bn21", BLACK], ["d28 > bp25", RED, [{ x: 28.3, y: -17.6 }, { x: 28.3, y: -8 }]], ["j29 > bn24", BLACK], ["e3 > bn1", BLACK], ["e5 > bp3", RED], ["d4 > d12", BLUE], ["uno.GND3 > bn8", BLACK], ["uno.5V > bp24", RED, around(15, 1.4)]]),
  },
  {
    name: "Pico blink", level: "Beginner", about: "Python on a Raspberry Pi Pico. One LED on GP15.",
    doc: () => build(`# Blinks an LED on GP15.
from machine import Pin
import time

led = Pin(15, Pin.OUT)  # the number after GP

while True:
    led.on()
    print("on")
    time.sleep(1)  # seconds
    led.off()
    print("off")
    time.sleep(1)
`, [["r1", "resistor", "h22", { ohms: 220 }], ["led1", "led", "g26", { color: "green" }]], [["j20 > j22", GREEN], ["j27 > bn22", BLACK], ["j18 > bn15", BLACK]], PICO),
  },
  {
    name: "Pico dimmer", level: "Intermediate", about: "Python reads a knob and sets an LED's brightness. Watch the readings on the plotter.",
    doc: () => build(`# The knob sets the brightness. Open the Plotter to see it move.
from machine import ADC, PWM, Pin
import time

knob = ADC(Pin(26))
led = PWM(Pin(15), freq=1000)

while True:
    reading = knob.read_u16()  # 0 to 65535
    led.duty_u16(reading)      # wants 0 to 65535 as well
    print(reading)
    time.sleep(0.02)
`, [["r1", "resistor", "h22", { ohms: 220 }], ["led1", "led", "g26", { color: "green" }], ["knob1", "potentiometer", "b28", { ohms: 10_000, turn: 0.5 }]],
    [["j20 > j22", GREEN], ["j27 > bn22", BLACK], ["j18 > bn15", BLACK], PICO_POWER, ["e28 > bn23", BLACK], ["e30 > bp25", RED], ["d29 > a10", BLUE, [on(22.6, 8), on(22.6, 5)]]], PICO),
  },
  {
    name: "Safe distance sensor", level: "Intermediate", about: "An LED warns when something is too close. Two resistors bring the sensor's 5V down to a voltage the Pico can take.",
    doc: () => build(`# Lights a warning LED when something is too close.
# Echo puts out 5 V, but a Pico's pins only take 3.3 V. The 1k and 2k
# resistors share those 5 V, so GP15 gets about 3 V.
from machine import Pin, time_pulse_us
import time

trig = Pin(17, Pin.OUT)
echo = Pin(15, Pin.IN)
led = Pin(14, Pin.OUT)
LIMIT = 20  # cm

# Sends a ping and turns the echo's time into centimetres.
def read_distance():
    trig.off()
    time.sleep_us(2)
    trig.on()
    time.sleep_us(10)
    trig.off()
    us = time_pulse_us(echo, 1, 30000)  # gives up after 30 ms
    if us < 0:
        return 400  # nothing in range
    return us // 58  # sound takes 58 us per cm, there and back

while True:
    cm = read_distance()
    print(cm)
    if cm < LIMIT:
        led.on()
    else:
        led.off()
    time.sleep(0.1)
`, [["sonar1", "hc-sr04", "b24"], ["r1", "resistor", "d26", { ohms: 1000 }, 90], ["r2", "resistor", "h26", { ohms: 2000 }], ["r3", "resistor", "h21", { ohms: 220 }], ["led1", "led", "g21", { color: "red" }]],
    [["a1 > c24", RED, [on(2, 3.9), on(22.6, 3.9), on(22.6, 7)]], ["d25 > a19", GREEN, [on(21.9, 8), on(21.9, 5)]], ["i26 > i20", BLUE], ["e27 > f30", BLACK], ["j30 > bn25", BLACK], ["j18 > bn15", BLACK], ["j19 > j25", ORANGE, [on(20, 17.4), on(26, 17.4)]], ["j22 > bn18", BLACK]], PICO),
  },
  {
    name: "Pico weather screen", level: "Advanced", about: "Python shows the temperature and humidity on an OLED, all on 3.3V. Drag the sliders above the sensor.",
    doc: () => build(`# Shows the temperature and humidity on an OLED screen.
# On a real Pico, first save ssd1306.py onto the board.
from machine import I2C, Pin
from ssd1306 import SSD1306_I2C
import dht
import time

i2c = I2C(0, sda=Pin(20), scl=Pin(21))
oled = SSD1306_I2C(128, 64, i2c)
sensor = dht.DHT11(Pin(15))

# A bar that is full at the value of most.
def bar(y, value, most):
    oled.rect(0, y, 128, 10, 1)
    oled.fill_rect(2, y + 2, 124 * value // most, 6, 1)

while True:
    oled.fill(0)
    try:
        sensor.measure()
        oled.text(f"Temp: {sensor.temperature()} C", 0, 0)
        bar(12, sensor.temperature(), 50)
        oled.text(f"Humidity: {sensor.humidity()}%", 0, 34)
        bar(46, sensor.humidity(), 100)
    except OSError:  # no answer
        oled.text("Check the sensor", 0, 0)
    oled.show()    # sends the finished picture
    time.sleep(2)  # the sensor needs 2 seconds between readings
`, [["screen1", "oled", "13,-29", { address: "0x3C" }], ["climate1", "dht", "i23", { kind: "DHT11" }], ["r1", "resistor", "j20", { ohms: 10_000 }, 90]],
    [["a5 > tp3", RED], ["a3 > tn1", BLACK], ["tn10 > screen1.GND", BLACK], ["tp11 > screen1.VCC", RED], ["screen1.SCL > a14", YELLOW], ["screen1.SDA > b15", BLUE],
      ["tp25 > bp25", RED, [on(34.6, 2), on(34.6, 20)]], ["j23 > bp18", RED], ["i20 > j24", GREEN], ["j26 > bn21", BLACK], ["j18 > bn15", BLACK]], PICO),
  },
  {
    name: "ESP32 blink", level: "Beginner", about: "One LED on GPIO23, in both languages. Switch between C++ and Python above the code.",
    doc: () => build({ cpp: `// Blinks an LED on GPIO23. Click Python above to see the same thing in Python.
const int LED = 23;  // the number after GPIO

void setup() {
  pinMode(LED, OUTPUT);
  Serial.begin(115200);
}

void loop() {
  digitalWrite(LED, HIGH);
  Serial.println("on");
  delay(1000);  // thousandths of a second
  digitalWrite(LED, LOW);
  Serial.println("off");
  delay(1000);
}
`, python: `# Blinks an LED on GPIO23. Click C++ above to see the same thing in C++.
from machine import Pin
import time

led = Pin(23, Pin.OUT)  # the number after GPIO

while True:
    led.on()
    print("on")
    time.sleep(1)  # seconds
    led.off()
    print("off")
    time.sleep(1)
` }, [["r1", "resistor", "h20", { ohms: 220 }], ["led1", "led", "g24", { color: "green" }]], [["j15 > j20", GREEN], ["j25 > bn20", BLACK], ["j2 > bn1", BLACK]], ESP),
  },
  {
    name: "Touch lamp", level: "Beginner", about: "A bare metal pad switches an LED on and off. Press Run, then touch the pad.",
    doc: () => build({ cpp: `// Touch the pad to switch the lamp on, and again to switch it off.
const int PAD = 4;
const int LED = 23;
const int LIMIT = 35;  // a touch reads lower than this

bool lit = false;
bool wasTouched = false;

void setup() {
  pinMode(LED, OUTPUT);
  Serial.begin(115200);
}

void loop() {
  int reading = touchRead(PAD);  // drops when a finger is on the pad
  bool touched = reading < LIMIT;
  if (touched && !wasTouched) {  // only at the start of each touch
    lit = !lit;
    digitalWrite(LED, lit);
  }
  wasTouched = touched;
  Serial.println(reading);
  delay(30);
}
`, python: `# Touch the pad to switch the lamp on, and again to switch it off.
from machine import Pin, TouchPad
import time

pad = TouchPad(Pin(4))
led = Pin(23, Pin.OUT)
LIMIT = 250  # a touch reads lower than this

lit = False
was_touched = False

while True:
    reading = pad.read()  # drops when a finger is on the pad
    touched = reading < LIMIT
    if touched and not was_touched:  # only at the start of each touch
        lit = not lit
        led.value(lit)
    was_touched = touched
    print(reading)
    time.sleep(0.03)
` }, [["r1", "resistor", "h20", { ohms: 220 }], ["led1", "led", "g24", { color: "yellow" }], ["pad1", "touch-pad", "3,-3", {}, 180]], [["j15 > j20", GREEN], ["j25 > bn20", BLACK], ["j2 > bn1", BLACK], ["j5 > pad1.PAD", ORANGE]], ESP),
  },
  {
    name: "Remote-controlled light", level: "Intermediate", about: "Switch an LED from a remote control, and make it brighter or dimmer with + and −. Press Run, then use the remote.",
    doc: () => build({ cpp: `// The power button switches the light, and + and - change its brightness.
#include <IRremote.hpp>

const int REMOTE = 27;
const int LED = 23;
const int POWER = 69;  // what these three buttons send
const int PLUS = 70;
const int MINUS = 21;

bool lit = false;
int level = 100;  // 0 to 255

void setup() {
  pinMode(LED, OUTPUT);
  IrReceiver.begin(REMOTE);
  Serial.begin(115200);
}

void loop() {
  if (IrReceiver.decode()) {
    int button = IrReceiver.decodedIRData.command;
    bool held = IrReceiver.decodedIRData.flags & IRDATA_FLAGS_IS_REPEAT;
    if (button == POWER && !held) lit = !lit;
    if (button == PLUS) level = min(level + 40, 255);  // hold it to keep going
    if (button == MINUS) level = max(level - 40, 10);
    analogWrite(LED, lit ? level : 0);
    Serial.println(button);
    IrReceiver.resume();  // ready for the next press
  }
}
`, python: `# The power button switches the light, and + and - change its brightness.
from machine import PWM, Pin
from ir_rx.nec import NEC_8
import time

led = PWM(Pin(23), freq=1000, duty_u16=0)
POWER = 69  # what these three buttons send
PLUS = 70
MINUS = 21

lit = False
level = 26000  # 0 to 65535
last = 0

def pressed(button, address, control):
    global lit, level, last
    if button < 0:  # a button is being held
        button = last if last != POWER else 0
    else:
        last = button
        print(button)
    if button == POWER:
        lit = not lit
    elif button == PLUS:
        level = min(level + 10000, 65535)
    elif button == MINUS:
        level = max(level - 10000, 2500)
    led.duty_u16(level if lit else 0)

remote = NEC_8(Pin(27, Pin.IN), pressed)
while True:
    time.sleep(1)  # pressed() runs by itself
` }, [["r1", "resistor", "h20", { ohms: 220 }], ["led1", "led", "g24", { color: "red" }], ["remote1", "ir-receiver", "d20"]],
    [ESP_POWER, ["a2 > tn3", BLACK], ["j2 > bn1", BLACK], ["j15 > j20", GREEN], ["j25 > bn20", BLACK], ["a6 > e20", BLUE, [on(7, 3.9), on(19.6, 3.9), on(19.6, 9.6)]], ["e21 > tn21", BLACK, [on(22.4, 9.9), on(26, 8)]], ["e22 > tp22", RED, [on(24, 9.4), on(27.2, 7)]]], ESP),
  },
  {
    name: "Smart night light", level: "Intermediate", about: "An LED that glows brighter as the room gets darker. Touch the pad to switch it off for the night.",
    doc: () => build({ cpp: `// The darker the room, the brighter the light. The pad switches it on and off.
const int SENSOR = 34;  // can only read, which is all a sensor needs
const int PAD = 4;
const int LED = 23;
const int LIMIT = 35;    // a touch reads lower than this
const int DARK = 500;    // full brightness below this
const int BRIGHT = 2000; // off above this

bool enabled = true;
bool wasTouched = false;

void setup() {
  pinMode(LED, OUTPUT);
  Serial.begin(115200);
}

void loop() {
  bool touched = touchRead(PAD) < LIMIT;
  if (touched && !wasTouched) {
    enabled = !enabled;
  }
  wasTouched = touched;

  int light = analogRead(SENSOR);  // 0 to 4095, higher means brighter
  int level = map(constrain(light, DARK, BRIGHT), DARK, BRIGHT, 255, 0);
  analogWrite(LED, enabled ? level : 0);

  Serial.print("light:");
  Serial.print(light);
  Serial.print(",level:");
  Serial.println(enabled ? level : 0);
  delay(30);
}
`, python: `# The darker the room, the brighter the light. The pad switches it on and off.
from machine import ADC, PWM, Pin, TouchPad
import time

sensor = ADC(Pin(34), atten=ADC.ATTN_11DB)  # measures all the way to 3.3 V
pad = TouchPad(Pin(4))
led = PWM(Pin(23), freq=1000, duty_u16=0)
LIMIT = 250     # a touch reads lower than this
DARK = 8000     # full brightness below this
BRIGHT = 32000  # off above this

enabled = True
was_touched = False

while True:
    touched = pad.read() < LIMIT
    if touched and not was_touched:
        enabled = not enabled
    was_touched = touched

    light = sensor.read_u16()  # 0 to 65535, higher means brighter
    level = 0
    if enabled:
        inside = min(max(light, DARK), BRIGHT)
        level = (BRIGHT - inside) * 65535 // (BRIGHT - DARK)
    led.duty_u16(level)

    print(f"light:{light},level:{level}")
    time.sleep(0.03)
` }, [["r1", "resistor", "h20", { ohms: 220 }], ["led1", "led", "g24", { color: "yellow" }], ["sensor1", "ldr", "d20"], ["r2", "resistor", "e22", { ohms: 10_000 }], ["pad1", "touch-pad", "3,-3", {}, 180]],
    [ESP_POWER, ["a2 > tn3", BLACK], ["j2 > bn1", BLACK], ["j15 > j20", GREEN], ["j25 > bn20", BLACK], ["j5 > pad1.PAD", ORANGE], ["a20 > tp16", RED], ["a12 > a22", BLUE, [on(13, 3.9), on(23, 3.9)]], ["a26 > tn21", BLACK]], ESP),
  },
  {
    name: "Plant helper", level: "Intermediate", about: "A soil sensor in a plant pot. The red LED says water me, and the green one says all is well.",
    doc: () => build({ cpp: `// Red means the plant needs water. Green means it has enough.
const int SENSOR = 34;  // can only read, which is all a sensor needs
const int RED_LED = 23;
const int GREEN_LED = 22;
const int DRY = 3475;   // the reading in dry soil
const int WET = 1489;   // and in water
const int THIRSTY = 30; // ask for water below this percentage

void setup() {
  pinMode(RED_LED, OUTPUT);
  pinMode(GREEN_LED, OUTPUT);
  Serial.begin(115200);
}

void loop() {
  int reading = analogRead(SENSOR);  // 0 to 4095, lower means wetter
  int moisture = map(reading, DRY, WET, 0, 100);
  bool thirsty = moisture < THIRSTY;

  digitalWrite(RED_LED, thirsty ? HIGH : LOW);
  digitalWrite(GREEN_LED, thirsty ? LOW : HIGH);

  Serial.print("moisture:");
  Serial.println(moisture);
  delay(200);
}
`, python: `# Red means the plant needs water. Green means it has enough.
from machine import ADC, Pin
import time

sensor = ADC(Pin(34), atten=ADC.ATTN_11DB)  # measures all the way to 3.3 V
red = Pin(23, Pin.OUT)
green = Pin(22, Pin.OUT)
DRY = 55600   # the reading in dry soil
WET = 23830   # and in water
THIRSTY = 30  # ask for water below this percentage

while True:
    reading = sensor.read_u16()  # 0 to 65535, lower means wetter
    moisture = (reading - DRY) * 100 // (WET - DRY)
    thirsty = moisture < THIRSTY

    red.value(thirsty)
    green.value(not thirsty)

    print(f"moisture:{moisture}")
    time.sleep(0.2)
` }, [["plant1", "soil", "a24"], ["r1", "resistor", "h18", { ohms: 220 }], ["red", "led", "g22", { color: "red" }], ["r2", "resistor", "h25", { ohms: 220 }], ["green", "led", "g29", { color: "green" }]],
    [ESP_POWER, ["a2 > tn3", BLACK], ["j2 > bn1", BLACK], ["c24 > tn18", BLACK, [on(18.4, 7)]], ["d25 > tp16", RED, [on(17.2, 8)]], ["a12 > e26", BLUE, [on(13, 3.9), on(16, 3.9), on(16, 9)]], ["j15 > j18", ORANGE], ["j14 > j25", GREEN, [on(14, 16.6), on(25, 16.6)]], ["j23 > bn19", BLACK], ["j30 > bn25", BLACK]], ESP),
  },
  {
    name: "Climate alarm", level: "Advanced", about: "Temperature and humidity on an OLED, and a buzzer when it gets too hot. Everything runs on 3.3V.",
    doc: () => build({ cpp: `// Shows the climate on an OLED, and sounds an alarm when it gets too hot.
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <DHT.h>

const int SDA_PIN = 25;  // an ESP32 can use almost any two pins for I2C
const int SCL_PIN = 26;
const int BUZZER = 32;
const float LIMIT = 28.0;  // degrees C

Adafruit_SSD1306 display(128, 64, &Wire, -1);
DHT dht(23, DHT11);

void setup() {
  Wire.begin(SDA_PIN, SCL_PIN);  // before anything that uses I2C
  display.begin(SSD1306_SWITCHCAPVCC, 0x3C);
  display.setTextColor(SSD1306_WHITE);
  dht.begin();
  pinMode(BUZZER, OUTPUT);
}

// One reading: a small name with a big number under it.
void row(int y, const char* name, float value, const char* unit) {
  display.setTextSize(1);
  display.setCursor(0, y);
  display.print(name);
  display.setTextSize(2);
  display.setCursor(0, y + 10);
  display.print(value, 1);
  display.print(unit);
}

void loop() {
  float temperature = dht.readTemperature();
  float humidity = dht.readHumidity();
  bool tooHot = !isnan(temperature) && temperature > LIMIT;

  display.clearDisplay();
  if (isnan(temperature)) {
    display.setTextSize(1);
    display.setCursor(0, 0);
    display.print("Check the sensor");
  } else {
    row(0, tooHot ? "TOO HOT!" : "Temperature", temperature, " C");
    row(34, "Humidity", humidity, " %");
  }
  display.display();

  // The sensor needs 2 seconds between readings. Beep while waiting.
  for (int i = 0; i < 4; i++) {
    if (tooHot) {
      tone(BUZZER, 1500);
    }
    delay(200);
    noTone(BUZZER);
    delay(300);
  }
}
`, python: `# Shows the climate on an OLED, and sounds an alarm when it gets too hot.
# On a real ESP32, first save ssd1306.py onto the board.
from machine import I2C, PWM, Pin
from ssd1306 import SSD1306_I2C
import dht
import time

i2c = I2C(0, sda=Pin(25), scl=Pin(26))  # almost any two pins will do
oled = SSD1306_I2C(128, 64, i2c)
sensor = dht.DHT11(Pin(23))
buzzer = PWM(Pin(32), freq=1500, duty_u16=0)
LIMIT = 28  # degrees C

while True:
    too_hot = False
    oled.fill(0)
    try:
        sensor.measure()
        temperature = sensor.temperature()
        too_hot = temperature > LIMIT
        oled.text("TOO HOT!" if too_hot else "Temperature", 0, 0)
        oled.text(f"{temperature} C", 0, 12)
        oled.text("Humidity", 0, 34)
        oled.text(f"{sensor.humidity()} %", 0, 46)
    except OSError:  # no answer
        oled.text("Check the sensor", 0, 0)
    oled.show()

    # The sensor needs 2 seconds between readings. Beep while waiting.
    for i in range(4):
        if too_hot:
            buzzer.duty_u16(32768)  # half on, half off makes a note
        time.sleep(0.2)
        buzzer.duty_u16(0)
        time.sleep(0.3)
` }, [["screen1", "oled", "3,-29", { address: "0x3C" }], ["climate1", "dht", "i26", { kind: "DHT11" }], ["r1", "resistor", "j22", { ohms: 10_000 }, 90], ["buzzer1", "buzzer-passive", "b18"]],
    [["j1 > bp1", RED], ["j2 > bn2", BLACK], ["a2 > tn1", BLACK], ["tn4 > screen1.GND", BLACK], ["tp5 > screen1.VCC", RED], ["screen1.SCL > a7", YELLOW], ["screen1.SDA > a8", BLUE],
      ["tp25 > bp25", RED, [on(34.6, 2), on(34.6, 20)]], ["j26 > bp21", RED], ["j15 > h22", GREEN], ["i22 > j27", GREEN], ["j29 > bn24", BLACK], ["a10 > a18", ORANGE, [on(11, 3.9), on(19, 3.9)]], ["a21 > tn17", BLACK]], ESP),
  },
  {
    name: "Pi blink", level: "Beginner", about: "One LED on GPIO17 of a Raspberry Pi, with gpiozero. The Pi blinks it in the background.",
    doc: () => build(`# Blinks an LED on GPIO17, which is pin 11 on the header.
from gpiozero import LED
from signal import pause

led = LED(17)
led.blink(on_time=1, off_time=1)  # seconds

pause()  # without this the program ends, and the LED goes out
`, [["r1", "resistor", "h7", { ohms: 220 }], ["led1", "led", "g11", { color: "red" }]], [["j7 > pi.GPIO17", GREEN, past(5.5)], ["j12 > bn10", BLACK], ["bn6 > pi.GND3", BLACK]], PI),
  },
  {
    name: "Pi traffic light", level: "Beginner", about: "A crossing light in RPi.GPIO, the library many guides use. Press the button to stop the cars.",
    doc: () => build(`# A crossing light. Press the button to stop the cars.
# It uses RPi.GPIO, an older library that many guides still teach.
import RPi.GPIO as GPIO
import time

RED = 17
YELLOW = 27
GREEN = 22
BUTTON = 25

GPIO.setmode(GPIO.BCM)  # count pins by the number after GPIO
GPIO.setup([RED, YELLOW, GREEN], GPIO.OUT, initial=GPIO.LOW)
GPIO.setup(BUTTON, GPIO.IN, pull_up_down=GPIO.PUD_UP)  # HIGH until pressed

# Lights one LED and switches the other two off.
def show(color):
    for pin in (RED, YELLOW, GREEN):
        GPIO.output(pin, pin == color)

try:
    while True:
        show(GREEN)
        GPIO.wait_for_edge(BUTTON, GPIO.FALLING)  # waits for a press
        show(YELLOW)
        time.sleep(1)
        show(RED)
        time.sleep(3)
finally:
    GPIO.cleanup()  # lets go of the pins when you press Stop
`, [["red", "led", "g5", { color: "red" }], ["yellow", "led", "g9", { color: "yellow" }], ["green", "led", "g13", { color: "green" }], ["r1", "resistor", "i6", { ohms: 220 }, 90], ["r2", "resistor", "i10", { ohms: 220 }, 90], ["r3", "resistor", "i14", { ohms: 220 }, 90], ["button1", "pushbutton", "e18"]],
    [["j5 > pi.GPIO17", ORANGE, past(4.5)], ["j9 > pi.GPIO27", YELLOW, past(6.5)], ["j13 > pi.GPIO22", GREEN, past(7.5)], ["j18 > pi.GPIO25", BLUE], ["j20 > bn16", BLACK], ["bn3 > pi.GND1", BLACK]], PI),
  },
  {
    name: "Pi parking helper", level: "Intermediate", about: "Beeps faster as something gets closer. Two resistors keep the sensor's 5V away from the Pi.",
    doc: () => build(`# Beeps faster as something gets closer.
# Echo puts out 5 V, but a Pi's pins only take 3.3 V. The 1k and 2k
# resistors share those 5 V, so GPIO24 gets about 3 V.
from gpiozero import DistanceSensor, TonalBuzzer
from time import sleep

sensor = DistanceSensor(echo=24, trigger=23, max_distance=4)
buzzer = TonalBuzzer(12)

while True:
    cm = sensor.distance * 100  # distance is in metres
    print(round(cm))
    if cm > 100:
        buzzer.stop()  # nothing near
        sleep(0.1)
    elif cm < 10:
        buzzer.play("A5")  # very close: one long note
        sleep(0.1)
    else:
        buzzer.play("A5")
        sleep(0.05)
        buzzer.stop()
        sleep(cm / 100)  # the closer, the shorter the pause
`, [["sonar1", "hc-sr04", "b8"], ["r1", "resistor", "d10", { ohms: 1000 }, 90], ["r2", "resistor", "h10", { ohms: 2000 }], ["buzzer1", "buzzer-passive", "h17"]],
    [["bp1 > pi.5V", RED], ["e8 > bp6", RED], ["e9 > pi.GPIO23", GREEN], ["j10 > pi.GPIO24", BLUE], ["e11 > f14", BLACK], ["j14 > bn11", BLACK], ["j17 > pi.GPIO12", ORANGE], ["j20 > bn16", BLACK], ["bn3 > pi.GND1", BLACK]], PI),
  },
  {
    name: "Pi knob dimmer", level: "Advanced", about: "A Raspberry Pi can't measure a knob, so an MCP3008 chip does it. The knob sets an LED's brightness.",
    doc: () => build(`# A knob sets an LED's brightness.
# A Raspberry Pi can't measure voltage, so the MCP3008 chip does it and
# sends the answer over four wires: GPIO8, GPIO9, GPIO10 and GPIO11.
from gpiozero import MCP3008, PWMLED
from time import sleep

knob = MCP3008(0)  # the knob's middle leg is on CH0
led = PWMLED(21)

while True:
    led.value = knob.value  # both go from 0 to 1
    print(knob.raw_value)   # the chip's own number, 0 to 1023
    sleep(0.02)
`, [["chip1", "mcp3008", "f16", {}, 180], ["knob1", "potentiometer", "b20", { ohms: 10_000, turn: 0.5 }], ["r1", "resistor", "h24", { ohms: 220 }], ["led1", "led", "g28", { color: "green" }]],
    [["bp1 > pi.3V3", RED, past(-0.5)], ["bn3 > pi.GND1", BLACK], ["j16 > bp13", RED], ["j15 > bp12", RED], ["j14 > bn11", BLACK], ["j9 > bn7", BLACK],
      ["j13 > pi.GPIO11", YELLOW, past(11.5)], ["j12 > pi.GPIO9", GREEN, past(10.5)], ["j11 > pi.GPIO10", BLUE, past(9.5)], ["j10 > pi.GPIO8", ORANGE, [{ x: 8, y: -2 }, { x: 11, y: -2 }]],
      ["c21 > a16", BLUE, [on(22, 3.9), on(17, 3.9)]], ["e20 > bn16", BLACK], ["e22 > bp18", RED], ["j24 > pi.GPIO21", GREEN, [{ x: 22, y: -3 }, { x: 19, y: -3 }]], ["j29 > bn24", BLACK]], PI),
  },
];
