import type { Part, PinRef, ProjectDoc, Wire } from "@protolab/shared";

export const part = (id: string, type: string, x: number, y: number, props: Part["props"] = {}): Part => ({ id, type, x, y, rotation: 0, props });
const ref = (s: string): PinRef => { const [part, pin] = s.split("."); return { part, pin }; };
export const wire = (id: string, from: string, to: string): Wire => ({ id, from: ref(from), to: ref(to), color: "#ef4444", bends: [] });
export const doc = (parts: Part[], wires: Wire[], code = "void setup(){} void loop(){}"): ProjectDoc =>
  ({ version: 1, parts, wires, files: [{ name: "sketch.ino", language: "cpp", content: code }] });

export const BLINK = `
void setup() { pinMode(13, OUTPUT); }
void loop() {
  digitalWrite(13, HIGH); delay(1000);
  digitalWrite(13, LOW);  delay(1000);
}`;

/** Uno D13 -> resistor -> LED -> GND, wired pin to pin without a breadboard. */
export const blinkDoc = (ohms = 220, code = BLINK) =>
  doc(
    [part("uno", "arduino-uno", 0, 0), part("r1", "resistor", 40, 0, { ohms }), part("led1", "led", 50, 0, { color: "red" })],
    [wire("w1", "uno.D13", "r1.1"), wire("w2", "r1.2", "led1.A"), wire("w3", "led1.K", "uno.GND1")],
    code,
  );

/** The same circuit with the resistor left out. */
export const bareLedDoc = (code = BLINK) =>
  doc([part("uno", "arduino-uno", 0, 0), part("led1", "led", 50, 0, { color: "red" })],
    [wire("w1", "uno.D13", "led1.A"), wire("w3", "led1.K", "uno.GND1")], code);

/** A Pico with Python on it. */
export const picoDoc = (code: string, parts: Part[] = [], wires: Wire[] = []): ProjectDoc =>
  ({ version: 1, parts: [part("pico", "raspberry-pi-pico", 0, 0), ...parts], wires, files: [{ name: "main.py", language: "python", content: code }] });
/** Wires written as "from to". */
export const wiring = (...list: string[]) => list.map((w, i) => { const [a, b] = w.split(" "); return wire(`w${i}`, a, b); });
