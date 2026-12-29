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

export interface PinState { mode: "input" | "input_pullup" | "output"; level: 0 | 1; /** 0..1 while the pin is switching by itself, from PWM or tone() */ duty?: number; /** How often it switches, for tone(). PWM uses the board's own rate. */ hz?: number }
export type PinStates = Record<string, PinState>;
/** What the student is doing to the part right now, e.g. holding a button. Never saved. */
export type Interaction = Record<string, number | boolean>;

/** Electrical primitives. `a`, `b`, `p`, `n`, `k` are pin names on the same part. */
export type Element =
  | { kind: "R"; a: string; b: string; ohms: number; leak?: boolean; /** A motor inside, which pulls a lot of current. */ load?: boolean }
  /** A motor: its winding, and the voltage it makes against its supply while it spins. */
  | { kind: "M"; a: string; b: string; ohms: number; emf: number }
  | { kind: "V"; p: string; n: string; volts: number; rs: number; role: "supply" | "io" | /** Driven by a sensor or driver chip. */ "signal"; pin: string; /** Holds this current by lowering its voltage, like a bench supply. */ limit?: number }
  /** `name` tells apart the lights in one part, such as an RGB LED's three. `silent` marks a diode that isn't a light. */
  | { kind: "D"; a: string; k: string; vf: number; rs: number; name?: string; silent?: boolean }
  | { kind: "C"; a: string; b: string; farads: number };

export interface Board {
  /** How messages refer to it: "Uno". */
  short: string;
  /** Pins a sketch can use, digital first. */
  io: string[];
  /** Pins that only work with analogRead(). */
  analogOnly: string[];
  /** PWM pins and how many times a second each one switches. */
  pwm: Record<string, number>;
  vcc: number;
}

/** What a chip can tell about its own pins. `drivenWith` is true when something sets this pin's voltage relative to the other. */
export interface Senses { volts(pin: string): number; drivenWith(pin: string, ref: string): boolean }

export interface PropField { key: string; label: string; kind: "ohms" | "choice" | "number" | "range" | /** A button that does something once. */ "press"; /** What the student is doing right now, so it is never saved. */ live?: boolean; choices?: string[]; min?: number; max?: number; step?: number; unit?: string; /** Where a live setting begins. */ start?: number }

export interface PartDefinition {
  type: string;
  name: string;
  category: "Boards" | "Power" | "Prototyping" | "Basic components" | "Inputs" | "Outputs";
  /** Set on parts that run a sketch. */
  board?: Board;
  /** What the Lab TA calls it in a sentence: "knob", "RGB LED". Defaults to the name. */
  spoken?: string;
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
  /** Where its power goes in, for parts that need some. */
  power?: { plus: string; minus: string; min: number; max: number; signals: string[] };
  /** For chips whose outputs depend on their inputs. The answer is handed to `elements` until it stops changing. */
  logic?(part: Part, act: Interaction, see: Senses): Interaction;
  elements(part: Part, pins: PinStates, act: Interaction): Element[];
}
