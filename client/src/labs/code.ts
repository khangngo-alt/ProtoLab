import type { Language } from "../parts/types";
import type { Kit, Style } from "./boards";

const TOPICS = ["This lab needs no code. The LED gets its power straight from the board.", "Lab 2: make an LED blink.", "Lab 3: light an LED with a button.", "Lab 4: dim an LED with a knob.", "Lab 5: a parking alarm."];
/** What the code file holds when a lab starts. */
export const labStart = (n: number, language: Language): string => {
  const about = TOPICS[n - 1];
  if (language === "python") return n === 1 ? `# ${about}\n` : `# ${about}\n# Python runs from the top down. Write your program here.\n`;
  return n === 1 ? `// ${about}\nvoid setup() {\n}\n\nvoid loop() {\n}\n`
    : `// ${about}\nvoid setup() {\n  // This part runs once, when the board starts.\n\n}\n\nvoid loop() {\n  // This part runs over and over.\n\n}\n`;
};

/** The program a plan starts with: nothing yet. */
export const planStart = (language: Language) => language === "python" ? "# Your program goes here. The last step of the plan has one ready.\n" : "// Your program goes here. The last step of the plan has one ready.\nvoid setup() {\n}\n\nvoid loop() {\n}\n";

const cpp = (consts: string[], setup: string[], loop: string[], extra = "") =>
  `${consts.map((c) => `const int ${c};\n`).join("")}${consts.length ? "\n" : ""}void setup() {\n${setup.map((l) => `  ${l}\n`).join("")}}\n\n${extra}void loop() {\n${loop.map((l) => `  ${l}\n`).join("")}}\n`;
const py = (head: string[], loop: string[]) => `${head.join("\n")}\n\nwhile True:\n${loop.map((l) => `    ${l}\n`).join("")}`;
type Make = (k: Kit) => string;
const baud = (k: Kit) => `Serial.begin(${k.board.chip === "esp32" ? 115200 : 9600});`;
const each = (arduino: Make, micropython: Make, gpiozero: Make): Make => (k) => ({ arduino, micropython, gpiozero } satisfies Record<Style, Make>)[k.style](k);
const LED = (k: Kit) => `LED = ${k.num(k.pins.led)}`, BUTTON = (k: Kit) => `BUTTON = ${k.num(k.pins.button)}`;

export const ledOn = each(
  (k) => cpp([LED(k)], ["pinMode(LED, OUTPUT);"], ["digitalWrite(LED, HIGH);"]),
  (k) => `from machine import Pin\n\nled = Pin(${k.num(k.pins.led)}, Pin.OUT)\nled.on()\n`,
  (k) => `from gpiozero import LED\nfrom signal import pause\n\nled = LED(${k.num(k.pins.led)})\nled.on()\n\npause()  # keeps the program going, so the LED stays on\n`,
);
const blinkAt = (ms: number) => each(
  (k) => cpp([LED(k)], ["pinMode(LED, OUTPUT);"], ["digitalWrite(LED, HIGH);", `delay(${ms});  // milliseconds`, "digitalWrite(LED, LOW);", `delay(${ms});`]),
  (k) => py(["from machine import Pin", "import time", "", `led = Pin(${k.num(k.pins.led)}, Pin.OUT)`], ["led.on()", `time.sleep(${ms / 1000})  # seconds`, "led.off()", `time.sleep(${ms / 1000})`]),
  (k) => py(["from gpiozero import LED", "from time import sleep", "", `led = LED(${k.num(k.pins.led)})`], ["led.on()", `sleep(${ms / 1000})  # seconds`, "led.off()", `sleep(${ms / 1000})`]),
);
export const blink = blinkAt(1000), blinkFast = blinkAt(200);

const pressTo = (on: boolean) => each(
  (k) => cpp([LED(k), BUTTON(k)], ["pinMode(LED, OUTPUT);", "pinMode(BUTTON, INPUT_PULLUP);"], ["if (digitalRead(BUTTON) == LOW) {  // LOW means pressed", `  digitalWrite(LED, ${on ? "HIGH" : "LOW"});`, "} else {", `  digitalWrite(LED, ${on ? "LOW" : "HIGH"});`, "}"]),
  (k) => py(["from machine import Pin", "", `led = Pin(${k.num(k.pins.led)}, Pin.OUT)`, `button = Pin(${k.num(k.pins.button)}, Pin.IN, Pin.PULL_UP)`], ["if button.value() == 0:  # 0 means pressed", `    led.${on ? "on" : "off"}()`, "else:", `    led.${on ? "off" : "on"}()`]),
  (k) => py(["from gpiozero import LED, Button", "from time import sleep", "", `led = LED(${k.num(k.pins.led)})`, `button = Button(${k.num(k.pins.button)})`], ["if button.is_pressed:", `    led.${on ? "on" : "off"}()`, "else:", `    led.${on ? "off" : "on"}()`, "sleep(0.01)"]),
);
export const press = pressTo(true), pressOff = pressTo(false);

