import type { Part, PinRef, ProjectDoc, Wire } from "@protolab/shared";
import { BLACK, RED, SIGNALS } from "../workbench/edit";
import { BLINK_CODE, newProjectDoc } from "./starter";

export interface Template { name: string; about: string; doc(): ProjectDoc }
const [YELLOW, BLUE, GREEN, ORANGE] = SIGNALS;
const BB = { x: -3, y: -26 }, ROW: Record<string, number> = { a: 5, b: 6, c: 7, d: 8, e: 9, f: 12, g: 13, h: 14, i: 15, j: 16 };
type Bends = Wire["bends"];
/** Takes a wire from the lower header around the right side of the Uno, so it doesn't cover the board. */
const around = (x: number, lane: number): Bends => [{ x, y: 21.6 + lane }, { x: 28 + lane, y: 21.6 + lane }, { x: 28 + lane, y: -3 }];

/** Places parts by the hole their first leg goes in, or at "x,y" on the grid, and wires written as "uno.D13 > c9". */
function build(code: string, parts: [id: string, type: string, hole: string, props?: Part["props"]][], wires: [path: string, color: string, bends?: Bends][]): ProjectDoc {
  const base = newProjectDoc();
  const ref = (s: string): PinRef => { const [p, pin] = s.split("."); return pin ? { part: p, pin } : { part: "breadboard", pin: s }; };
  return {
    ...base,
    files: [{ ...base.files[0], content: code }],
    parts: [...base.parts, ...parts.map(([id, type, h, props = {}]): Part => {
      const [x, y] = h.includes(",") ? h.split(",").map(Number) : [BB.x + 1 + Number(h.slice(1)), BB.y + ROW[h[0]]];
      return { id, type, x, y, rotation: 0, props };
    })],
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
  {
    name: "Parking sensor", about: "Beeps faster as something gets closer. Drag the object in front of the sensor.",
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
    name: "Knob-controlled servo", about: "Turn the knob and the servo arm follows it.",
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
    name: "Motion alarm", about: "A light and a buzzer go off when something moves. Press Wave at it once it has warmed up.",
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
    name: "Temperature fan", about: "A battery-powered fan starts when the room gets hot. Drag the temperature up to 28 °C.",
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
];
