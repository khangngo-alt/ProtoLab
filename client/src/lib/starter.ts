import type { Part, PinRef, ProjectDoc, Wire } from "@protolab/shared";
import { BLACK } from "../workbench/edit";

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
const part = (id: string, type: string, x: number, y: number, props: Part["props"] = {}): Part => ({ id, type, x, y, rotation: 0, props });
const file = (content: string): ProjectDoc["files"] => [{ name: "sketch.ino", language: "cpp", content }];

export const newProjectDoc = (): ProjectDoc => ({
  version: 1, wires: [], files: file(BLINK_CODE),
  parts: [part("uno", "arduino-uno", 0, 0), part("breadboard", "breadboard-half", -3, -26)],
});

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