const adc = (k: Kit) => (k.board.chip === "esp32" ? `knob = ADC(Pin(${k.num(k.pins.knob)}), atten=ADC.ATTN_11DB)` : `knob = ADC(${k.num(k.pins.knob)})`);
export const readKnob = each(
  (k) => cpp([`KNOB = ${k.num(k.pins.knob)}`], [baud(k)], [`int reading = analogRead(KNOB);  // 0 to ${k.board.reading}`, "Serial.println(reading);", "delay(100);"]),
  (k) => py([`from machine import ADC${k.board.chip === "esp32" ? ", Pin" : ""}`, "import time", "", adc(k)], ["reading = knob.read_u16()  # 0 to 65535", "print(reading)", "time.sleep(0.1)"]),
  (k) => py(["from gpiozero import MCP3008", "from time import sleep", "", `knob = MCP3008(${k.num(k.pins.knob)})  # the chip's CH${k.num(k.pins.knob)}`], ["print(knob.value)  # 0 to 1", "sleep(0.1)"]),
);
export const dimKnob = each(
  (k) => cpp([`KNOB = ${k.num(k.pins.knob)}`, `LED = ${k.num(k.pins.dimmed)}`], ["pinMode(LED, OUTPUT);", baud(k)],
    [`int reading = analogRead(KNOB);                // 0 to ${k.board.reading}`, `int level = map(reading, 0, ${k.board.reading}, 0, 255);  // analogWrite wants 0 to 255`, "analogWrite(LED, level);", "Serial.println(reading);", "delay(20);"]),
  (k) => py(["from machine import ADC, PWM, Pin", "import time", "", adc(k), `led = PWM(Pin(${k.num(k.pins.dimmed)}))`, "led.freq(1000)"], ["reading = knob.read_u16()  # 0 to 65535", "led.duty_u16(reading)      # wants 0 to 65535 as well", "print(reading)", "time.sleep(0.02)"]),
  (k) => py(["from gpiozero import MCP3008, PWMLED", "from time import sleep", "", `knob = MCP3008(${k.num(k.pins.knob)})`, `led = PWMLED(${k.num(k.pins.dimmed)})`], ["led.value = knob.value  # both go from 0 to 1", "print(knob.value)", "sleep(0.02)"]),
);

const PING = `// Sends a ping and turns the echo's time into centimetres.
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

`;
const sonar = (buzzer: boolean, act: string[], mAct: string[], gAct: string[]) => each(
  (k) => cpp([`TRIG = ${k.num(k.pins.trig)}`, `ECHO = ${k.num(k.pins.echo)}`, ...(buzzer ? [`BUZZER = ${k.num(k.pins.buzzer)}`] : [])], ["pinMode(TRIG, OUTPUT);", "pinMode(ECHO, INPUT);", ...(buzzer ? ["pinMode(BUZZER, OUTPUT);"] : []), baud(k)], ["long cm = readDistance();", "Serial.println(cm);", ...act], PING),
  (k) => py([`from machine import Pin, ${buzzer ? "PWM, " : ""}time_pulse_us`, "import time", "", `trig = Pin(${k.num(k.pins.trig)}, Pin.OUT)`, `echo = Pin(${k.num(k.pins.echo)}, Pin.IN)`, ...(buzzer ? [`buzzer = PWM(Pin(${k.num(k.pins.buzzer)}))`, "buzzer.freq(1000)", "buzzer.duty_u16(0)  # silent"] : []), "",
    "# Sends a ping and turns the echo's time into centimetres.", "def read_distance():", "    trig.off()", "    time.sleep_us(2)", "    trig.on()", "    time.sleep_us(10)", "    trig.off()", "    us = time_pulse_us(echo, 1, 30000)  # gives up after 30 ms", "    if us < 0:", "        return 400  # nothing in range", "    return us // 58  # sound takes 58 us per cm, there and back"],
  ["cm = read_distance()", "print(cm)", ...mAct]),
  (k) => py([`from gpiozero import DistanceSensor${buzzer ? ", TonalBuzzer" : ""}`, "from time import sleep", "", `sensor = DistanceSensor(echo=${k.num(k.pins.echo)}, trigger=${k.num(k.pins.trig)}, max_distance=4)`, ...(buzzer ? [`buzzer = TonalBuzzer(${k.num(k.pins.buzzer)})`] : [])], ["cm = sensor.distance * 100  # distance is in metres", "print(round(cm))", ...gAct]),
);
export const readDistance = sonar(false, ["delay(100);"], ["time.sleep(0.1)"], ["sleep(0.1)"]);
export const beepNear = sonar(true,
  ["if (cm < 100) {", "  tone(BUZZER, 1000);", "} else {", "  noTone(BUZZER);", "}", "delay(100);"],
  ["if cm < 100:", "    buzzer.duty_u16(32768)", "else:", "    buzzer.duty_u16(0)", "time.sleep(0.1)"],
  ["if cm < 100:", '    buzzer.play("A5")', "else:", "    buzzer.stop()", "sleep(0.1)"]);
export const beepFaster = sonar(true,
  ["if (cm < 100) {", "  tone(BUZZER, 1000);", "  delay(60);", "  noTone(BUZZER);", "  delay(cm * 5);  // closer means a shorter pause", "} else {", "  noTone(BUZZER);", "  delay(100);", "}"],
  ["if cm < 100:", "    buzzer.duty_u16(32768)", "    time.sleep(0.06)", "    buzzer.duty_u16(0)", "    time.sleep(cm * 0.005)  # closer means a shorter pause", "else:", "    buzzer.duty_u16(0)", "    time.sleep(0.1)"],
  ["if cm < 100:", '    buzzer.play("A5")', "    sleep(0.06)", "    buzzer.stop()", "    sleep(cm * 0.005)  # closer means a shorter pause", "else:", "    buzzer.stop()", "    sleep(0.1)"]);
