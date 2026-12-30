import type { Part, ProjectDoc } from "@protolab/shared";
import { RGB } from "../parts/lights";
import { turnOf } from "../parts/potentiometer";
import type { Interaction } from "../parts/types";
import { lightKey, type Snapshot } from "../runtime/simulation";
import { SWEEP } from "../workbench/art/inputs";

const rad = (deg: number) => (deg * Math.PI) / 180;
/** Parts turn clockwise on the bench, and 3D counts the other way. */
export const yaw = (p: Pick<Part, "rotation">) => -rad(p.rotation);

/** How far a part's moving piece has turned, in radians, around the axis it turns on. */
export function turnedBy(part: Part, snap: Snapshot | null | undefined, act?: Interaction): number {
  const live = snap?.live[part.id];
  switch (part.type) {
    case "servo": return rad((live?.angle ?? 90) - 90);
    case "dc-motor": return -rad(live?.turn ?? 0);
    case "stepper": return -rad(live?.angle ?? 0);
    case "potentiometer": return -rad(-135 + turnOf(part, act) * SWEEP);
    default: return 0;
  }
}

const LIT: Record<string, string> = { red: "#ff5a4f", yellow: "#ffe14a", green: "#52f58c", blue: "#5c9dff" };
export interface Glow { color: string; /** 0 to 1. */ level: number }
/** The light coming out of an LED. */
export function glowOf(part: Part, snap: Snapshot | null | undefined): Glow {
  const at = (name?: string) => { const l = snap?.leds[lightKey(part.id, name)]; return l && !l.burned ? l.brightness : 0; };
  if (part.type === "led") return { color: LIT[String(part.props.color)] ?? LIT.red, level: at() };
  if (part.type !== "rgb-led") return { color: "#ffffff", level: 0 };
  const each = Object.keys(RGB).map((c) => at(c)), level = Math.max(...each);
  return { color: level ? `#${each.map((l) => Math.round((l / level) * 255).toString(16).padStart(2, "0")).join("")}` : "#ffffff", level };
}

/** Real lights are slow to draw, so only this many are ever on. Every LED still glows. */
export const LAMPS = 4;
export const lamps = (doc: Pick<ProjectDoc, "parts">, snap: Snapshot | null | undefined) =>
  doc.parts.map((p) => ({ id: p.id, ...glowOf(p, snap) })).filter((l) => l.level > 0.02).sort((a, b) => b.level - a.level).slice(0, LAMPS);
