import { breadboardHalf } from "./breadboard";
import { pushbutton } from "./button";
import { led } from "./led";
import { battery9v, benchSupply } from "./power";
import { resistor } from "./resistor";
import type { PartDefinition } from "./types";
import { uno } from "./uno";

export const PARTS: PartDefinition[] = [uno, battery9v, benchSupply, breadboardHalf, resistor, pushbutton, led];
const byType = new Map(PARTS.map((p) => [p.type, p]));
export const findDef = (type: string): PartDefinition | undefined => byType.get(type);
export function defOf(type: string): PartDefinition {
  const d = byType.get(type);
  if (!d) throw new Error(`Unknown part type "${type}"`);
  return d;
}
