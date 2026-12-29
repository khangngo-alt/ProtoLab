import type { Part, PinRef, ProjectDoc, Wire } from "@protolab/shared";
import { boardPart, boardSpec } from "../parts/registry";
import type { Board } from "../parts/types";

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
const BLACK = "#24282d";
const part = (id: string, type: string, x: number, y: number, props: Part["props"] = {}): Part => ({ id, type, x, y, rotation: 0, props });
const file = (content: string): ProjectDoc["files"] => [{ name: "sketch.ino", language: "cpp", content }];
const starter = (language: Board["language"]): ProjectDoc["files"][number] => (language === "python" ? { name: "main.py", language, content: BLINK_PYTHON } : file(BLINK_CODE)[0]);

/** Small boards start out pushed into the breadboard, across its gap. */
const START: Record<string, [id: string, x: number, y: number]> = { "arduino-uno": ["uno", 0, 0], "arduino-nano": ["nano", -1, -18], "raspberry-pi-pico": ["pico", -1, -19] };
export function newProjectDoc(board = "arduino-uno"): ProjectDoc {
  const [id, x, y] = START[board];
  return { version: 1, wires: [], files: [starter(boardSpec(board)!.language)], parts: [part(id, board, x, y), part("breadboard", "breadboard-half", -3, -26)] };
}
/** Puts the code for this board's language first. Code in the other language stays behind it, for when that board returns. */
export function matchCode(doc: ProjectDoc): ProjectDoc {
  const language = boardSpec(boardPart(doc)?.type)?.language;
  if (!language || doc.files[0].language === language) return doc;
  const kept = doc.files.find((f) => f.language === language);
  return { ...doc, files: [kept ?? starter(language), ...doc.files.filter((f) => f !== kept)] };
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
