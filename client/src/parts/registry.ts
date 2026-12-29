import { breadboardFull, breadboardHalf } from "./breadboard";
import { activeBuzzer, passiveBuzzer } from "./buzzers";
import { pushbutton } from "./button";
import { capacitor } from "./capacitor";
import { ldr } from "./ldr";
import { led } from "./led";
import { rgbLed, sevenSegment } from "./lights";
import { potentiometer } from "./potentiometer";
import { slideSwitch } from "./slideSwitch";
import { dcMotor, l298n, servo } from "./motors";
import { dht, pir, ultrasonic } from "./sensors";
import { lcd1602, lcdI2c, mpu6050, oled } from "./screens";
import { battery9v, benchSupply } from "./power";
import { resistor } from "./resistor";
import type { Part } from "@protolab/shared";
import { nano } from "./nano";
import { esp32 } from "./esp32";
import { pico } from "./pico";
import { touchPad } from "./touchPad";
import type { Board, PartDefinition } from "./types";
import { uno } from "./uno";

export const PARTS: PartDefinition[] = [uno, nano, pico, esp32, battery9v, benchSupply, breadboardHalf, breadboardFull, resistor, capacitor, pushbutton, touchPad, slideSwitch, potentiometer, ldr, ultrasonic, dht, pir, mpu6050, led, rgbLed, sevenSegment, activeBuzzer, passiveBuzzer, servo, dcMotor, l298n, lcdI2c, lcd1602, oled];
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
