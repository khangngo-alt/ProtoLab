import type { Part } from "@protolab/shared";

export interface PinDef {
  name: string;
  /** Position in 0.1-inch units, relative to the part's origin. */
  x: number;
  y: number;
  /** What the student sees: "D9 (PWM)", "5V". Defaults to `name`. */
  label?: string;
  rating?: string;
  about: string;
}

export interface PinState { mode: "input" | "input_pullup" | "output"; level: 0 | 1; /** 0..1 while PWM is active */ duty?: number }
export type PinStates = Record<string, PinState>;
/** What the student is doing to the part right now, e.g. holding a button. Never saved. */
export type Interaction = Record<string, number | boolean>;

/** Electrical primitives. `a`, `b`, `p`, `n`, `k` are pin names on the same part. */
export type Element =
  | { kind: "R"; a: string; b: string; ohms: number; leak?: boolean }
  | { kind: "V"; p: string; n: string; volts: number; rs: number; role: "supply" | "io"; pin: string; /** Holds this current by lowering its voltage, like a bench supply. */ limit?: number }
  | { kind: "D"; a: string; k: string; vf: number; rs: number };

export interface PropField { key: string; label: string; kind: "ohms" | "choice" | "number"; choices?: string[]; min?: number; max?: number; step?: number; unit?: string }

export interface PartDefinition {
  type: string;
  name: string;
  category: "Boards" | "Power" | "Prototyping" | "Basic components" | "Outputs";
  summary: string;
  keywords: string[];
  pins: PinDef[];
  /** Bounding box in grid units, relative to the origin. */
  box: { x: number; y: number; w: number; h: number };
  /** Pins that are permanently the same piece of metal. */
  joined: string[][];
  /** True when the leads push into breadboard holes. */
  pluggable: boolean;
  isBreadboard?: boolean;
  defaults: Part["props"];
  fields: PropField[];
  elements(part: Part, pins: PinStates, act: Interaction): Element[];
}
