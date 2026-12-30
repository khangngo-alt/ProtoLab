import type { Part, PinRef, ProjectDoc, Wire } from "@protolab/shared";
import { labStart, planStart } from "../labs/code";
import { boardPart, boardSpec } from "../parts/registry";
import type { Board, Language } from "../parts/types";

export const BLINK_CODE = `// Blink: pin 13 on for 1 s, then off for 1 s.

void setup() {
  pinMode(13, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  digitalWrite(13, HIGH);
  Serial.println("on");
  delay(1000);
  digitalWrite(13, LOW);
  Serial.println("off");
  delay(1000);
}
`;
export const BLINK_PYTHON = `# Blink: the Pico's own LED on for 1 s, then off for 1 s.
from machine import Pin
import time

led = Pin("LED", Pin.OUT)

while True:
    led.on()
    print("on")
    time.sleep(1)
    led.off()
    print("off")
    time.sleep(1)
`;
/** The same two programs for an ESP32, whose own LED is on GPIO2. */
const BLINK_ESP = BLINK_CODE.replace("Blink: pin 13", "Blink: the blue LED (GPIO2)").replace("void setup", "const int LED = 2;\n\nvoid setup").replaceAll("(13,", "(LED,").replace("9600", "115200");
const BLINK_ESP_PYTHON = BLINK_PYTHON.replace("the Pico's own LED", "the blue LED (GPIO2)").replace('"LED"', "2");
/** A Raspberry Pi has no LED of its own for code to use, so its first program blinks one on GPIO17. */
const BLINK_PI = `# Blink: an LED on GPIO17 on for 1 s, then off for 1 s.
from gpiozero import LED
from time import sleep

led = LED(17)

while True:
    led.on()
    print("on")
    sleep(1)
    led.off()
    print("off")
    sleep(1)
`;
const STARTERS: Record<Board["chip"], Partial<Record<Language, string>>> = { avr: { cpp: BLINK_CODE }, rp2040: { python: BLINK_PYTHON }, esp32: { cpp: BLINK_ESP, python: BLINK_ESP_PYTHON }, bcm2711: { python: BLINK_PI } };
const untouched = new Set(Object.values(STARTERS).flatMap((s) => Object.values(s)));
/** Every program a new project can start with. */
export const isStarter = (code: string) => untouched.has(code);
const BLACK = "#24282d";
const part = (id: string, type: string, x: number, y: number, props: Part["props"] = {}): Part => ({ id, type, x, y, rotation: 0, props });
const file = (content: string): ProjectDoc["files"] => [{ name: "sketch.ino", language: "cpp", content }];
export const starter = (board: Board, language = board.language): ProjectDoc["files"][number] => ({ name: language === "python" ? "main.py" : "sketch.ino", language, content: STARTERS[board.chip][language]! });

const LAB_ORDER = ["light", "blink", "button", "knob", "parking"];
/** The first program for this project in this language. A Guided Lab gets its own, because a finished blink would give the answer away. */
export const firstFile = (doc: Pick<ProjectDoc, "lab">, board: Board, language: Language): ProjectDoc["files"][number] => {
  const file = starter(board, language), n = LAB_ORDER.indexOf(doc.lab?.id ?? "") + 1;
  if (doc.lab?.id.startsWith("plan-")) return { ...file, content: planStart(language) };
  return n ? { ...file, content: labStart(n, language) } : file;
};

/** Small boards start out pushed into the breadboard, across its gap. */
const START: Record<string, [id: string, x: number, y: number]> = { "arduino-uno": ["uno", 0, 0], "arduino-nano": ["nano", -1, -18], "raspberry-pi-pico": ["pico", -1, -19], "esp32-devkit": ["esp32", -1, -20], "raspberry-pi-4": ["pi", 0, 0] };
export function newProjectDoc(board = "arduino-uno"): ProjectDoc {
  const [id, x, y] = START[board];
  return { version: 1, wires: [], files: [starter(boardSpec(board)!)], parts: [part(id, board, x, y), part("breadboard", "breadboard-half", -3, -26)] };
}
/** Puts code this board can run first. Code in another language stays behind it, for when it's wanted again. */
export function matchCode(doc: ProjectDoc): ProjectDoc {
  const board = boardSpec(boardPart(doc)?.type);
  if (!board) return doc;
  const { language, content } = doc.files[0];
  if (!board.languages.includes(language)) return speak(doc, board.language);
  // Each board's first program blinks its own LED, so an untouched one changes with the board.
  const own = STARTERS[board.chip][language]!;
  return content !== own && isStarter(content) ? { ...doc, files: [{ ...doc.files[0], content: own }, ...doc.files.slice(1)] } : doc;
}
/** Changes the project to its code in this language, or to a first program if it has none yet. */
export function speak(doc: ProjectDoc, language: Language): ProjectDoc {
  const board = boardSpec(boardPart(doc)?.type);
  if (!board?.languages.includes(language) || doc.files[0].language === language) return doc;
  const kept = doc.files.find((f) => f.language === language);
  return matchCode({ ...doc, files: [kept ?? firstFile(doc, board, language), ...doc.files.filter((f) => f !== kept)] });
}

const wire = (id: string, from: string, to: string, color: string, bends: Wire["bends"]): Wire => {
  const ref = (s: string): PinRef => { const [p, pin] = s.split("."); return { part: p, pin }; };
  return { id, from: ref(from), to: ref(to), color, bends };
};
/** The circuit on the sign-in page. */
export const demoDoc = (withResistor: boolean): ProjectDoc => ({
  version: 1,
  files: file(BLINK_CODE.replaceAll("1000", "700")),
  parts: [
    part("uno", "arduino-uno", 0, 0), part("bb", "breadboard-half", 32, 0),
    ...(withResistor ? [part("r", "resistor", 41, 5, { ohms: 220 })] : []),
    part("led", "led", 45, 9, { color: "red" }),
  ],
  wires: [
    wire("sig", "uno.D13", withResistor ? "bb.c8" : "bb.a12", "#f5b83d", [{ x: 14, y: -4 }, { x: 36, y: -4 }]),
    wire("gnd", "bb.b13", "uno.GND3", BLACK, [{ x: 48, y: -6 }, { x: 14, y: -6.5 }]),
  ],
});
