import { breadboardFull, breadboardHalf } from "./breadboard";
import { activeBuzzer, passiveBuzzer } from "./buzzers";
import { pushbutton } from "./button";
import { capacitor } from "./capacitor";
import { ldr } from "./ldr";
import { led } from "./led";
import { rgbLed, sevenSegment } from "./lights";
import { potentiometer } from "./potentiometer";
import { slideSwitch } from "./slideSwitch";
import { dcMotor, l298n, servo, stepper, uln2003 } from "./motors";
import { irReceiver } from "./remote";
import { dht, pir, soil, ultrasonic } from "./sensors";
import { mcp3008 } from "./mcp3008";
import { lcd1602, lcdI2c, mpu6050, oled } from "./screens";
import { battery9v, batteryAa, benchSupply, buck } from "./power";
import { resistor } from "./resistor";
import type { Part } from "@protolab/shared";
import { nano } from "./nano";
import { esp32 } from "./esp32";
import { pi4 } from "./pi4";
import { pico } from "./pico";
import { npn } from "./transistor";
import { touchPad } from "./touchPad";
import type { Board, PartDefinition } from "./types";
import { uno } from "./uno";

export const PARTS: PartDefinition[] = [uno, nano, pico, esp32, pi4, battery9v, batteryAa, benchSupply, buck, breadboardHalf, breadboardFull, resistor, capacitor, npn, pushbutton, touchPad, slideSwitch, potentiometer, ldr, mcp3008, ultrasonic, dht, pir, irReceiver, soil, mpu6050, led, rgbLed, sevenSegment, activeBuzzer, passiveBuzzer, servo, dcMotor, l298n, stepper, uln2003, lcdI2c, lcd1602, oled];
const byType = new Map(PARTS.map((p) => [p.type, p]));
export const findDef = (type: string): PartDefinition | undefined => byType.get(type);
export function defOf(type: string): PartDefinition {
  const d = byType.get(type);
  if (!d) throw new Error(`Unknown part type "${type}"`);
  return d;
}
export const boardSpec = (type: string | undefined): Board | undefined => findDef(type ?? "")?.board;
/** The part that runs the sketch. A project has one at most. */
export const boardPart = (doc: { parts: Part[] }): Part | undefined => doc.parts.find((p) => boardSpec(p.type));
/** Pushes into a breadboard and belongs to the circuit, unlike a controller board that merely plugs in. */
export const isSmall = (type: string | undefined): boolean => { const d = findDef(type ?? ""); return !!d?.pluggable && !d.board; };
/** Parts whose name, group or other names contain this. */
export const findParts = (query: string): PartDefinition[] => { const q = query.trim().toLowerCase(); return PARTS.filter((p) => !q || [p.name, p.category, ...p.keywords].some((s) => s.toLowerCase().includes(q))); };
